// 판매 경로별 매출 (2026-11-26, K 라이브 박스 공통)
//  - 라이브 판매 = 본 사이트 주문(결제 완료, 취소·환불 제외, 배송비·부분취소 차감) + 카드 주문서(취소 제외, 부분취소 차감)
//               계좌입금 주문서는 매출에 넣지 않는다(기존 원칙)
//  - 쿠폰·추천 코드 판매 = 몰(K 브랜드몰·K 브랜드몰)에서 셀러 쿠폰·추천 코드로 들어온 회원 구매(captainSellerId = 이 셀러)
//               할인 후 상품 금액(배송비 제외), 취소·반품 제외. 셀러 적립(추천 수익)도 함께 보여 준다.
//  정산 방식은 그대로(라이브 = 셀러 정산·출금 / 쿠폰·추천 = 적립·몰 출금) — 여기서는 보기만 모은다.
// 서버 전용.
type Db = any;
const n = (v: unknown) => (v == null ? 0 : Number(v) || 0);
export const MALL_SOLD = ["PAID", "PREPARING", "SHIPPING", "DELIVERED", "CONFIRMED"];

export function kstMonthRange(month?: string | null) {
  const m = month && /^\d{4}-\d{2}$/.test(month) ? month : new Date(Date.now() + 9 * 3600_000).toISOString().slice(0, 7);
  const [y, mm] = m.split("-").map(Number);
  const from = new Date(`${m}-01T00:00:00+09:00`);
  const nm = mm === 12 ? `${y + 1}-01` : `${y}-${String(mm + 1).padStart(2, "0")}`;
  return { month: m, from, to: new Date(`${nm}-01T00:00:00+09:00`) };
}

export type ChannelTotals = { live: number; liveCount: number; coupon: number; couponCount: number; couponReward: number };

export async function channelTotals(db: Db, sellerProfileId: string, from: Date, to: Date): Promise<ChannelTotals> {
  const out: ChannelTotals = { live: 0, liveCount: 0, coupon: 0, couponCount: 0, couponReward: 0 };
  const paid = { gte: from, lt: to };
  try {
    const orders = await db.order.findMany({
      where: { sellerId: sellerProfileId, paymentStatus: "COMPLETED", status: { notIn: ["CANCELLED", "REFUNDED", "REFUND_REQUESTED"] }, paidAt: paid },
      select: { finalAmount: true, shippingFee: true, partialCancelAmount: true },
    });
    for (const o of orders) {
      out.live += Math.max(0, n(o.finalAmount) - n(o.shippingFee) - n(o.partialCancelAmount));
      out.liveCount++;
    }
  } catch (e) {
    console.error("[salesChannels] 주문 집계 오류:", (e as Error)?.message);
  }
  try {
    const so = await db.socialOrder.findMany({
      where: { sellerId: sellerProfileId, paymentStatus: "PAID", orderType: "CARD", paidAt: paid, AND: [{ OR: [{ cancelStatus: null }, { NOT: { cancelStatus: "COMPLETED" } }] }] },
      select: { amount: true, partialCancelledAmount: true },
    });
    for (const o of so) {
      out.live += Math.max(0, n(o.amount) - n(o.partialCancelledAmount));
      out.liveCount++;
    }
  } catch (e) {
    console.error("[salesChannels] 카드 주문서 집계 오류:", (e as Error)?.message);
  }
  try {
    const rows = await db.mallOrder.findMany({
      where: { captainSellerId: sellerProfileId, entryType: "SELLER", status: { in: MALL_SOLD }, paidAt: paid },
      select: { id: true, itemAmount: true },
    });
    for (const r of rows) {
      out.coupon += n(r.itemAmount);
      out.couponCount++;
    }
    if (rows.length) {
      const rw = await db.mallReward.findMany({ where: { orderId: { in: rows.map((r: any) => r.id) }, type: "CAPTAIN_COMMISSION", sellerId: sellerProfileId, status: { not: "CANCELLED" } }, select: { amount: true } }).catch(() => []);
      for (const x of rw) out.couponReward += n(x.amount);
    }
  } catch {
    /* 몰 표 없음 */
  }
  out.live = Math.round(out.live);
  out.coupon = Math.round(out.coupon);
  out.couponReward = Math.round(out.couponReward);
  return out;
}

export type CouponOrderRow = { id: string; orderNumber: string; status: string; buyerName: string; productSummary: string; itemAmount: number; reward: number; rewardStatus: string | null; paidAt: Date | null };

/** 쿠폰·추천 코드 판매 목록(기간) — 구매자 이름은 가운데를 가린다 */
export async function couponOrders(db: Db, sellerProfileId: string, from: Date, to: Date, take = 300): Promise<CouponOrderRow[]> {
  try {
    const rows = await db.mallOrder.findMany({
      where: { captainSellerId: sellerProfileId, entryType: "SELLER", status: { not: "PENDING" }, paidAt: { gte: from, lt: to } },
      select: { id: true, orderNumber: true, status: true, userId: true, itemAmount: true, paidAt: true, items: { select: { productName: true, quantity: true } } },
      orderBy: { paidAt: "desc" },
      take,
    });
    if (!rows.length) return [];
    const [users, rewards] = await Promise.all([
      db.user.findMany({ where: { id: { in: [...new Set(rows.map((r: any) => r.userId))] } }, select: { id: true, name: true } }),
      db.mallReward.findMany({ where: { orderId: { in: rows.map((r: any) => r.id) }, type: "CAPTAIN_COMMISSION", sellerId: sellerProfileId }, select: { orderId: true, amount: true, status: true } }).catch(() => []),
    ]);
    const un = new Map(users.map((u: any) => [u.id, u.name ?? ""]));
    const rm = new Map(rewards.map((r: any) => [r.orderId, r]));
    const mask = (name: string) => (name.length <= 1 ? name : name.length === 2 ? `${name[0]}*` : `${name[0]}${"*".repeat(name.length - 2)}${name[name.length - 1]}`);
    return rows.map((r: any) => {
      const first = r.items?.[0];
      const more = (r.items?.length ?? 0) - 1;
      const rw: any = rm.get(r.id);
      return {
        id: r.id,
        orderNumber: r.orderNumber,
        status: r.status,
        buyerName: mask(String(un.get(r.userId) ?? "")),
        productSummary: first ? `${first.productName}${first.quantity > 1 ? ` ×${first.quantity}` : ""}${more > 0 ? ` 외 ${more}건` : ""}` : "-",
        itemAmount: Math.round(n(r.itemAmount)),
        reward: rw ? Math.round(n(rw.amount)) : 0,
        rewardStatus: rw?.status ?? null,
        paidAt: r.paidAt ?? null,
      };
    });
  } catch {
    return [];
  }
}
