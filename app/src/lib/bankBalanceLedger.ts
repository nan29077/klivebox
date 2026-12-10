// 출금계좌 입금·출금 내역 (잔액 기준 역산) — 최고관리자 수동이체 화면용.
//
// 쿠콘 입금이체PG 에는 계좌 거래내역(입금내역) 조회 API 가 없다(연동된 것: 6110/6120/6140/6170).
// 그래서 잔액을 시점별로 기록해 두고, 두 기록 사이의 잔액 변화로 입금액을 계산한다.
//
//   잔액 기록 지점 = ① 자동 기록(크론, SNAPSHOT_INTERVAL_MIN 분마다) ② 관리자 [조회] ③ 이체 직후 잔액(deposit_transfers.balAmt)
//   두 지점 p → q 사이:  변화 = q잔액 − p잔액 + (그 사이 성공한 이체 금액 합계)
//     변화 > 0 → 그만큼 입금됨 (직전 잔액 p, 직후 잔액 q)
//     변화 < 0 → 이체 말고 빠져나간 돈 (수수료·통장에서 직접 출금 등) = "기타 출금"
//
// ★ 한계: 같은 기록 간격 안에 입금과 기타 출금이 함께 있으면 둘이 상계돼 합쳐진 값으로 보인다.
//   간격이 짧을수록 정확하다. 결과가 확정되지 않은 이체(처리중·결과 미확인)가 끼어 있으면 표시해 준다.
// prisma 를 사용하므로 서버에서만 호출할 것.
import { prisma } from "@/lib/prisma";
import { getCooconConfig, ensureCooconConfigured, inquireBalance } from "@/lib/cooconpg";
import { getSeedpayForecast } from "@/lib/seedpayPayoutForecast";

/** 자동 잔액 기록 간격(분). 크론이 더 자주 불려도 이 간격보다 짧으면 쿠콘을 부르지 않는다. */
export const SNAPSHOT_INTERVAL_MIN = 20;

const UNCERTAIN = ["REQUESTED", "PROCESSING", "UNKNOWN"];

const seoulYmd = (d: Date) =>
  new Intl.DateTimeFormat("en-CA", { timeZone: "Asia/Seoul", year: "numeric", month: "2-digit", day: "2-digit" }).format(d);
const shiftYmd = (ymd: string, days: number) => {
  const t = new Date(`${ymd}T12:00:00+09:00`).getTime() + days * 86400000;
  return seoulYmd(new Date(t));
};
const num = (v: unknown): number | null => {
  if (v === null || v === undefined || v === "") return null;
  const n = Number(String(v).replace(/[^\d-]/g, ""));
  return Number.isFinite(n) ? n : null;
};

/** 잔액 1건 기록. 실패해도 호출한 쪽 흐름은 막지 않는다. */
export async function recordBalanceSnapshot(
  balAmt: string | number | null | undefined,
  wdrwCanAmt: string | number | null | undefined,
  source: "CRON" | "MANUAL",
): Promise<void> {
  const bal = num(balAmt);
  if (bal === null) return;
  const can = num(wdrwCanAmt);
  try {
    await prisma.bankBalanceSnapshot.create({ data: { balAmt: bal, wdrwCanAmt: can, source } });
  } catch (e: any) {
    console.error("[bankBalanceLedger] 잔액 기록 실패:", e?.message ?? String(e));
  }
}

/** 크론용: 마지막 기록 후 SNAPSHOT_INTERVAL_MIN 분이 지났으면 쿠콘 잔액조회(6140) 후 기록. */
export async function snapshotBalanceIfDue(): Promise<{ skipped?: string; balAmt?: string; error?: string }> {
  try {
    const last = await prisma.bankBalanceSnapshot.findFirst({ orderBy: { createdAt: "desc" }, select: { createdAt: true } });
    if (last && Date.now() - last.createdAt.getTime() < (SNAPSHOT_INTERVAL_MIN - 1) * 60000) {
      return { skipped: "interval" };
    }
    const cfg = await getCooconConfig().catch(() => null);
    if (!cfg) return { skipped: "not-configured" };
    try {
      ensureCooconConfigured(cfg);
    } catch {
      return { skipped: "not-configured" };
    }
    const res = await inquireBalance(cfg);
    if (res.RESP_CD !== "0000") return { error: `[${res.RESP_CD}] ${res.RESP_MSG ?? ""}` };
    await recordBalanceSnapshot(res.BAL_AMT, res.WDRW_CAN_AMT, "CRON");
    return { balAmt: res.BAL_AMT ?? undefined };
  } catch (e: any) {
    return { error: e?.message ?? String(e) };
  }
}

export interface LedgerEvent {
  type: "IN" | "OUT"; // IN 입금 / OUT 기타 출금
  amount: number;
  date: string; // 귀속일(직후 기록 시각의 서울 날짜) YYYY-MM-DD
  fromAt: string; // 직전 기록 시각 ISO
  toAt: string; // 직후 기록 시각 ISO
  balBefore: number; // 직전 잔액
  balAfter: number; // 직후 잔액
  transferOut: number; // 그 사이 성공한 이체 합계 (계산에 더한 값)
  uncertainTransfers: number; // 그 사이 결과 미확정 이체 건수 (있으면 금액이 틀릴 수 있음)
}

export interface LedgerDay {
  date: string;
  inAmount: number; // 실제 입금 (잔액 기준)
  inCount: number;
  otherOut: number; // 기타 출금
  transferOut: number; // 이체 출금 (성공분)
  transferCount: number;
  forecastNet: number | null; // 시드페이 입금 예정액 (추정)
  diff: number | null; // 실제 입금 − 시드페이 예정
  covered: boolean; // 그날 전체 구간에 잔액 기록이 있어 입금 계산이 온전한지
  pointCount: number; // 그날 잔액 기록 수
}

export interface BalanceLedger {
  today: string;
  days: LedgerDay[]; // 최신 날짜 먼저
  events: LedgerEvent[]; // 최신 먼저
  summary: { todayIn: number; weekIn: number; todayTransfer: number; weekTransfer: number };
  lastSnapshot: { balAmt: number; at: string; source: string } | null;
  intervalMin: number;
}

export async function getBalanceLedger(dayCount = 7, now: Date = new Date()): Promise<BalanceLedger> {
  const today = seoulYmd(now);
  const startYmd = shiftYmd(today, -(dayCount - 1));
  const dayStart = (ymd: string) => new Date(`${ymd}T00:00:00+09:00`);
  // 첫날 0시 이전의 마지막 기록이 있어야 첫날 입금을 계산할 수 있어 넉넉히 앞까지 읽는다.
  const readFrom = dayStart(shiftYmd(startYmd, -3));

  const [snaps, transfers, forecast] = await Promise.all([
    prisma.bankBalanceSnapshot.findMany({
      where: { createdAt: { gte: readFrom } },
      orderBy: { createdAt: "asc" },
      select: { balAmt: true, createdAt: true, source: true },
    }),
    prisma.depositTransfer.findMany({
      where: { createdAt: { gte: readFrom } },
      orderBy: { createdAt: "asc" },
      select: { amount: true, status: true, balAmt: true, createdAt: true },
    }),
    getSeedpayForecast(now).catch(() => null),
  ]);

  type Point = { at: Date; bal: number };
  const points: Point[] = [];
  for (const s of snaps) points.push({ at: s.createdAt, bal: Number(s.balAmt) });
  for (const t of transfers) {
    const b = num(t.balAmt);
    if (t.status === "SUCCESS" && b !== null) points.push({ at: t.createdAt, bal: b });
  }
  points.sort((a, b) => a.at.getTime() - b.at.getTime());

  const events: LedgerEvent[] = [];
  for (let i = 1; i < points.length; i++) {
    const p = points[i - 1];
    const q = points[i];
    let transferOut = 0;
    let uncertain = 0;
    for (const t of transfers) {
      const at = t.createdAt.getTime();
      if (at <= p.at.getTime() || at > q.at.getTime()) continue;
      if (t.status === "SUCCESS") transferOut += Number(t.amount);
      else if (UNCERTAIN.includes(t.status)) uncertain += 1;
    }
    const delta = q.bal - p.bal + transferOut;
    if (delta === 0) continue;
    events.push({
      type: delta > 0 ? "IN" : "OUT",
      amount: Math.abs(delta),
      date: seoulYmd(q.at),
      fromAt: p.at.toISOString(),
      toAt: q.at.toISOString(),
      balBefore: p.bal,
      balAfter: q.bal,
      transferOut,
      uncertainTransfers: uncertain,
    });
  }

  const forecastByDate = new Map<string, number>();
  for (const d of forecast?.days ?? []) forecastByDate.set(d.date, d.netAmount);

  const days: LedgerDay[] = [];
  for (let k = 0; k < dayCount; k++) {
    const ymd = shiftYmd(today, -k);
    const start = dayStart(ymd).getTime();
    const end = dayStart(shiftYmd(ymd, 1)).getTime();
    const dayEvents = events.filter((e) => e.date === ymd);
    const inEv = dayEvents.filter((e) => e.type === "IN");
    const inAmount = inEv.reduce((s, e) => s + e.amount, 0);
    const otherOut = dayEvents.filter((e) => e.type === "OUT").reduce((s, e) => s + e.amount, 0);
    const dayTransfers = transfers.filter(
      (t) => t.status === "SUCCESS" && t.createdAt.getTime() >= start && t.createdAt.getTime() < end,
    );
    const pointCount = points.filter((pt) => pt.at.getTime() >= start && pt.at.getTime() < end).length;
    const hasBefore = points.some((pt) => pt.at.getTime() < start);
    const hasAfterOrToday = ymd === today || points.some((pt) => pt.at.getTime() >= end);
    const fc = forecastByDate.has(ymd) ? forecastByDate.get(ymd)! : forecast ? 0 : null;
    days.push({
      date: ymd,
      inAmount,
      inCount: inEv.length,
      otherOut,
      transferOut: dayTransfers.reduce((s, t) => s + Number(t.amount), 0),
      transferCount: dayTransfers.length,
      forecastNet: fc,
      diff: fc === null ? null : inAmount - fc,
      covered: hasBefore && hasAfterOrToday && pointCount > 0,
      pointCount,
    });
  }

  const lastSnap = snaps.length ? snaps[snaps.length - 1] : null;
  const todayRow = days[0];
  return {
    today,
    days,
    events: events.filter((e) => e.date >= startYmd).reverse(),
    summary: {
      todayIn: todayRow?.inAmount ?? 0,
      weekIn: days.reduce((s, d) => s + d.inAmount, 0),
      todayTransfer: todayRow?.transferOut ?? 0,
      weekTransfer: days.reduce((s, d) => s + d.transferOut, 0),
    },
    lastSnapshot: lastSnap
      ? { balAmt: Number(lastSnap.balAmt), at: lastSnap.createdAt.toISOString(), source: lastSnap.source }
      : null,
    intervalMin: SNAPSHOT_INTERVAL_MIN,
  };
}
