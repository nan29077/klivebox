/**
 * 배송비 묶음 조회 — "같은 셀러에게서 나눠 결제해도 배송비는 처음 한 번"
 *
 * 2026-12-26 규칙(예전의 '같은 방송' 조건을 뺐다). 한 묶음으로 보는 앞 주문:
 *
 *   1) 같은 구매자 · 같은 셀러의 주문. 셀러샵 주문서(SocialOrder)와 일반 상품 주문(Order)을 함께 본다.
 *   2) 한국시간 기준 오늘 것. 방송이 자정을 넘기면 그 방송이 시작된 뒤의 것까지.
 *      열어 두면 한 달 전 주문까지 끌려와 배송비가 계속 깎인다.
 *   3) 아직 발송 전 — 이미 나간 상자와는 함께 묶을 수 없다.
 *   4) 취소된 건과 금액이 정해지지 않은 대기 주문서는 뺀다.
 *   5) 카드로 결제하는 주문은 실제로 결제가 끝난 앞 주문만 본다. 내지 않은 배송비를 돌려주지 않기 위해서다.
 *      계좌 입금 주문서끼리는 입금 전이어도 함께 본다(입금할 금액을 한 번에 맞춘다).
 */

import type { Prisma } from "@/generated/prisma";
import { prisma } from "@/lib/prisma";
import { parseQuickProductItems } from "@/lib/quickProduct";
import { ORDER_TYPE, normalizeOrderType } from "@/lib/shopOrderForm";
import { transactionWithRetry } from "@/lib/txRetry";
import { BUNDLED_NOTICE, planBundleShipping, refundNotice, type BundledOrder, type ShippingItem } from "@/lib/quickProductShipping";

type Db = Prisma.TransactionClient;

/** 아직 발송하지 않은 단계 — 이 상태의 주문서만 배송비를 되돌릴 수 있다 */
export const PRE_SHIP_STATUSES = ["AWAITING_PAYMENT", "PAID", "PENDING", "PREPARING"] as const;
/** 결제창을 열어 둔 주문이 앞 배송비 할인을 붙잡아 두는 시간(결제 안 된 주문 정리와 같은 30분) */
const HOLD_MS = 30 * 60_000;
/** 켜 둔 채 잊은 방송 때문에 묶음 기간이 끝없이 늘어나지 않게 */
const LIVE_LOOKBACK_MS = 24 * 60 * 60_000;

/** 한국시간 기준 오늘 0시 */
export function startOfTodayKST(now: Date = new Date()): Date {
  const kst = new Date(now.getTime() + 9 * 60 * 60 * 1000);
  kst.setUTCHours(0, 0, 0, 0);
  return new Date(kst.getTime() - 9 * 60 * 60 * 1000);
}

export interface BundleQuery {
  /** SellerProfile.id */
  sellerId: string;
  /** 구매자 계정 */
  buyerUserId: string;
  /** 결제가 끝난 앞 주문만 볼지 — 카드·간편결제 주문은 true, 계좌 입금 주문서는 false */
  paidOnly: boolean;
  /** 계산에서 뺄 주문(자기 자신) */
  excludeId?: string;
  /** 기준 시각. 이 시각 뒤에 만든 주문은 보지 않는다 */
  now?: Date;
  /** 결제 뒤 안내용 — 그사이 발송된 앞 주문도 포함한다 */
  anyStage?: boolean;
}

/** 묶음이 시작되는 시각 — 오늘 0시, 지금 방송이 어제 시작됐으면 그 시작 시각 */
async function bundleStart(db: Db, sellerId: string, now: Date): Promise<Date> {
  const today = startOfTodayKST(now);
  const live = await db.liveStream.findFirst({
    where: {
      sellerId,
      startedAt: { gte: new Date(now.getTime() - LIVE_LOOKBACK_MS), lt: today },
      OR: [{ status: "LIVE" }, { endedAt: { gte: now } }],
    },
    orderBy: { startedAt: "asc" },
    select: { startedAt: true },
  });
  return live?.startedAt ?? today;
}

/** 상품 주문 줄에 지금 상품의 배송 설정을 붙인다. 지운 상품은 그때 낸 배송비를 그대로 본다. */
async function orderShippingItems(
  db: Db,
  orders: { shippingFee: unknown; items: { itemType: string; productId: string; quantity: number; price: unknown }[] }[],
): Promise<ShippingItem[][]> {
  const ids = (type: string) => [...new Set(orders.flatMap((o) => o.items.filter((i) => (i.itemType === "DIRECT" ? "DIRECT" : "PRODUCT") === type).map((i) => i.productId)))];
  const products = await db.product.findMany({
    where: { id: { in: ids("PRODUCT") } },
    select: { id: true, shippingFee: true, freeShipping: true, freeShippingThreshold: true },
  });
  const directs = await db.directProduct.findMany({ where: { id: { in: ids("DIRECT") } }, select: { id: true, shippingFee: true } });
  const config = new Map<string, { shippingFee: number; freeShippingThreshold: number | null }>();
  for (const p of products) {
    config.set(`PRODUCT:${p.id}`, {
      shippingFee: p.freeShipping ? 0 : Number(p.shippingFee),
      freeShippingThreshold: p.freeShippingThreshold == null ? null : Number(p.freeShippingThreshold),
    });
  }
  for (const d of directs) config.set(`DIRECT:${d.id}`, { shippingFee: Number(d.shippingFee), freeShippingThreshold: null });
  return orders.map((o) => o.items.map((i) => ({
    price: Number(i.price),
    quantity: i.quantity,
    ...(config.get(`${i.itemType === "DIRECT" ? "DIRECT" : "PRODUCT"}:${i.productId}`)
      ?? { shippingFee: Math.max(0, Number(o.shippingFee)), freeShippingThreshold: null }),
  })));
}

/**
 * 이번 주문과 묶어야 할 앞 주문들을 읽어 온다.
 * 하나도 없으면 빈 배열이다 — 그러면 배송비는 이번 주문만으로 계산된다.
 */
export async function loadShippingBundle(q: BundleQuery, db: Db = prisma): Promise<BundledOrder[]> {
  if (!q.sellerId || !q.buyerUserId) return [];
  const now = q.now ?? new Date();
  const since = await bundleStart(db, q.sellerId, now);
  const createdAt = { gte: since, ...(q.now ? { lt: q.now } : {}) };
  const other = q.excludeId ? { id: { not: q.excludeId } } : {};
  const holding = { gte: new Date(now.getTime() - HOLD_MS) };

  // ★ 빈 값(NULL)인 행이 통째로 빠지지 않게 NOT·notIn 대신 OR null 로 묶는다.
  const forms = await db.socialOrder.findMany({
    where: {
      ...other,
      sellerId: q.sellerId,
      buyerUserId: q.buyerUserId,
      createdAt,
      isWaiting: false,
      quickProductItems: { not: null },
      AND: [
        { OR: [{ cancelStatus: null }, { cancelStatus: { not: "COMPLETED" } }] },
        ...(q.anyStage ? [] : [{ OR: [{ shippingStatus: null }, { shippingStatus: { in: [...PRE_SHIP_STATUSES] } }] }]),
        {
          OR: [
            { paymentStatus: "PAID" },
            { status: "CONFIRMED" },
            ...(q.paidOnly ? [] : [{ orderType: ORDER_TYPE.ACCOUNT }, { orderType: null }]),
            // 결제창을 연 주문서가 앞 배송비를 이미 빼 간 경우 — 다른 창에서 한 번 더 빼지 않게 한다
            { orderType: ORDER_TYPE.CARD, shippingAdjust: { gt: 0 }, paymentPgOrderId: { not: null }, updatedAt: holding },
          ],
        },
      ],
    },
    orderBy: { createdAt: "asc" },
    select: { quickProductItems: true, shippingFee: true, shippingAdjust: true, partialCancelledAmount: true, orderType: true, paymentStatus: true, status: true },
    // 하루에 수십 번 주문하는 경우는 없다. 혹시 몰라 상한만 둔다.
    take: 100,
  });

  const orders = await db.order.findMany({
    where: {
      ...other,
      sellerId: q.sellerId,
      userId: q.buyerUserId,
      createdAt,
      OR: [
        {
          paymentStatus: "COMPLETED",
          status: { in: q.anyStage ? ["PAID", "CONFIRMED", "SHIPPING", "DELIVERED"] : ["PAID", "CONFIRMED"] },
          ...(q.anyStage ? {} : { AND: [{ OR: [{ deliveryStatus: null }, { deliveryStatus: { in: ["PAYMENT_COMPLETED", "PREPARING"] } }] }] }),
        },
        // 결제창을 연 채 앞 배송비를 이미 빼 간 주문
        { status: "PENDING", paymentStatus: "PENDING", shippingFee: { lt: 0 }, createdAt: holding },
      ],
    },
    orderBy: { createdAt: "asc" },
    select: {
      paymentStatus: true, shippingFee: true, partialCancelAmount: true,
      items: { select: { itemType: true, productId: true, quantity: true, price: true } },
    },
    take: 100,
  });

  if (!forms.length && !orders.length) return [];
  const seller = forms.length
    ? await db.sellerProfile.findUnique({ where: { id: q.sellerId }, select: { freeShippingThreshold: true } })
    : null;
  const threshold = seller?.freeShippingThreshold == null ? null : Number(seller.freeShippingThreshold);
  const orderItems = await orderShippingItems(db, orders);

  const formRows = forms.map((r): BundledOrder => {
    const adjust = Number(r.shippingAdjust ?? 0);
    // 아직 결제 전인 카드 주문서는 '빼 간 금액'만 센다
    if (normalizeOrderType(r.orderType) === ORDER_TYPE.CARD && r.paymentStatus !== "PAID" && r.status !== "CONFIRMED") {
      return { items: [], shippingFee: 0, shippingAdjust: adjust };
    }
    return {
      items: parseQuickProductItems(r.quickProductItems).map((it) => ({
        price: it.price, quantity: it.quantity, shippingFee: it.shippingFee ?? 0, shipSeparately: it.shipSeparately ?? false, freeShippingThreshold: threshold,
      })),
      shippingFee: Number(r.shippingFee ?? 0),
      shippingAdjust: adjust,
      cancelledAmount: r.partialCancelledAmount,
    };
  });
  const orderRows = orders.map((o, i): BundledOrder => {
    const fee = Number(o.shippingFee);
    return {
      items: o.paymentStatus === "COMPLETED" ? orderItems[i] : [],
      shippingFee: Math.max(0, fee),
      shippingAdjust: Math.max(0, -fee),
      cancelledAmount: Number(o.partialCancelAmount),
    };
  });
  return [...formRows, ...orderRows];
}

/** 앞 배송비를 빼 주기 직전에 금액이 그사이 바뀐 것을 알았을 때 */
export class ShippingBundleChangedError extends Error {}

/**
 * 앞 배송비를 빼 주는 주문을 저장하기 직전, 같은 구매자의 다른 결제와 줄을 세우고 금액을 다시 확인한다.
 * 창을 두 개 열어 동시에 결제해도 같은 배송비를 두 번 빼 주지 않는다. 트랜잭션의 첫 문장으로 부른다.
 */
export async function lockShippingBundle(tx: Db, q: BundleQuery, seen: BundledOrder[]): Promise<void> {
  await tx.$queryRaw`SELECT id FROM users WHERE id = ${q.buyerUserId} FOR UPDATE`;
  const fresh = await loadShippingBundle(q, tx);
  if (JSON.stringify(fresh) !== JSON.stringify(seen)) throw new ShippingBundleChangedError();
}

/**
 * 결제 전인 카드 주문서의 배송비를 지금 기준으로 다시 맞춘다(결제 화면을 열 때·결제창을 띄울 때).
 * 주문서 두 장을 먼저 써 두고 차례로 결제해도 배송비는 한 번만 받는다.
 * 셀러가 금액을 직접 고친 주문서는 건드리지 않는다. 돌려주는 값은 지금 청구할 금액.
 */
export async function refreshFormShipping(orderId: string, opts: { launching?: boolean } = {}): Promise<number | null> {
  return transactionWithRetry(prisma, async (tx) => {
    const owner = await tx.socialOrder.findUnique({ where: { id: orderId }, select: { buyerUserId: true } });
    if (owner?.buyerUserId) await tx.$queryRaw`SELECT id FROM users WHERE id = ${owner.buyerUserId} FOR UPDATE`;
    const order = await tx.socialOrder.findUnique({ where: { id: orderId } });
    if (!order) return null;
    const amount = order.amount == null ? null : Number(order.amount);
    const items = parseQuickProductItems(order.quickProductItems);
    if (
      !order.buyerUserId || amount === null || !items.length || order.isWaiting ||
      normalizeOrderType(order.orderType) !== ORDER_TYPE.CARD || order.paymentStatus !== "PENDING" ||
      order.status === "CONFIRMED" || order.cancelStatus || order.shippingFee == null
    ) return amount;
    const goods = items.reduce((sum, it) => sum + it.price * it.quantity, 0);
    const saved = goods + Number(order.shippingFee) - Number(order.shippingAdjust ?? 0);
    // 상품 합계나 총액이 저장된 내역과 다르면 셀러가 직접 정한 금액이다
    if (Number(order.productAmount ?? -1) !== goods || amount !== saved) return amount;
    const seller = await tx.sellerProfile.findUnique({ where: { id: order.sellerId }, select: { freeShippingThreshold: true } });
    const previous = await loadShippingBundle({ sellerId: order.sellerId, buyerUserId: order.buyerUserId, paidOnly: true, excludeId: order.id }, tx);
    const plan = planBundleShipping(items, previous, { freeShippingThreshold: seller?.freeShippingThreshold == null ? null : Number(seller.freeShippingThreshold) });
    const changed = plan.shippingFee !== Number(order.shippingFee) || plan.shippingAdjust !== Number(order.shippingAdjust ?? 0);
    if (changed || opts.launching) {
      await tx.socialOrder.updateMany({
        where: { id: order.id, paymentStatus: "PENDING" },
        data: {
          ...(changed ? {
            amount: plan.total, paymentAmount: plan.total, productAmount: plan.productAmount,
            shippingFee: plan.shippingFee, shippingAdjust: plan.shippingAdjust,
          } : {}),
          // 결제창을 연 표시 — 이 주문서가 빼 간 배송비를 다른 주문이 또 빼지 않게 한다
          ...(opts.launching ? { paymentPgOrderId: `SF${order.id}`, updatedAt: new Date() } : {}),
        },
      });
    }
    return plan.total;
  });
}

type NoticeOrder = {
  id: string; sellerId: string; buyerUserId: string | null; createdAt: Date | null;
  shippingFee: number | null; shippingAdjust: number; total: number; paidOnly: boolean;
};

/** 결제가 끝난 주문에 보여 줄 배송비 안내(완료 화면·주문 상세·종 알림). 앞 주문과 상관없으면 null */
async function doneNotice(o: NoticeOrder): Promise<string | null> {
  if (o.shippingAdjust > 0) return refundNotice(o.shippingAdjust, o.total, true);
  if (o.shippingFee === null || !o.buyerUserId || !o.createdAt) return null;
  const previous = await loadShippingBundle({
    sellerId: o.sellerId, buyerUserId: o.buyerUserId, paidOnly: o.paidOnly, excludeId: o.id, now: o.createdAt, anyStage: true,
  });
  const plan = planBundleShipping([], previous);
  // 이번에 낸 '따로 보냄' 배송비가 있어도, 함께 보내는 배송비를 앞에서 냈으면 안내한다
  return plan.alreadyPaid > 0 ? BUNDLED_NOTICE : null;
}

export async function orderShippingNotice(orderId: string): Promise<string | null> {
  try {
    const o = await prisma.order.findUnique({
      where: { id: orderId },
      select: { id: true, sellerId: true, userId: true, createdAt: true, shippingFee: true, finalAmount: true },
    });
    if (!o || Number(o.shippingFee) > 0) return null;
    return await doneNotice({
      id: o.id, sellerId: o.sellerId, buyerUserId: o.userId, createdAt: o.createdAt, paidOnly: true,
      shippingFee: Math.max(0, Number(o.shippingFee)), shippingAdjust: Math.max(0, -Number(o.shippingFee)), total: Number(o.finalAmount),
    });
  } catch (e) {
    console.error("[shippingBundle] 배송비 안내 확인 실패:", (e as Error)?.message ?? e);
    return null;
  }
}

export async function formShippingNotice(orderId: string): Promise<string | null> {
  try {
    const o = await prisma.socialOrder.findUnique({
      where: { id: orderId },
      select: { id: true, sellerId: true, buyerUserId: true, createdAt: true, orderType: true, quickProductItems: true, shippingFee: true, shippingAdjust: true, amount: true },
    });
    if (!o || o.shippingFee == null) return null;
    const separate = parseQuickProductItems(o.quickProductItems).reduce((sum, it) => sum + (it.shipSeparately ? it.shippingFee ?? 0 : 0), 0);
    if (Number(o.shippingFee) > separate) return null;
    return await doneNotice({
      id: o.id, sellerId: o.sellerId, buyerUserId: o.buyerUserId, createdAt: o.createdAt,
      paidOnly: normalizeOrderType(o.orderType) === ORDER_TYPE.CARD,
      shippingFee: Number(o.shippingFee), shippingAdjust: Number(o.shippingAdjust ?? 0), total: Number(o.amount ?? 0),
    });
  } catch (e) {
    console.error("[shippingBundle] 배송비 안내 확인 실패:", (e as Error)?.message ?? e);
    return null;
  }
}
