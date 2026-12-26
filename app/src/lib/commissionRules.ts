// 주문 커미션(레퍼럴·파트너·멘토·총판) 공통 규칙 (2026-11-22)
//
// 1) 취소·부분취소 반영 — syncCommissionsForCancel
//    주문의 남은 결제액 비율만큼 커미션을 줄인다. 전액취소면 0원.
//    - 아직 정산에 묶이지 않은 커미션(PENDING)은 금액을 바로 고친다(0원이면 CANCELLED).
//    - 이미 정산에 묶였거나 지급된 커미션(CONFIRMED·PAID)은 손대지 않고
//      차액만큼 '차감(adjust)' 커미션(음수, PENDING)을 새로 만들어 다음 정산에서 뺀다.
//    - 레퍼럴·멘토 커미션은 시스템에서 지급 처리하지 않는 표시용 적립이라 금액만 고친다.
//      (레퍼럴은 셀러 누적 적립액 totalReferralEarnings 도 같은 차액만큼 줄인다)
//
// 2) 정산 가능 조건 — isCommissionOrderReleased
//    셀러 정산과 같은 기준: 결제완료 + 취소·환불 아님 + 취소 진행 중 아님 + 결제일로부터 영업일 N일 경과.
//    차감(adjust) 커미션은 회수분이라 조건 없이 다음 정산에 포함한다.

import { getKstSettlementDate, isSettlementReleased } from "@/lib/businessDays";
import { partnerTablesReady } from "@/lib/partnerCommission";

type Db = any; // PrismaClient 또는 트랜잭션 클라이언트

export const ADJUST_SOURCE = "adjust";

const CANCELLED_ORDER_STATUSES = ["CANCELLED", "REFUNDED", "REFUND_REQUESTED"];
const CANCEL_PENDING_STATUSES = ["REQUESTED", "DEPOSIT_CONFIRMED", "APPROVED"];

export interface CommissionOrderInfo {
  paymentStatus: string;
  status: string;
  cancelStatus?: string | null;
  paidAt?: Date | null;
  createdAt: Date;
}

export const COMMISSION_ORDER_SELECT = {
  paymentStatus: true,
  status: true,
  cancelStatus: true,
  paidAt: true,
  createdAt: true,
} as const;

export function isCommissionOrderReleased(
  order: CommissionOrderInfo | null | undefined,
  settleDays: number,
  now: Date = new Date(),
): boolean {
  if (!order) return false;
  if (order.paymentStatus !== "COMPLETED") return false;
  if (CANCELLED_ORDER_STATUSES.includes(order.status)) return false;
  if (order.cancelStatus && CANCEL_PENDING_STATUSES.includes(order.cancelStatus)) return false;
  const saleDate = order.paidAt ?? order.createdAt;
  return isSettlementReleased(getKstSettlementDate(saleDate, settleDays), now);
}

// 결제완료 + 취소 아님 — 정산일 전이거나 취소 진행 중이면 '정산 대기'
export function isCommissionOrderAlive(order: CommissionOrderInfo | null | undefined): boolean {
  if (!order) return false;
  return order.paymentStatus === "COMPLETED" && !CANCELLED_ORDER_STATUSES.includes(order.status);
}

// 커미션 한 건이 지금 정산에 들어갈 수 있는가 (차감분은 항상 포함)
export function isCommissionReleasable(
  c: { source?: string | null; order?: CommissionOrderInfo | null },
  settleDays: number,
  now: Date = new Date(),
): boolean {
  if (c.source === ADJUST_SOURCE) return true;
  return isCommissionOrderReleased(c.order, settleDays, now);
}

// 2026-12-03: 배송비는 정산 대상이 아니므로 남은 비율도 상품 결제액(결제액 − 배송비) 기준으로 낸다
// (정산의 remainingOrderRatio·K 라이브 박스 keepRatio 와 같은 식). 환불액이 상품 결제액을 넘는 부분은 배송비 환불.
const ratioOf = (finalAmount: number, cancelled: number, shippingFee = 0) => {
  const productPaid = finalAmount - shippingFee; // 음수 배송비 = 앞서 낸 배송비를 이번 결제에서 뺀 금액
  if (cancelled > 0 && cancelled >= finalAmount) return 0;
  return productPaid > 0 ? Math.max(0, Math.min(1, (productPaid - Math.max(0, cancelled)) / productPaid)) : 0;
};

// 그룹(같은 수령인·같은 경로) 단위로 목표 금액에 맞춘다 — 파트너·총판 공용.
// rows: 해당 주문의 CANCELLED 가 아닌 커미션들
async function syncLockableGroup(opts: {
  rows: any[];
  amountField: string;
  ratioPrev: number;
  ratioNew: number;
  update: (id: string, data: Record<string, unknown>) => Promise<unknown>;
  createAdjust: (base: any, amount: number) => Promise<unknown>;
}) {
  const { rows, amountField, ratioPrev, ratioNew } = opts;
  if (rows.length === 0 || ratioPrev <= 0) return;
  const amt = (r: any) => Number(r[amountField] ?? 0);
  const effective = rows.reduce((s, r) => s + amt(r), 0);
  const target = ratioNew <= 0 ? 0 : Math.round((effective / ratioPrev) * ratioNew);
  if (Math.abs(target - effective) < 1) return;

  const locked = rows.filter((r) => r.status === "PAID" || r.status === "CONFIRMED");
  const unlocked = rows.filter((r) => r.status === "PENDING");
  const lockedSum = locked.reduce((s, r) => s + amt(r), 0);

  if (locked.length === 0) {
    // 아직 정산 전 — 금액을 바로 고친다
    if (target <= 0) {
      for (const r of unlocked) await opts.update(r.id, { status: "CANCELLED" });
      return;
    }
    const [first, ...others] = unlocked;
    const othersSum = others.reduce((s, r) => s + amt(r), 0);
    await opts.update(first.id, { [amountField]: target - othersSum });
    return;
  }

  // 일부가 이미 정산에 묶였거나 지급됨 — 미정산분을 정리하고 차감 한 건으로 다시 맞춘다
  for (const r of unlocked) await opts.update(r.id, { status: "CANCELLED" });
  const adjust = target - lockedSum;
  if (Math.abs(adjust) >= 1) {
    const base = locked.find((r) => r.source !== ADJUST_SOURCE) ?? locked[0];
    await opts.createAdjust(base, adjust);
  }
}

/**
 * 주문 취소·부분취소 후 호출 — 커미션을 남은 결제액 비율에 맞춘다.
 * prevCancelled: 이번 취소 전까지 취소된 누적 금액, newCancelled: 이번 취소 후 누적 금액.
 * 전액취소는 newCancelled = finalAmount.
 * 실패해도 환불 자체를 되돌릴 수는 없으므로 호출부는 오류를 기록만 하고 응답은 막지 않는다.
 */
export async function syncCommissionsForCancel(
  db: Db,
  args: { orderId: string; finalAmount: number; prevCancelled: number; newCancelled: number; shippingFee?: number },
): Promise<void> {
  const finalAmount = Math.round(Number(args.finalAmount) || 0);
  // 배송비를 넘기지 않은 호출부는 주문에서 읽는다(읽지 못하면 0원 — 예전과 같은 계산)
  let shippingFee = args.shippingFee;
  if (shippingFee == null) {
    const o = await db.order.findUnique({ where: { id: args.orderId }, select: { shippingFee: true } }).catch(() => null);
    shippingFee = Math.round(Number(o?.shippingFee ?? 0) || 0);
  }
  const ratioPrev = ratioOf(finalAmount, args.prevCancelled, shippingFee);
  const ratioNew = ratioOf(finalAmount, args.newCancelled, shippingFee);
  if (ratioPrev <= 0 || ratioNew >= ratioPrev) return;
  const orderId = args.orderId;
  const scale = (n: number) => (ratioNew <= 0 ? 0 : Math.round((n / ratioPrev) * ratioNew));

  // ── 레퍼럴 (표시용 적립 + 셀러 누적 적립액) ──
  const referrals = await db.referralCommission.findMany({
    where: { orderId, status: { not: "CANCELLED" } },
  });
  for (const r of referrals) {
    const cur = Number(r.commissionAmount);
    const next = scale(cur);
    if (Math.abs(next - cur) < 1 && next > 0) continue;
    await db.referralCommission.update({
      where: { id: r.id },
      data: next <= 0 ? { status: "CANCELLED" } : { commissionAmount: next },
    });
    const dec = next <= 0 ? cur : cur - next;
    if (dec > 0) {
      await db.sellerProfile.update({
        where: { id: r.sellerId },
        data: { totalReferralEarnings: { decrement: dec } },
      });
    }
  }

  // ── 멘토 (표시용 적립) ──
  const mentors = await db.mentorCommission.findMany({
    where: { orderId, status: { not: "CANCELLED" } },
  });
  for (const m of mentors) {
    const cur = Number(m.commissionAmount);
    const next = scale(cur);
    if (Math.abs(next - cur) < 1 && next > 0) continue;
    await db.mentorCommission.update({
      where: { id: m.id },
      data: next <= 0 ? { status: "CANCELLED" } : { commissionAmount: next },
    });
  }

  // ── 파트너 마진 (정산 지급 대상) ──
  const middles = await db.middleAdminCommission.findMany({
    where: { orderId, status: { not: "CANCELLED" } },
    orderBy: { createdAt: "asc" },
  });
  const middleGroups = new Map<string, any[]>();
  for (const m of middles) {
    const k = `${m.middleAdminId}|${m.brandId ?? ""}|${m.sellerId ?? ""}`;
    middleGroups.set(k, [...(middleGroups.get(k) ?? []), m]);
  }
  for (const rows of middleGroups.values()) {
    await syncLockableGroup({
      rows,
      amountField: "marginAmount",
      ratioPrev,
      ratioNew,
      update: (id, data) => db.middleAdminCommission.update({ where: { id }, data }),
      createAdjust: (base, amount) =>
        db.middleAdminCommission.create({
          data: {
            middleAdminId: base.middleAdminId,
            orderId,
            source: ADJUST_SOURCE,
            brandId: base.brandId,
            sellerId: base.sellerId,
            orderAmount: 0,
            marginAmount: amount,
            status: "PENDING",
          },
        }),
    });
  }

  // ── 총판 커미션 (정산 지급 대상) ──
  if (!(await partnerTablesReady())) return;
  const partners = await db.partnerCommission.findMany({
    where: { orderId, status: { not: "CANCELLED" } },
    orderBy: { createdAt: "asc" },
  });
  const partnerGroups = new Map<string, any[]>();
  for (const p of partners) {
    const k = `${p.partnerUserId}|${p.brandId ?? ""}|${p.sellerId ?? ""}`;
    partnerGroups.set(k, [...(partnerGroups.get(k) ?? []), p]);
  }
  for (const rows of partnerGroups.values()) {
    await syncLockableGroup({
      rows,
      amountField: "commissionAmount",
      ratioPrev,
      ratioNew,
      update: (id, data) => db.partnerCommission.update({ where: { id }, data }),
      createAdjust: (base, amount) =>
        db.partnerCommission.create({
          data: {
            partnerUserId: base.partnerUserId,
            orderId,
            source: ADJUST_SOURCE,
            sellerId: base.sellerId,
            brandId: base.brandId,
            middleAdminId: base.middleAdminId,
            baseAmount: 0,
            commissionRate: base.commissionRate,
            commissionAmount: amount,
            status: "PENDING",
          },
        }),
    });
  }
}

// 호출부 공용 — 오류를 삼키고 기록만 한다
export async function syncCommissionsForCancelSafe(
  db: Db,
  args: { orderId: string; finalAmount: number; prevCancelled: number; newCancelled: number; shippingFee?: number },
): Promise<void> {
  try {
    await syncCommissionsForCancel(db, args);
  } catch (e) {
    console.error("[commission] 취소 반영 실패:", args.orderId, e);
  }
}

// 파트너 마진 중 '지금 정산 가능한' PENDING 건 (관리자 정산 화면·지급 처리 공용)
export async function loadPendingMiddleCommissions(
  db: Db,
  settleDays: number,
  middleAdminId?: string,
  now: Date = new Date(),
): Promise<{ releasable: any[]; waiting: any[] }> {
  const rows = await db.middleAdminCommission.findMany({
    where: { status: "PENDING", ...(middleAdminId ? { middleAdminId } : {}) },
    include: { order: { select: COMMISSION_ORDER_SELECT } },
    orderBy: { createdAt: "asc" },
  });
  const releasable: any[] = [];
  const waiting: any[] = [];
  for (const r of rows) {
    if (isCommissionReleasable(r, settleDays, now)) releasable.push(r);
    else if (isCommissionOrderAlive(r.order)) waiting.push(r);
    // 결제 실패·미결제·취소 주문의 적립은 어느 쪽에도 넣지 않는다(지급 대상 아님)
  }
  return { releasable, waiting };
}

// 총판 커미션 중 '지금 정산 가능한' PENDING 건 (총판 커미션은 주문과 외래키가 없어 주문을 따로 읽는다)
export async function loadPendingPartnerCommissions(
  db: Db,
  settleDays: number,
  partnerUserId?: string,
  now: Date = new Date(),
): Promise<{ releasable: any[]; waiting: any[] }> {
  if (!(await partnerTablesReady())) return { releasable: [], waiting: [] };
  const rows = await db.partnerCommission.findMany({
    where: { status: "PENDING", ...(partnerUserId ? { partnerUserId } : {}) },
    orderBy: { createdAt: "asc" },
  });
  const orderIds = [...new Set(rows.map((r: any) => r.orderId))] as string[];
  const orders = orderIds.length
    ? await db.order.findMany({ where: { id: { in: orderIds } }, select: { id: true, ...COMMISSION_ORDER_SELECT } })
    : [];
  const orderMap = new Map(orders.map((o: any) => [o.id, o]));
  const releasable: any[] = [];
  const waiting: any[] = [];
  for (const r of rows) {
    const withOrder = { ...r, order: orderMap.get(r.orderId) ?? null };
    if (isCommissionReleasable(withOrder, settleDays, now)) releasable.push(withOrder);
    else if (isCommissionOrderAlive(withOrder.order)) waiting.push(withOrder);
  }
  return { releasable, waiting };
}

// 주문별 중간관리자 마진·총판 커미션 합계 (플랫폼 순수익 계산용 — 플랫폼 몫에서 나가는 돈)
// 취소된 적립은 빼고, 취소 차감(음수)은 포함한다. 부분취소는 이미 비율대로 줄어 있다.
export async function commissionTotalsByOrder(
  db: Db,
  orderIds: string[],
): Promise<Map<string, { middle: number; partner: number }>> {
  const out = new Map<string, { middle: number; partner: number }>();
  if (orderIds.length === 0) return out;
  const get = (id: string) => {
    let v = out.get(id);
    if (!v) { v = { middle: 0, partner: 0 }; out.set(id, v); }
    return v;
  };
  const CHUNK = 1000;
  for (let i = 0; i < orderIds.length; i += CHUNK) {
    const ids = orderIds.slice(i, i + CHUNK);
    try {
      const mids = await db.middleAdminCommission.groupBy({
        by: ["orderId"],
        where: { orderId: { in: ids }, status: { not: "CANCELLED" } },
        _sum: { marginAmount: true },
      });
      for (const m of mids) get(m.orderId).middle += Number(m._sum.marginAmount ?? 0);
    } catch (e) {
      console.error("[commission] 중간관리자 마진 합계 실패:", e);
    }
    if (await partnerTablesReady()) {
      try {
        const pars = await db.partnerCommission.groupBy({
          by: ["orderId"],
          where: { orderId: { in: ids }, status: { not: "CANCELLED" } },
          _sum: { commissionAmount: true },
        });
        for (const r of pars) get(r.orderId).partner += Number(r._sum.commissionAmount ?? 0);
      } catch (e) {
        console.error("[commission] 총판 커미션 합계 실패:", e);
      }
    }
  }
  return out;
}

export function sumBy(rows: any[], field: string): number {
  return rows.reduce((s, r) => s + Number(r[field] ?? 0), 0);
}

export type CommissionStage = "releasable" | "waiting" | "processing" | "paid" | "excluded";

// 화면 표시용 단계 — 정산 가능 / 정산 대기 / 정산 처리 중 / 지급 완료 / 제외(취소·미결제)
export function commissionStage(
  c: { status: string; source?: string | null; order?: CommissionOrderInfo | null },
  settleDays: number,
  now: Date = new Date(),
): CommissionStage {
  if (c.status === "PAID") return "paid";
  if (c.status === "CONFIRMED") return "processing";
  if (c.status !== "PENDING") return "excluded";
  if (isCommissionReleasable(c, settleDays, now)) return "releasable";
  if (isCommissionOrderAlive(c.order)) return "waiting";
  return "excluded";
}

export interface CommissionLedgerRow {
  id: string;
  orderNumber: string;
  pathLabel: string; // 셀러·브랜드 이름 또는 "취소 차감"
  baseAmount: number;
  amount: number;
  stage: CommissionStage;
  createdAt: string;
}

export interface CommissionLedgerSummary {
  releasable: number;
  waiting: number;
  processing: number;
  paid: number;
}

export function summarizeLedger(rows: { stage: CommissionStage; amount: number }[]): CommissionLedgerSummary {
  const s: CommissionLedgerSummary = { releasable: 0, waiting: 0, processing: 0, paid: 0 };
  for (const r of rows) if (r.stage !== "excluded") s[r.stage] += r.amount;
  return s;
}
