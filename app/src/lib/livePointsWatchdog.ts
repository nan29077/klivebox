// 자체 송출 포인트 계량 감시 — 서버 전용.
//
// 계량 크론(/api/cron/live-points)이 멈추면 포인트 차감과 잔액 부족 차단이 함께 멈추는데, 스스로는 멈춘 걸 알릴 수 없다.
// 그래서
//  1) 계량 크론이 돌 때마다 하트비트(마지막 실행 시각·오류 수)를 Setting 에 남기고
//  2) 별도 크론(/api/cron/cleanup-pending, 5분마다)이 그 하트비트와 셀러별 계량 커서를 보고 이상을 판단해
//  3) 최고관리자에게 인앱 알림 + 문자(ADMIN_ALERT_PHONES 설정 시)를 보낸다.
// 같은 문제는 3시간에 한 번만 다시 알리고, 정상으로 돌아오면 복구 알림을 한 번 보낸다.
// 앱 전체나 서버 cron 데몬이 죽은 경우는 이 감시도 함께 멈추므로 잡지 못한다(그 경우는 사이트 자체가 내려간 상태).

import { prisma } from "@/lib/prisma";
import { setSettings } from "@/lib/settings";
import { notifyAdmins } from "@/lib/notifications";
import { sendSms } from "@/lib/aligo";

const KEY_LAST_RUN = "ivs.meter.lastRunAt";
const KEY_LAST_ERRORS = "ivs.meter.lastErrors"; // 마지막 실행의 오류 셀러 수
const KEY_LAST_ERROR_MSG = "ivs.meter.lastErrorMsg";
const KEY_ALERT_SIG = "ivs.watchdog.alertSig"; // 지금 알린 상태의 요약(비면 정상)
const KEY_ALERTED_AT = "ivs.watchdog.alertedAt";

const MINUTE = 60_000;
// 계량 크론은 5분 주기 → 20분 넘게 실행 기록이 없으면 멈춘 것으로 본다
const RUN_STALE_MS = 20 * MINUTE;
// 정상이면 커서는 지금보다 10~16분 뒤에 있다(지표 지연 10분 + 주기 5분) → 40분 넘게 밀리면 계량이 막힌 것
const CURSOR_STALE_MS = 40 * MINUTE;
const REALERT_MS = 3 * 60 * MINUTE;

// 계량 크론이 끝날 때마다 호출
export async function recordLivePointsHeartbeat(result: { errors: { sellerId: string; error: string }[] } | { fatal: string }): Promise<void> {
  const errors = "fatal" in result ? -1 : result.errors.length;
  const msg = "fatal" in result ? result.fatal : result.errors[0]?.error || "";
  await setSettings({
    [KEY_LAST_RUN]: new Date().toISOString(),
    [KEY_LAST_ERRORS]: String(errors),
    [KEY_LAST_ERROR_MSG]: msg.slice(0, 300),
  }).catch((e) => console.error("[livePointsWatchdog] 하트비트 저장 실패:", e?.message || e));
}

export type LivePointsHealth = {
  watched: number; // 감시 대상 셀러 수(자체 송출 ON + 채널 있음)
  lastRunAt: string | null;
  problems: string[];
};

async function readSettings(keys: string[]): Promise<Record<string, string>> {
  // getSettingsMap 은 요청 단위 캐시라 방금 쓴 값을 못 볼 수 있어 직접 읽는다
  const rows = await prisma.setting.findMany({ where: { key: { in: keys } } });
  return Object.fromEntries(rows.map((r) => [r.key, r.value]));
}

export async function checkLivePointsHealth(now = new Date()): Promise<LivePointsHealth> {
  const sellers = await prisma.sellerProfile.findMany({
    where: { selfStreamEnabled: true, ivsChannelArn: { not: null } },
    select: { shopName: true, ivsMeteredUntil: true },
  });
  const s = await readSettings([KEY_LAST_RUN, KEY_LAST_ERRORS, KEY_LAST_ERROR_MSG]);
  const lastRunAt = s[KEY_LAST_RUN] || null;
  const problems: string[] = [];
  if (sellers.length === 0) return { watched: 0, lastRunAt, problems };

  // 하트비트 기록이 아직 없으면(이 기능 배포 직후) 판단을 건너뛴다 — 크론이 아예 안 돌면 아래 커서 지연으로 잡힌다
  const lastRunMs = lastRunAt ? Date.parse(lastRunAt) : NaN;
  if (Number.isFinite(lastRunMs) && now.getTime() - lastRunMs > RUN_STALE_MS) {
    problems.push(`계량 크론 미실행(${Math.round((now.getTime() - lastRunMs) / MINUTE)}분째 실행 안 됨)`);
  } else if (Number.isFinite(lastRunMs)) {
    const errors = parseInt(s[KEY_LAST_ERRORS] || "0", 10);
    if (errors === -1) problems.push(`계량 크론 실패: ${s[KEY_LAST_ERROR_MSG] || "원인 미상"}`);
    else if (errors > 0) problems.push(`계량 오류 셀러 ${errors}명: ${s[KEY_LAST_ERROR_MSG] || "원인 미상"}`);
  }

  const stale = sellers.filter((x) => !x.ivsMeteredUntil || now.getTime() - x.ivsMeteredUntil.getTime() > CURSOR_STALE_MS);
  if (stale.length > 0) {
    const names = stale.slice(0, 3).map((x) => x.shopName).join(", ");
    problems.push(`계량 지연 ${stale.length}명(${names}${stale.length > 3 ? " 외" : ""})`);
  }
  return { watched: sellers.length, lastRunAt, problems };
}

function alertPhones(): string[] {
  return (process.env.ADMIN_ALERT_PHONES || "").split(",").map((p) => p.trim()).filter(Boolean);
}

async function sendAlert(title: string, message: string) {
  await notifyAdmins({ title, message, type: "system", linkUrl: "/admin/live-costs" });
  for (const phone of alertPhones()) {
    const r = await sendSms({ receiver: phone, message: `[K 라이브 박스] ${title}\n${message}`, title: "K 라이브 박스 알림" });
    if (!r.ok) console.error("[livePointsWatchdog] 문자 발송 실패:", r.error);
  }
}

// 감시 크론에서 호출: 이상이면 알림(중복 억제), 복구되면 복구 알림
export async function runLivePointsWatchdog(now = new Date()): Promise<{ health: LivePointsHealth; alerted: "problem" | "recovered" | null }> {
  const health = await checkLivePointsHealth(now);
  const s = await readSettings([KEY_ALERT_SIG, KEY_ALERTED_AT]);
  const prevSig = s[KEY_ALERT_SIG] || "";
  // 지연 분 수·오류 메시지(요청 ID 등)처럼 매번 바뀌는 부분은 빼고 문제 종류만으로 같은 문제인지 판단
  const sig = health.problems.map((p) => p.split(":")[0].replace(/\d+/g, "#")).join(" | ");

  if (sig) {
    const alertedAt = Date.parse(s[KEY_ALERTED_AT] || "");
    const due = sig !== prevSig || !Number.isFinite(alertedAt) || now.getTime() - alertedAt > REALERT_MS;
    if (!due) return { health, alerted: null };
    await sendAlert(
      "자체 송출 포인트 계량 이상",
      `${health.problems.join(" / ")}\n계량이 멈추면 포인트 차감과 잔액 부족 송출 차단도 멈춥니다. 서버 크론(live-points)과 logs/live-points.log 를 확인하세요.`,
    );
    await setSettings({ [KEY_ALERT_SIG]: sig, [KEY_ALERTED_AT]: now.toISOString() });
    return { health, alerted: "problem" };
  }

  if (prevSig) {
    await sendAlert("자체 송출 포인트 계량 복구", "계량이 다시 정상적으로 돌고 있습니다. 밀린 구간은 자동으로 이어서 차감됩니다.");
    await setSettings({ [KEY_ALERT_SIG]: "", [KEY_ALERTED_AT]: now.toISOString() });
    return { health, alerted: "recovered" };
  }
  return { health, alerted: null };
}
