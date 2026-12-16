import { prisma } from "@/lib/prisma";
import { createNotification } from "@/lib/notifications";

// 자체 송출 포인트 알림(2026-12-16)
//  ① 포인트가 바닥나 송출을 끊고 키를 회수하면 셀러에게 알림
//  ② 충전으로 새 키가 발급되면 "OBS·PRISM에 새 키를 다시 넣어 주세요" 알림 + 방송실 안내
//  ③ 송출 중 잔액이 30분 분량보다 적으면 미리 알림(충전 전까지 한 번) + 방송실에 남은 시간 경고와 충전 버튼
// 상태는 설정 표(settings) livePoints.alert.{셀러 id} 에 둔다(DB 변경 없음).

export const LOW_BALANCE_MINUTES = 30;

export type PointAlertState = {
  revokedAt: number | null;   // 잔액 부족으로 키를 회수한 시각
  newKeyAt: number | null;    // 충전 후 새 키를 발급한 시각(셀러가 확인하면 비움)
  lowWarnedAt: number | null; // 30분 분량 미만 알림을 보낸 시각(충전되면 비움)
  minutesLeft: number | null; // 마지막 계량 때 추정한 남은 송출 시간(분)
  checkedAt: number | null;
};
const EMPTY: PointAlertState = { revokedAt: null, newKeyAt: null, lowWarnedAt: null, minutesLeft: null, checkedAt: null };
const key = (sellerId: string) => `livePoints.alert.${sellerId}`;
const LINK = "/seller/live";

export async function readPointAlert(sellerId: string): Promise<PointAlertState> {
  const row = await prisma.setting.findUnique({ where: { key: key(sellerId) } }).catch(() => null);
  if (!row?.value) return EMPTY;
  try { return { ...EMPTY, ...JSON.parse(row.value) }; } catch { return EMPTY; }
}

async function writePointAlert(sellerId: string, next: PointAlertState) {
  await prisma.setting.upsert({
    where: { key: key(sellerId) },
    update: { value: JSON.stringify(next) },
    create: { key: key(sellerId), value: JSON.stringify(next) },
  });
}

async function sellerUserId(sellerId: string) {
  const s = await prisma.sellerProfile.findUnique({ where: { id: sellerId }, select: { userId: true } });
  return s?.userId ?? null;
}

async function notify(sellerId: string, title: string, message: string, eventKey: string) {
  const userId = await sellerUserId(sellerId);
  if (!userId) return;
  await createNotification({ userId, title, message, type: "system", linkUrl: LINK, eventKey }).catch(e =>
    console.error("[pointAlerts] 알림 실패:", e?.message || e));
}

/** ① 잔액이 바닥나 송출을 끊고 키를 회수했을 때 */
export async function alertKeyRevokedForPoints(sellerId: string) {
  const s = await readPointAlert(sellerId);
  const now = Date.now();
  await writePointAlert(sellerId, { ...s, revokedAt: now, newKeyAt: null, minutesLeft: 0, checkedAt: now });
  await notify(sellerId,
    "자체 송출이 멈췄어요",
    "자체 송출 포인트가 모두 떨어져 송출을 끊었어요. 포인트를 충전하면 새 스트림 키가 발급돼요. 충전 후 OBS·PRISM에 새 키를 넣어 주세요.",
    `points-revoked-${now}`);
}

/** ② 키가 (다시) 준비됐을 때 — 회수 뒤 처음 발급된 키면 알린다 */
export async function alertStreamKeyReissued(sellerId: string) {
  const s = await readPointAlert(sellerId);
  if (!s.revokedAt) return;
  const now = Date.now();
  await writePointAlert(sellerId, { ...s, revokedAt: null, newKeyAt: now, lowWarnedAt: null, minutesLeft: null, checkedAt: now });
  await notify(sellerId,
    "새 스트림 키가 발급됐어요",
    "포인트가 충전돼 새 스트림 키를 발급했어요. 예전 키로는 송출이 안 되니 OBS·PRISM에 새 키를 다시 넣어 주세요. (방송실 > 송출 설정)",
    `points-newkey-${now}`);
}

/** 셀러가 방송실에서 새 키 안내를 확인했을 때 */
export async function dismissNewKeyNotice(sellerId: string) {
  const s = await readPointAlert(sellerId);
  if (!s.newKeyAt) return;
  await writePointAlert(sellerId, { ...s, newKeyAt: null });
}

/** ③ 계량 때마다 남은 송출 시간을 갱신하고, 30분 분량보다 적으면 한 번 알린다(충전돼 넉넉해지면 다시 알릴 수 있게 비운다) */
export async function updateLowBalanceAlert(sellerId: string, minutesLeft: number | null) {
  const s = await readPointAlert(sellerId);
  const now = Date.now();
  const next: PointAlertState = { ...s, minutesLeft: minutesLeft === null ? null : Math.max(0, Math.floor(minutesLeft)), checkedAt: now };
  let send = false;
  if (minutesLeft !== null && minutesLeft < LOW_BALANCE_MINUTES) {
    if (!s.lowWarnedAt) { next.lowWarnedAt = now; send = true; }
  } else if (minutesLeft === null || minutesLeft >= LOW_BALANCE_MINUTES) {
    next.lowWarnedAt = null;
  }
  const changed = JSON.stringify(next) !== JSON.stringify(s);
  if (changed) await writePointAlert(sellerId, next);
  if (send) {
    await notify(sellerId,
      "자체 송출 포인트가 얼마 남지 않았어요",
      `지금 송출 속도라면 약 ${Math.max(0, Math.floor(minutesLeft!))}분 뒤 포인트가 떨어져 송출이 끊겨요. 방송이 끊기지 않게 미리 충전해 주세요.`,
      `points-low-${now}`);
  }
}
