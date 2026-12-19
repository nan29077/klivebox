// 자체 송출 포인트 미납·남은 시간(2026-12-19 구영 님 결정) — 서버 전용.
//
//  · 공개 방송 중에는 잔액이 0 아래로 내려가도 송출을 끊지 않는다(무제한 유예). 내려간 만큼이 "미납"이다.
//  · 미납은 별도 표 없이 지갑 잔액이 음수인 상태로 둔다. 충전(지급)하면 잔액에 더해지므로 미납이 먼저 빠진다.
//  · 미납이 있으면 새 자체 송출을 시작할 수 없다(시작 최소 잔액 규칙과 같은 자리에서 막는다).
//  · 알림은 방송실 셀러 본인 + 채널 방송실이면 파트너·에이전시 대표 계정에 보낸다.
import { prisma } from "@/lib/prisma";
import { getIvsRates } from "@/lib/ivsUsage";
import { IVS_PLATFORM, costUsdToPoints, effectiveMarginPct } from "@/lib/ivsRatesShared";
import { slotOf, walletMembers, walletSellerId, HOST_LABEL } from "@/lib/liveChannel";
import { alertKeyRevokedForPoints, readPointAlert } from "@/lib/live/pointAlerts";
import { isIvsConfigured, revokeSellerIvsStreamKey } from "@/lib/ivs";
import { notifyAdmins } from "@/lib/notifications";
import { notifyPointRecipients } from "@/lib/live/pointRecipients";
export { hostUserIds, pointRecipients, notifyPointRecipients } from "@/lib/live/pointRecipients";

const num = (d: unknown) => (d == null ? 0 : Number(d));
const MINUTE = 60_000;
// 계량 크론이 남긴 "시청자 수까지 반영한 남은 시간"은 이 시간 안의 값만 쓴다
const FRESH_MS = 4 * MINUTE;

export type PointStatus = {
  balance: number; // 지갑 잔액(음수면 미납)
  debt: number; // 미납 포인트(0 이상, 올림)
  debtSince: string | null; // 미납이 생긴 시각
  minutesLeft: number | null; // 남은 송출 가능 시간(분). 잔액이 없으면 0
  perHour: number; // 시청자 없이 송출 1시간에 드는 포인트
  minStartPoints: number;
  live: boolean; // 이 방송실에서 자체 송출 방송이 공개 중인지
};

/** 잔액이 음수일 때 미납 포인트(올림). 0.01P 같은 반올림 찌꺼기는 미납으로 보지 않는다 */
export function debtOf(balance: number): number {
  return balance < -0.5 ? Math.ceil(-balance) : 0;
}

/** 이 방송실(셀러)에서 공개 중인 자체 송출 방송 */
export async function publicSelfLive(sellerId: string) {
  return prisma.liveStream.findFirst({
    where: { sellerId, platform: IVS_PLATFORM, status: "LIVE" },
    select: { id: true, title: true },
  });
}

/** 지갑을 함께 쓰는 방송실 중 하나라도 공개 방송 중인지 */
export async function walletLive(walletId: string): Promise<boolean> {
  const members = await walletMembers(walletId);
  return (await prisma.liveStream.count({ where: { sellerId: { in: members }, platform: IVS_PLATFORM, status: "LIVE" } })) > 0;
}

/** 미납이 시작된 시각 — 지갑 원장에서 잔액이 마지막으로 0 이상이었던 기록 바로 다음 기록의 시각 */
export async function debtSince(walletId: string): Promise<Date | null> {
  const members = await walletMembers(walletId);
  const rows = await prisma.livePointLedger.findMany({
    where: { sellerId: { in: members } },
    orderBy: [{ createdAt: "desc" }, { id: "desc" }],
    take: 2000,
    select: { createdAt: true, balanceAfter: true },
  });
  let since: Date | null = null;
  for (const r of rows) {
    if (num(r.balanceAfter) >= 0) break;
    since = r.createdAt;
  }
  return since;
}

/** 방송실 셀러의 포인트 상태(잔액·미납·남은 시간). 셀러 화면·K-LIVE 앱·대시보드 공용 */
export async function pointStatus(sellerId: string): Promise<PointStatus> {
  const walletId = await walletSellerId(sellerId);
  const [rates, seller, wallet, alert, live] = await Promise.all([
    getIvsRates(),
    prisma.sellerProfile.findUnique({ where: { id: sellerId }, select: { livePointMarginPct: true } }),
    prisma.sellerProfile.findUnique({ where: { id: walletId }, select: { livePointBalance: true } }),
    readPointAlert(sellerId).catch(() => null),
    publicSelfLive(sellerId),
  ]);
  const balance = num(wallet?.livePointBalance);
  const marginPct = effectiveMarginPct(seller?.livePointMarginPct == null ? null : Number(seller.livePointMarginPct), rates);
  const perHour = costUsdToPoints(rates.inputPerHour, marginPct, rates.usdKrw);
  const debt = debtOf(balance);
  let minutesLeft: number | null = null;
  // 방송 중이면 계량 크론이 시청자 수까지 넣어 계산한 값을 쓰고, 없으면 시청자 없는 기준으로 계산한다
  if (live && alert?.checkedAt && Date.now() - alert.checkedAt < FRESH_MS && alert.minutesLeft != null) minutesLeft = alert.minutesLeft;
  else if (perHour > 0) minutesLeft = balance > 0 ? Math.floor(balance / (perHour / 60)) : 0;
  return {
    balance,
    debt,
    debtSince: debt > 0 ? (await debtSince(walletId))?.toISOString() ?? null : null,
    minutesLeft,
    perHour: Math.round(perHour),
    minStartPoints: rates.minStartPoints,
    live: !!live,
  };
}

/** 미납 때문에 시작을 막을 때 보여 줄 문구 */
export function debtBlockMessage(debt: number, minStartPoints: number) {
  return `자체 송출 미납 ${debt.toLocaleString()}P가 있어 새 방송을 시작할 수 없어요. 결제(충전)하면 미납이 먼저 빠지고, 남은 잔액이 ${minStartPoints.toLocaleString()}P 이상이면 바로 시작할 수 있어요.`;
}

/** 본사·목록에 보일 이름 — 채널 방송실이면 [파트너] 채널명 */
export async function walletLabel(walletId: string): Promise<string> {
  const [s, slot] = await Promise.all([
    prisma.sellerProfile.findUnique({ where: { id: walletId }, select: { shopName: true } }),
    slotOf(walletId),
  ]);
  return slot ? `[${HOST_LABEL[slot.hostType]}] ${s?.shopName ?? "채널"}` : s?.shopName ?? "셀러";
}

// 충전 요청(셀러 직접 카드 결제가 생기기 전까지) — 본사에 알림을 보내고 같은 지갑은 10분에 한 번만 받는다
const lastRequest = new Map<string, number>();
export async function requestCharge(sellerId: string, kind: "charge" | "debt"): Promise<{ ok: boolean; again: boolean }> {
  const walletId = await walletSellerId(sellerId);
  const now = Date.now();
  if (now - (lastRequest.get(walletId) ?? 0) < 10 * MINUTE) return { ok: true, again: true };
  lastRequest.set(walletId, now);
  const st = await pointStatus(sellerId);
  const name = await walletLabel(walletId);
  await notifyAdmins({
    title: kind === "debt" ? "자체 송출 미납 결제 요청" : "자체 송출 포인트 충전 요청",
    message: `${name} · 잔액 ${Math.floor(st.balance).toLocaleString()}P${st.debt ? ` (미납 ${st.debt.toLocaleString()}P)` : ""}. 입금을 확인한 뒤 [방송 관리 통계]에서 지급해 주세요.`,
    type: "system",
    linkUrl: "/admin/live-costs",
  });
  return { ok: true, again: false };
}

/** 공개 방송이 끝난 뒤 — 잔액이 0 이하(미납)면 그 방송실의 송출 키를 회수하고 셀러·채널 대표에게 결제를 안내한다 */
export async function settleAfterLive(liveId: string): Promise<boolean> {
  const live = await prisma.liveStream.findUnique({ where: { id: liveId }, select: { sellerId: true, platform: true, status: true } });
  if (!live || live.platform !== IVS_PLATFORM || live.status === "LIVE") return false;
  // 같은 방송실에서 바로 다음 방송(교체)을 시작했으면 그 방송이 끝날 때 처리한다
  if (await publicSelfLive(live.sellerId)) return false;
  const balance = num((await prisma.sellerProfile.findUnique({ where: { id: await walletSellerId(live.sellerId) }, select: { livePointBalance: true } }))?.livePointBalance);
  if (balance > 0) return false;
  const seller = await prisma.sellerProfile.findUnique({ where: { id: live.sellerId }, select: { ivsStreamKey: true } });
  if (!seller?.ivsStreamKey || !isIvsConfigured()) return false;
  await revokeSellerIvsStreamKey(live.sellerId);
  await alertKeyRevokedForPoints(live.sellerId, debtOf(balance)).catch(() => {});
  return true;
}

// ── 본사 미납 관리(방송 관리 통계) ─────────────────────────────────
export type DebtRow = { walletId: string; name: string; debt: number; balance: number; since: string | null; live: boolean; contact: string | null };

/** 미납이 있는 지갑(채널 방송실은 방송실 1 지갑) 목록 — 금액 큰 순 */
export async function listDebts(): Promise<DebtRow[]> {
  const rows = await prisma.sellerProfile.findMany({
    where: { livePointBalance: { lt: -0.5 } },
    select: { id: true, livePointBalance: true, user: { select: { name: true, phone: true, email: true } } },
    orderBy: { livePointBalance: "asc" },
    take: 500,
  });
  const out: DebtRow[] = [];
  for (const r of rows) {
    // 방송실 2~는 지갑이 아니므로(잔액 0) 여기 나오지 않는다. 혹시 남은 값이 있어도 지갑 기준으로만 보여 준다
    if ((await walletSellerId(r.id)) !== r.id) continue;
    const balance = num(r.livePointBalance);
    out.push({
      walletId: r.id,
      name: await walletLabel(r.id),
      debt: debtOf(balance),
      balance,
      since: (await debtSince(r.id))?.toISOString() ?? null,
      live: await walletLive(r.id),
      contact: r.user.phone || r.user.email || null,
    });
  }
  return out;
}

/** 독촉 알림 — 셀러(방송실 1 계정)와 채널 대표에게 */
export async function remindDebt(walletId: string): Promise<number> {
  const balance = num((await prisma.sellerProfile.findUnique({ where: { id: walletId }, select: { livePointBalance: true } }))?.livePointBalance);
  const debt = debtOf(balance);
  if (!debt) return 0;
  await notifyPointRecipients(walletId, "자체 송출 미납 결제 안내",
    `자체 송출 미납 ${debt.toLocaleString()}P가 남아 있어요. 결제(충전)하면 미납이 먼저 빠지고, 미납이 있는 동안에는 새 자체 송출 방송을 시작할 수 없어요.`,
    `points-debt-remind-${Date.now()}`);
  return debt;
}
