// 자체 송출 포인트 충전 기록(2026-12-20 구영 님 지시) — 서버 전용.
//
//  · 충전 요청(REQUEST): 셀러·채널 대표가 [충전 요청]·[결제하기]를 누르면 기록을 남기고 최고관리자에게 종 알림.
//    본사가 포인트를 지급하면(지급 액수와 상관없이) 그 지갑의 열린 요청이 모두 "지급 완료"로 바뀐다. 본사가 지급 없이 닫을 수도 있다.
//  · 카드 결제(CARD): 1P = 1원, 부가세 10% 별도. 결제가 승인된 순간 포인트가 들어가고(미납이 먼저 빠짐)
//    최고관리자와 셀러(채널이면 대표 계정도)에게 종 알림을 보낸다.
//  · 본사 '방송 관리 통계 › 충전 요청·결제 내역'에서 모든 셀러의 요청·카드 결제·본사 지급을 한 목록으로 본다.
import type { Session } from "next-auth";
import { prisma } from "@/lib/prisma";
import { liveChannelReady, requireHost, walletSellerId } from "@/lib/liveChannel";
import { notifyAdmins } from "@/lib/notifications";
import { notifyPointRecipients } from "@/lib/live/pointRecipients";
import { LIVE_POINT_TYPES } from "@/lib/ivsRatesShared";
import { seedpayConfig } from "@/lib/seedpay";

export const LIVE_POINT_CARD = { MIN: 10_000, MAX: 10_000_000, PRESETS: [10_000, 30_000, 50_000, 100_000, 300_000] } as const;
export const CHARGE_KIND = { REQUEST: "REQUEST", CARD: "CARD" } as const;
export const CHARGE_STATUS = {
  REQUESTED: "REQUESTED", DONE: "DONE", CANCELED: "CANCELED",
  PENDING: "PENDING", PAID: "PAID", FAILED: "FAILED",
} as const;
const REQUEST_GAP_MS = 10 * 60_000;
export const ADMIN_CHARGES_LINK = "/admin/live-costs?tab=charges";

const num = (d: unknown) => (d == null ? 0 : Number(d));

export function isCardChargeReady(): boolean {
  return Boolean(seedpayConfig.mid && seedpayConfig.merchantKey);
}

/** 카드 결제 금액(공급가) → 부가세·결제 금액·충전 포인트 */
export function cardQuote(amount: number) {
  const vat = Math.round(amount * 0.1);
  return { amount, vat, totalAmount: amount + vat, points: amount };
}

export function validCardAmount(amount: unknown): amount is number {
  return typeof amount === "number" && Number.isInteger(amount) && amount >= LIVE_POINT_CARD.MIN && amount <= LIVE_POINT_CARD.MAX && amount % 1000 === 0;
}

/** 결제 뒤 돌아갈 화면 — 관리 화면 안의 상대 주소만 받는다 */
export function safeReturnPath(raw: unknown): string | null {
  if (typeof raw !== "string") return null;
  const s = raw.trim();
  if (!/^\/(seller|middle|agency)(\/|\?|$)/.test(s) || s.startsWith("//") || /[\s\\]/.test(s) || s.length > 300) return null;
  // 지난 결제 결과 표시는 지운다
  const [path, query = ""] = s.split("?");
  const qs = new URLSearchParams(query);
  for (const k of ["pointCharge", "points", "msg"]) qs.delete(k);
  const q = qs.toString();
  return q ? `${path}?${q}` : path;
}

export type PointPayer = { userId: string; sellerId: string; walletId: string; host: boolean; role: string };

/** 자체 송출 포인트를 충전·요청하는 사람 — 라이브 셀러(자기 지갑) 또는 파트너·에이전시 채널 대표(방송실 1 지갑) */
export async function pointPayer(session: Session | null): Promise<PointPayer | null> {
  const user = session?.user;
  if (!user?.id) return null;
  const role = String(user.role || "");
  if (role === "SELLER") {
    const s = await prisma.sellerProfile.findUnique({ where: { userId: user.id }, select: { id: true, isApproved: true, groupStore: { select: { sellerId: true } } } });
    if (!s?.isApproved || s.groupStore) return null;
    return { userId: user.id, sellerId: s.id, walletId: await walletSellerId(s.id), host: false, role };
  }
  if (role !== "MIDDLE_ADMIN" && role !== "BUYER") return null;
  if (!(await liveChannelReady())) return null;
  const host = await requireHost(session).catch(() => null);
  if (!host) return null;
  const root = await prisma.kliveboxLiveChannelSlot.findFirst({ where: { hostType: host.hostType, hostId: host.hostId, slotNo: 1 }, select: { sellerId: true } }).catch(() => null);
  return root ? { userId: user.id, sellerId: root.sellerId, walletId: root.sellerId, host: true, role } : null;
}

async function label(walletId: string): Promise<string> {
  // pointDebt 와 같은 이름(채널이면 [파트너] 이름) — 순환 참조를 피하려고 늦게 불러온다
  const { walletLabel } = await import("@/lib/live/pointDebt");
  return walletLabel(walletId);
}

// ── 충전 요청 ─────────────────────────────────────────────────────
/** 본사에 충전(또는 미납 결제) 요청 — 같은 지갑은 10분에 한 번만 새로 받는다 */
export async function createChargeRequest(opts: { sellerId: string; reason: "charge" | "debt"; userId?: string | null }): Promise<{ ok: boolean; again: boolean; id?: string }> {
  const walletId = await walletSellerId(opts.sellerId);
  const recent = await prisma.livePointCharge.findFirst({
    where: { sellerId: walletId, kind: CHARGE_KIND.REQUEST, status: CHARGE_STATUS.REQUESTED, createdAt: { gte: new Date(Date.now() - REQUEST_GAP_MS) } },
    select: { id: true },
  });
  if (recent) return { ok: true, again: true, id: recent.id };
  const balance = num((await prisma.sellerProfile.findUnique({ where: { id: walletId }, select: { livePointBalance: true } }))?.livePointBalance);
  const row = await prisma.livePointCharge.create({
    data: {
      sellerId: walletId, requestedSellerId: opts.sellerId, requestedById: opts.userId || null,
      kind: CHARGE_KIND.REQUEST, reason: opts.reason, status: CHARGE_STATUS.REQUESTED, balanceAtRequest: Math.floor(balance),
    },
  });
  const debt = balance < -0.5 ? Math.ceil(-balance) : 0;
  await notifyAdmins({
    title: opts.reason === "debt" ? "자체 송출 미납 결제 요청" : "자체 송출 포인트 충전 요청",
    message: `${await label(walletId)} · 잔액 ${Math.floor(balance).toLocaleString()}P${debt ? ` (미납 ${debt.toLocaleString()}P)` : ""}. 입금을 확인한 뒤 [충전 요청·결제 내역]에서 지급해 주세요.`,
    type: "system",
    linkUrl: ADMIN_CHARGES_LINK,
    eventKey: `live-point-request-${row.id}`,
  });
  return { ok: true, again: false, id: row.id };
}

/** 본사가 지급했을 때 — 그 지갑의 열린 충전 요청을 "지급 완료"로 닫는다(실패해도 지급은 그대로) */
export async function closeOpenRequests(walletId: string, ledgerId: string | null, adminId?: string | null): Promise<number> {
  try {
    const r = await prisma.livePointCharge.updateMany({
      where: { sellerId: walletId, kind: CHARGE_KIND.REQUEST, status: CHARGE_STATUS.REQUESTED },
      data: { status: CHARGE_STATUS.DONE, ledgerId, handledById: adminId || null, handledAt: new Date() },
    });
    return r.count;
  } catch (e) {
    console.error("[pointCharge] 충전 요청 닫기 실패:", e);
    return 0;
  }
}

/** 본사가 지급 없이 요청을 닫는다(중복 요청·취소 등) */
export async function cancelChargeRequest(id: string, adminId: string, memo: string): Promise<boolean> {
  const r = await prisma.livePointCharge.updateMany({
    where: { id, kind: CHARGE_KIND.REQUEST, status: CHARGE_STATUS.REQUESTED },
    data: { status: CHARGE_STATUS.CANCELED, handledById: adminId, handledAt: new Date(), memo: memo.slice(0, 500) || null },
  });
  return r.count > 0;
}

// ── 카드 결제 ─────────────────────────────────────────────────────
export async function prepareCardCharge(payer: PointPayer, amount: number, returnPath: string | null) {
  const q = cardQuote(amount);
  return prisma.livePointCharge.create({
    data: {
      sellerId: payer.walletId, requestedSellerId: payer.sellerId, requestedById: payer.userId,
      kind: CHARGE_KIND.CARD, status: CHARGE_STATUS.PENDING,
      points: q.points, amount: q.amount, vat: q.vat, totalAmount: q.totalAmount, returnPath,
      balanceAtRequest: Math.floor(num((await prisma.sellerProfile.findUnique({ where: { id: payer.walletId }, select: { livePointBalance: true } }))?.livePointBalance)),
    },
  });
}

/** 결제 승인 뒤 — 아직 PAID 가 아닌 건만 PAID 로 바꾸고 포인트를 넣는다(중복 콜백에도 한 번만). */
export async function completeCardCharge(chargeId: string, pgTid: string | null): Promise<{ credited: boolean; balance?: number }> {
  const charge = await prisma.livePointCharge.findUnique({ where: { id: chargeId } });
  if (!charge || charge.kind !== CHARGE_KIND.CARD) throw new Error("충전 건을 찾을 수 없습니다.");
  const { adjustLivePoints } = await import("@/lib/livePoints");
  const r = await adjustLivePoints({
    sellerId: charge.sellerId,
    amount: charge.points,
    memo: `[카드 결제] ${charge.totalAmount.toLocaleString()}원(부가세 ${charge.vat.toLocaleString()}원 포함)${pgTid ? ` 결제번호 ${pgTid}` : ""}`,
    cardChargeId: charge.id,
    cardPgTid: pgTid,
  });
  if (!r.applied) return { credited: false };
  const name = await label(charge.sellerId);
  await notifyAdmins({
    title: "자체 송출 포인트 카드 결제",
    message: `${name} · ${charge.totalAmount.toLocaleString()}원 결제(부가세 ${charge.vat.toLocaleString()}원 포함) · ${charge.points.toLocaleString()}P 충전 · 잔액 ${Math.floor(r.balance).toLocaleString()}P`,
    type: "system",
    linkUrl: ADMIN_CHARGES_LINK,
    eventKey: `live-point-card-${charge.id}`,
  });
  await notifyPointRecipients(charge.sellerId, "자체 송출 포인트 충전 완료",
    `카드 결제 ${charge.totalAmount.toLocaleString()}원으로 ${charge.points.toLocaleString()}P가 충전됐어요. 지금 잔액은 ${Math.floor(r.balance).toLocaleString()}P예요.`,
    `live-point-card-done-${charge.id}`).catch(() => {});
  return { credited: true, balance: r.balance };
}

/** 결제 실패 — 결제 완료(PAID) 건은 절대 실패로 덮지 않는다 */
export async function failCardCharge(chargeId: string, reason: string, pgTid?: string | null) {
  await prisma.livePointCharge.updateMany({
    where: { id: chargeId, kind: CHARGE_KIND.CARD, status: CHARGE_STATUS.PENDING },
    data: { status: CHARGE_STATUS.FAILED, failReason: reason.slice(0, 300), ...(pgTid ? { pgTid } : {}) },
  });
}

// ── 본사 목록 ─────────────────────────────────────────────────────
export type ChargeListRow = {
  id: string;
  source: "REQUEST" | "CARD" | "GRANT" | "WAIVE";
  walletId: string;
  name: string;
  reason: string | null;
  points: number;
  amount: number;
  vat: number;
  totalAmount: number;
  pgTid: string | null;
  status: string;
  failReason: string | null;
  balanceAtRequest: number | null;
  memo: string | null;
  createdAt: string;
  handledAt: string | null;
  requesterName: string | null;
  handlerName: string | null;
};

/** 기간 안의 충전 요청·카드 결제·본사 지급(면제 포함)을 최신순으로 */
export async function listCharges(start: Date, end: Date): Promise<{ rows: ChargeListRow[]; summary: { openRequests: number; cardPaidCount: number; cardPaidTotal: number; cardPaidPoints: number; cardVat: number; grantedPoints: number; failedCount: number } }> {
  const [charges, ledgers, openRequests] = await Promise.all([
    prisma.livePointCharge.findMany({ where: { createdAt: { gte: start, lt: end } }, orderBy: { createdAt: "desc" }, take: 2000 }),
    prisma.livePointLedger.findMany({
      where: { type: { in: [LIVE_POINT_TYPES.GRANT, LIVE_POINT_TYPES.WAIVE] }, createdAt: { gte: start, lt: end } },
      orderBy: { createdAt: "desc" },
      take: 2000,
      select: { id: true, sellerId: true, type: true, amount: true, memo: true, createdAt: true, createdById: true },
    }),
    // 열린 요청은 기간과 상관없이 센다(놓친 요청이 없도록)
    prisma.livePointCharge.count({ where: { kind: CHARGE_KIND.REQUEST, status: CHARGE_STATUS.REQUESTED } }),
  ]);
  // 카드 결제로 들어간 원장 줄은 카드 결제 줄과 겹치므로 뺀다
  const cardLedgers = new Set(charges.filter((c) => c.kind === CHARGE_KIND.CARD && c.ledgerId).map((c) => c.ledgerId!));
  const grants = ledgers.filter((l) => !cardLedgers.has(l.id));
  const walletIds = [...new Set([...charges.map((c) => c.sellerId), ...grants.map((g) => g.sellerId)])];
  const userIds = [...new Set([...charges.flatMap((c) => [c.requestedById, c.handledById]), ...grants.map((g) => g.createdById)].filter(Boolean) as string[])];
  const [names, users] = await Promise.all([
    Promise.all(walletIds.map(async (id) => [id, await label(id).catch(() => "셀러")] as const)),
    userIds.length ? prisma.user.findMany({ where: { id: { in: userIds } }, select: { id: true, name: true } }) : Promise.resolve([]),
  ]);
  const nameOf = new Map(names);
  const userOf = new Map(users.map((u) => [u.id, u.name]));
  const rows: ChargeListRow[] = [
    ...charges.map((c) => ({
      id: c.id, source: c.kind as "REQUEST" | "CARD", walletId: c.sellerId, name: nameOf.get(c.sellerId) ?? "셀러", reason: c.reason,
      points: c.points, amount: c.amount, vat: c.vat, totalAmount: c.totalAmount, pgTid: c.pgTid, status: c.status, failReason: c.failReason,
      balanceAtRequest: c.balanceAtRequest, memo: c.memo, createdAt: c.createdAt.toISOString(), handledAt: c.handledAt?.toISOString() ?? null,
      requesterName: c.requestedById ? userOf.get(c.requestedById) ?? null : null, handlerName: c.handledById ? userOf.get(c.handledById) ?? null : null,
    })),
    ...grants.map((g) => ({
      id: g.id, source: g.type as "GRANT" | "WAIVE", walletId: g.sellerId, name: nameOf.get(g.sellerId) ?? "셀러", reason: null,
      points: Math.round(num(g.amount)), amount: 0, vat: 0, totalAmount: 0, pgTid: null, status: "DONE", failReason: null,
      balanceAtRequest: null, memo: g.memo, createdAt: g.createdAt.toISOString(), handledAt: null,
      requesterName: null, handlerName: g.createdById ? userOf.get(g.createdById) ?? null : null,
    })),
  ].sort((a, b) => b.createdAt.localeCompare(a.createdAt));
  const paid = charges.filter((c) => c.kind === CHARGE_KIND.CARD && c.status === CHARGE_STATUS.PAID);
  return {
    rows,
    summary: {
      openRequests,
      cardPaidCount: paid.length,
      cardPaidTotal: paid.reduce((s, c) => s + c.totalAmount, 0),
      cardPaidPoints: paid.reduce((s, c) => s + c.points, 0),
      cardVat: paid.reduce((s, c) => s + c.vat, 0),
      grantedPoints: grants.filter((g) => g.type === LIVE_POINT_TYPES.GRANT).reduce((s, g) => s + Math.round(num(g.amount)), 0),
      failedCount: charges.filter((c) => c.kind === CHARGE_KIND.CARD && c.status === CHARGE_STATUS.FAILED).length,
    },
  };
}
