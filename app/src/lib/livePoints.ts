// 자체 송출(IVS) 포인트 — 서버 전용.
//
// 원칙
//  - 1포인트 = 1원. 관리자가 셀러 결제를 확인한 뒤 지급(GRANT)하고, 채널 사용량만큼 계량 크론이 차감(USAGE)한다.
//  - 차감 기준은 "라이브 1건"이 아니라 "셀러 채널의 모든 사용량"이다. 셀러당 채널이 1개이므로 채널 사용량 = 그 셀러의 원가.
//    시작 버튼을 누르기 전·종료 후 송출, 라이브 없이 송출한 시간도 빠짐없이 잡힌다.
//  - 셀러마다 ivsMeteredUntil(어디까지 차감했는지)을 두고 [커서, 지금-10분) 구간을 분 단위로 이어 붙여 계량한다.
//    겹치는 구간·빠지는 구간이 없고, 같은 구간은 원장 유니크(sellerId, type, periodStart)로 두 번 차감되지 않는다.
//  - 잔액 갱신과 원장 기록, 커서 이동은 셀러 행을 잠근 한 트랜잭션에서 처리해 잔액 = 원장 합계를 유지한다.
//  - 차감 포인트 = 원가(USD) × 환율 × (1 + 마진/100). 마진은 셀러별 값이 있으면 그 값, 없으면 관리자 기본 마진.

import { transactionWithRetry } from "@/lib/txRetry";
import { prisma } from "@/lib/prisma";
import type { Prisma } from "@/generated/prisma";
import { ensureSellerIvsChannel, fetchIvsChannelMetrics, getIvsStreamState, isIvsConfigured, revokeSellerIvsStreamKey } from "@/lib/ivs";
import { getIvsRates } from "@/lib/ivsUsage";
import { IVS_PLATFORM, LIVE_POINT_TYPES, canIssueStreamKey, costUsdToPoints,effectiveMarginPct, type IvsRates } from "@/lib/ivsRatesShared";
// 2026-12-08 K 라이브 박스: 파트너·에이전시 채널 방송실은 채널 지갑(방송실 1) 하나의 포인트를 함께 쓴다.
//   원장(LivePointLedger)은 방송실별로 남기고(구간 유니크 때문), 잔액은 지갑 셀러 행에서 더하고 뺀다.
import { slotOf, walletMembers, walletSellerId } from "@/lib/liveChannel";
import { alertKeyRevokedForPoints, updateLowBalanceAlert } from "@/lib/live/pointAlerts";
import { closeOpenRequests } from "@/lib/live/pointCharge";

type Tx = Prisma.TransactionClient;

const MINUTE = 60_000;
// CloudWatch IVS 지표가 늦게 들어오는 것을 감안해 최근 10분은 다음 계량으로 미룬다
export const METER_LAG_MS = 10 * MINUTE;
// 한 번에 계량하는 최대 구간 (크론이 오래 멈췄다가 재개돼도 호출당 부담을 제한)
const MAX_WINDOW_MS = 6 * 60 * MINUTE;
// 1분 해상도 지표 보관 한도(15일)보다 오래된 구간은 5분 해상도로 조회
const ONE_MIN_RETENTION_MS = 14 * 24 * 60 * MINUTE;
const MAX_WINDOWS_PER_RUN = 12;
const FULL_RUN_KEY = "ivs.meter.lastFullAt";
const FULL_RUN_MS = 4.5 * MINUTE;

const floorTo = (t: number, step: number) => Math.floor(t / step) * step;
const round2 = (n: number) => Math.round(n * 100) / 100;
const num = (d: unknown) => (d == null ? 0 : Number(d));

async function lockSeller(tx: Tx, sellerId: string) {
  await tx.$queryRaw`SELECT id FROM seller_profiles WHERE id = ${sellerId} FOR UPDATE`;
}

/** 자체 송출에 쓸 포인트 잔액 — 채널 방송실이면 채널 지갑(방송실 1) 잔액 */
export async function walletBalance(sellerId: string): Promise<number> {
  const walletId = await walletSellerId(sellerId);
  const w = await prisma.sellerProfile.findUnique({ where: { id: walletId }, select: { livePointBalance: true } });
  return num(w?.livePointBalance);
}

// ── 스트림 키 (재)발급 가능 여부 ─────────────────────────────────
// 잔액에서 "아직 계량 안 된 사용분 추정치"를 뺀 값이 시작 최소 잔액 이상이어야 키를 발급한다.
// 계량 크론이 잔액 부족 예상으로 송출을 끊으면 스트림은 꺼지지만, 끊기 전 10~15분 사용분은 아직 차감 전이다.
// 이때 잔액만 보고 키를 다시 주면(셀러 화면 10초 폴링) 차단이 무력화되므로, 직전 계량 구간의 사용 속도로
// [커서, 지금) 구간 사용분을 추정해 뺀다. 직전 구간에 사용량이 없었으면(송출 안 하던 중) 추정치는 0.
export async function canIssueSellerStreamKey(sellerId: string, opts: { rates?: IvsRates; now?: Date } = {}): Promise<{ ok: boolean; balance: number; pending: number; minStartPoints: number }> {
  const rates = opts.rates ?? (await getIvsRates());
  const now = opts.now ?? new Date();
  const s = await prisma.sellerProfile.findUnique({ where: { id: sellerId }, select: { livePointBalance: true, ivsMeteredUntil: true } });
  const walletId = await walletSellerId(sellerId);
  const balance = walletId === sellerId ? num(s?.livePointBalance) : await walletBalance(sellerId);
  let pending = 0;
  const cursor = s?.ivsMeteredUntil;
  if (cursor) {
    const last = await prisma.livePointLedger.findFirst({
      where: { sellerId, type: LIVE_POINT_TYPES.USAGE, periodEnd: { gte: new Date(cursor.getTime() - MINUTE) } },
      orderBy: { periodEnd: "desc" },
      select: { amount: true, periodStart: true, periodEnd: true },
    });
    if (last?.periodStart && last.periodEnd) {
      const windowSec = (last.periodEnd.getTime() - last.periodStart.getTime()) / 1000;
      const unmeteredSec = Math.max(0, (now.getTime() - cursor.getTime()) / 1000);
      if (windowSec > 0) pending = round2((-num(last.amount) / windowSec) * unmeteredSec);
    }
  }
  return { ok: canIssueStreamKey(balance - pending, rates), balance, pending, minStartPoints: rates.minStartPoints };
}

// ── 지급·조정 ────────────────────────────────────────────────────
// amount > 0 이면 지급(GRANT), < 0 이면 관리자 차감 조정(ADJUST). 잔액이 0 이하에서 양수가 되면 스트림 키를 다시 준비한다.
// cardChargeId: 카드 결제 승인 건(2026-12-20) — 같은 트랜잭션에서 그 건을 PAID 로 바꾸고, 이미 PAID 면 지급하지 않는다(applied=false).
// 지급(GRANT)이면 그 지갑의 열린 충전 요청을 "지급 완료"로 닫는다.
export async function adjustLivePoints(opts: { sellerId: string; amount: number; memo?: string | null; adminId?: string | null; waive?: boolean; cardChargeId?: string; cardPgTid?: string | null }): Promise<{ balance: number; type: string; applied: boolean; ledgerId: string | null }> {
  const amount = round2(opts.amount);
  if (!Number.isFinite(amount) || amount === 0) throw new Error("포인트는 0이 아닌 숫자로 입력해 주세요.");
  // 채널 방송실에 지급하면 채널 지갑(방송실 1)으로 넣는다
  opts = { ...opts, sellerId: await walletSellerId(opts.sellerId) };
  const type = opts.waive && amount > 0 ? LIVE_POINT_TYPES.WAIVE : amount > 0 ? LIVE_POINT_TYPES.GRANT : LIVE_POINT_TYPES.ADJUST;
  const result = await transactionWithRetry(prisma, async (tx) => {
    await lockSeller(tx, opts.sellerId);
    const seller = await tx.sellerProfile.findUnique({ where: { id: opts.sellerId }, select: { livePointBalance: true, selfStreamEnabled: true } });
    if (!seller) throw new Error("라이브 셀러를 찾을 수 없습니다.");
    const before = num(seller.livePointBalance);
    if (opts.cardChargeId) {
      const paid = await tx.livePointCharge.updateMany({
        where: { id: opts.cardChargeId, kind: "CARD", status: { in: ["PENDING", "FAILED"] } },
        data: { status: "PAID", failReason: null, ...(opts.cardPgTid ? { pgTid: opts.cardPgTid } : {}) },
      });
      if (paid.count === 0) return { balance: before, before, selfStreamEnabled: seller.selfStreamEnabled, applied: false, ledgerId: null };
    }
    const balance = round2(before + amount);
    await tx.sellerProfile.update({ where: { id: opts.sellerId }, data: { livePointBalance: balance } });
    const ledger = await tx.livePointLedger.create({
      data: {
        sellerId: opts.sellerId, type, amount, balanceAfter: balance,
        memo: opts.memo?.slice(0, 500) || null, createdById: opts.adminId || null,
      },
    });
    if (opts.cardChargeId) await tx.livePointCharge.update({ where: { id: opts.cardChargeId }, data: { ledgerId: ledger.id } });
    return { balance, before, selfStreamEnabled: seller.selfStreamEnabled, applied: true, ledgerId: ledger.id };
  });
  if (!result.applied) return { balance: result.balance, type, applied: false, ledgerId: null };
  if (type === LIVE_POINT_TYPES.GRANT) await closeOpenRequests(opts.sellerId, result.ledgerId, opts.adminId);
  // 잔액 부족으로 회수됐던 키를 충전 후 바로 다시 발급해 둔다 (실패해도 셀러 화면을 열 때 다시 시도)
  if (isIvsConfigured() && (await canIssueSellerStreamKey(opts.sellerId)).ok) {
    // 채널 지갑이면 키가 있던(채널을 만든) 방송실들도 다시 준비한다
    for (const sid of await walletMembers(opts.sellerId)) {
      if (sid !== opts.sellerId) {
        const has = await prisma.sellerProfile.findUnique({ where: { id: sid }, select: { ivsChannelArn: true } });
        if (!has?.ivsChannelArn) continue;
      }
      await ensureSellerIvsChannel(sid).catch((e) => console.error("[livePoints] 충전 후 채널 준비 실패:", e?.message || e));
    }
  }
  return { balance: result.balance, type, applied: true, ledgerId: result.ledgerId };
}

// ── 사용량 계량·차감 ─────────────────────────────────────────────
// 이 구간에 걸친 라이브(표시용). 진행/종료 라이브가 없으면 예정 라이브(시작 전 송출), 그것도 없으면 null(라이브 밖 송출).
async function attributeLive(sellerId: string, from: Date, to: Date): Promise<string | null> {
  const running = await prisma.liveStream.findFirst({
    where: { sellerId, platform: IVS_PLATFORM, startedAt: { lt: to }, OR: [{ endedAt: null }, { endedAt: { gt: from } }] },
    orderBy: { startedAt: "desc" },
    select: { id: true },
  });
  if (running) return running.id;
  const scheduled = await prisma.liveStream.findFirst({
    where: { sellerId, platform: IVS_PLATFORM, status: "SCHEDULED", createdAt: { lt: to } },
    orderBy: { createdAt: "desc" },
    select: { id: true },
  });
  return scheduled?.id ?? null;
}

export type MeterResult = {
  sellerId: string;
  windows: number; // 계량한 구간 수
  chargedWindows: number; // 사용량이 있어 차감한 구간 수
  points: number; // 이번 실행에서 차감한 포인트 합
  balance: number;
  meteredUntil: string | null;
  revoked: boolean; // 잔액 부족으로 송출을 끊고 키를 회수했는지
  error?: string;
};

export async function meterSellerLivePoints(sellerId: string, opts: { now?: Date; rates?: IvsRates } = {}): Promise<MeterResult> {
  const now = opts.now ?? new Date();
  const walletId = await walletSellerId(sellerId);
  const rates = opts.rates ?? (await getIvsRates());
  const out: MeterResult = { sellerId, windows: 0, chargedWindows: 0, points: 0, balance: 0, meteredUntil: null, revoked: false };

  for (let i = 0; i < MAX_WINDOWS_PER_RUN; i++) {
    const seller = await prisma.sellerProfile.findUnique({
      where: { id: sellerId },
      select: { ivsChannelArn: true, ivsMeteredUntil: true, selfStreamEnabledAt: true, livePointMarginPct: true, livePointBalance: true },
    });
    if (!seller?.ivsChannelArn) break;
    out.balance = walletId === sellerId ? num(seller.livePointBalance) : await walletBalance(sellerId);

    const cursor = seller.ivsMeteredUntil;
    const fromMs = floorTo((cursor ?? seller.selfStreamEnabledAt ?? new Date(now.getTime() - METER_LAG_MS)).getTime(), MINUTE);
    const period = now.getTime() - fromMs > ONE_MIN_RETENTION_MS ? 300 : 60;
    const step = period * 1000;
    const limit = Math.min(floorTo(now.getTime() - METER_LAG_MS, MINUTE), fromMs + MAX_WINDOW_MS);
    const toMs = fromMs + floorTo(limit - fromMs, step);
    if (toMs <= fromMs) break;
    const from = new Date(fromMs);
    const to = new Date(toMs);

    const m = await fetchIvsChannelMetrics(seller.ivsChannelArn, from, to, { padEndMs: 0, period });
    const marginPct = effectiveMarginPct(seller.livePointMarginPct == null ? null : Number(seller.livePointMarginPct), rates);
    const costUsd = (m.inputSeconds / 3600) * rates.inputPerHour + (m.deliveredSeconds / 3600) * rates.outputPerViewerHour;
    const points = costUsdToPoints(costUsd, marginPct, rates.usdKrw);
    const hasUsage = m.inputSeconds > 0 || m.deliveredSeconds > 0;
    const liveStreamId = hasUsage ? await attributeLive(sellerId, from, to) : null;

    const applied = await transactionWithRetry(prisma, async (tx) => {
      // 지갑을 먼저 잠그고(채널 방송실끼리 동시에 차감해도 잔액이 맞게) 이 방송실을 잠근다
      if (walletId !== sellerId) await lockSeller(tx, walletId);
      await lockSeller(tx, sellerId);
      const cur = await tx.sellerProfile.findUnique({ where: { id: sellerId }, select: { ivsMeteredUntil: true, livePointBalance: true } });
      // 그 사이 다른 실행이 커서를 옮겼으면 이 결과는 버린다(중복 차감 방지)
      if ((cur?.ivsMeteredUntil?.getTime() ?? null) !== (cursor?.getTime() ?? null)) return null;
      const wallet = walletId === sellerId ? cur : await tx.sellerProfile.findUnique({ where: { id: walletId }, select: { livePointBalance: true } });
      let balance = num(wallet?.livePointBalance);
      if (hasUsage) {
        balance = round2(balance - points);
        await tx.livePointLedger.create({
          data: {
            sellerId, type: LIVE_POINT_TYPES.USAGE, amount: -points, balanceAfter: balance,
            periodStart: from, periodEnd: to, liveStreamId,
            inputSeconds: m.inputSeconds, deliveredSeconds: m.deliveredSeconds,
            costUsd: Math.round(costUsd * 1e6) / 1e6, marginPct, usdKrw: rates.usdKrw,
          },
        });
      }
      if (walletId === sellerId) {
        await tx.sellerProfile.update({
          where: { id: sellerId },
          data: { ivsMeteredUntil: to, ...(hasUsage ? { livePointBalance: balance } : {}) },
        });
      } else {
        await tx.sellerProfile.update({ where: { id: sellerId }, data: { ivsMeteredUntil: to } });
        if (hasUsage) await tx.sellerProfile.update({ where: { id: walletId }, data: { livePointBalance: balance } });
      }
      return balance;
    });
    if (applied === null) break;
    out.windows += 1;
    out.balance = applied;
    out.meteredUntil = to.toISOString();
    if (hasUsage) { out.chargedWindows += 1; out.points = round2(out.points + points); }
  }

  // 잔액 통제(2026-12-19 구영 님 결정: 공개 방송 중에는 절대 끊지 않는다 — 무제한 유예)
  //  · 이 방송실에서 자체 송출 방송이 공개 중이면 잔액이 0 아래로 내려가도 키를 회수하지 않는다. 내려간 만큼이 미납이다.
  //  · 방송이 아닌 송출(시작 전 예열·종료 후 켜 둔 OBS 등)은 예전처럼 잔액(미계량 예상분 포함)이 바닥나면 끊는다.
  //  · 방송이 끝났는데 미납이 남아 있으면 키를 회수한다(lib/liveEnd.ts 가 종료 즉시 한 번 더 처리).
  const s = await prisma.sellerProfile.findUnique({
    where: { id: sellerId },
    select: { ivsChannelArn: true, ivsStreamKey: true, ivsMeteredUntil: true, livePointBalance: true, livePointMarginPct: true, shopName: true },
  });
  if (s?.ivsChannelArn && s.ivsStreamKey) {
    const balance = walletId === sellerId ? num(s.livePointBalance) : await walletBalance(sellerId);
    const live = await prisma.liveStream.findFirst({ where: { sellerId, platform: IVS_PLATFORM, status: "LIVE" }, select: { id: true } });
    const marginPct = effectiveMarginPct(s.livePointMarginPct == null ? null : Number(s.livePointMarginPct), rates);
    let projected = balance;
    let minutesLeft: number | null = null;
    const state = await getIvsStreamState(s.ivsChannelArn).catch(() => null);
    if (state?.live) {
      const unmeteredSec = Math.max(0, (now.getTime() - (s.ivsMeteredUntil?.getTime() ?? now.getTime())) / 1000);
      const usdPerHour = rates.inputPerHour + state.viewerCount * rates.outputPerViewerHour;
      const pending = costUsdToPoints((unmeteredSec / 3600) * usdPerHour, marginPct, rates.usdKrw);
      projected = balance - pending;
      // 송출 중 남은 시간(분) — 30·10·5분 아래로 내려갈 때 경고한다
      const perMinute = costUsdToPoints(usdPerHour / 60, marginPct, rates.usdKrw);
      if (perMinute > 0) minutesLeft = Math.max(0, projected / perMinute);
    } else if (live && balance <= 0) minutesLeft = 0;
    if (live) {
      const debt = balance < -0.5 ? Math.ceil(-balance) : 0;
      const hourPoints = costUsdToPoints(rates.inputPerHour, marginPct, rates.usdKrw);
      const label = (await slotOf(sellerId)) ? `[채널] ${s.shopName}` : s.shopName;
      await updateLowBalanceAlert(sellerId, minutesLeft, { live: true, debt, hourPoints, label }).catch(() => {});
    } else if (balance <= 0 || (state?.live && projected <= 0)) {
      await revokeSellerIvsStreamKey(sellerId);
      out.revoked = true;
      await alertKeyRevokedForPoints(sellerId, balance < -0.5 ? Math.ceil(-balance) : 0).catch(() => {});
    } else {
      await updateLowBalanceAlert(sellerId, minutesLeft, { live: false }).catch(() => {});
    }
  }
  return out;
}

// 크론: 채널이 있는 모든 셀러 계량 (셀러 하나가 실패해도 나머지는 계속)
export async function meterAllLivePoints(): Promise<{ sellers: number; points: number; revoked: string[]; errors: { sellerId: string; error: string }[] }> {
  if (!isIvsConfigured()) throw new Error("AWS 자격증명 미설정");
  const rates = await getIvsRates();
  // 2026-12-19: 방송 중 남은 시간 경고(30·10·5분)를 제때 보내려고 크론을 1분마다 돌린다.
  //  방송 중인 방송실은 매번, 나머지는 예전처럼 약 5분에 한 번만 계량한다(5분 주기로 돌려도 그대로 동작).
  const full = await prisma.setting.findUnique({ where: { key: FULL_RUN_KEY } }).catch(() => null);
  const isFull = !full?.value || Date.now() - Number(full.value) >= FULL_RUN_MS;
  const liveRooms = isFull ? [] : await prisma.liveStream.findMany({ where: { platform: IVS_PLATFORM, status: "LIVE" }, select: { sellerId: true } });
  const sellers = await prisma.sellerProfile.findMany({
    where: { ivsChannelArn: { not: null }, ...(isFull ? {} : { id: { in: [...new Set(liveRooms.map((l) => l.sellerId))] } }) },
    select: { id: true },
  });
  if (isFull) await prisma.setting.upsert({ where: { key: FULL_RUN_KEY }, create: { key: FULL_RUN_KEY, value: String(Date.now()) }, update: { value: String(Date.now()) } }).catch(() => {});
  let points = 0;
  const revoked: string[] = [];
  const errors: { sellerId: string; error: string }[] = [];
  for (const s of sellers) {
    try {
      const r = await meterSellerLivePoints(s.id, { rates });
      points = round2(points + r.points);
      if (r.revoked) revoked.push(s.id);
    } catch (e: any) {
      errors.push({ sellerId: s.id, error: String(e?.message || e) });
    }
  }
  return { sellers: sellers.length, points, revoked, errors };
}
