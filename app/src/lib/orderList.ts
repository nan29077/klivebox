// 주문 관리 목록(본사·파트너·브랜드·총판) 공용 조회.
// 화면에는 최근 주문부터 일부만 불러온다. 대신
//  - 아직 처리할 일이 남은 주문(발송 전·취소 요청 중)은 오래됐어도 항상 함께 보여 주고
//  - 검색·기간·셀러 조건은 서버에서 전체 주문을 대상으로 찾을 수 있게 하고
//  - 매출 카드는 불러온 개수와 상관없이 전체 주문으로 계산한다.
import { prisma } from "@/lib/prisma";
import type { Prisma } from "@/generated/prisma";
import { firstParams } from "@/lib/firstParams";
import { fmtPhone } from "@/lib/format";
import { startOfTodaySeoul } from "@/lib/shopOrderSettlement";
import type { OrderListInfo, OrderSalesSummary } from "@/lib/orderListShared";

const STEP = 200;
const MAX = 3000;
const OPEN_MAX = 500;
const DAY = 86_400_000;
const YMD = /^\d{4}-\d{2}-\d{2}$/;

type SearchParams = Record<string, string | string[] | undefined> | undefined;

export function readOrderListInfo(sp: SearchParams): OrderListInfo {
  const p = firstParams(sp ?? {}) as Record<string, string | undefined>;
  const n = Math.floor(Number(p.n));
  const ymd = (v?: string) => (v && YMD.test(v) && !Number.isNaN(Date.parse(`${v}T00:00:00+09:00`)) ? v : "");
  return {
    limit: Number.isFinite(n) ? Math.min(MAX, Math.max(STEP, n)) : STEP,
    step: STEP,
    max: MAX,
    more: false,
    q: (p.q ?? "").trim().slice(0, 100),
    from: ymd(p.from),
    to: ymd(p.to),
    seller: (p.seller ?? "").slice(0, 50),
  };
}

function conditions(info: OrderListInfo): Prisma.OrderWhereInput[] {
  const { q, from, to, seller } = info;
  const and: Prisma.OrderWhereInput[] = [];
  if (seller) and.push({ sellerId: seller });
  if (from) and.push({ createdAt: { gte: new Date(`${from}T00:00:00+09:00`) } });
  if (to) and.push({ createdAt: { lt: new Date(Date.parse(`${to}T00:00:00+09:00`) + DAY) } });
  if (q) {
    const digits = q.replace(/\D/g, "");
    const phones = digits.length >= 3 && digits === q.replace(/[\s-]/g, "") ? [...new Set([q, digits, fmtPhone(digits)])].filter(Boolean) : [];
    and.push({
      OR: [
        { orderNumber: { contains: q } },
        { shippingName: { contains: q } },
        { shippingAddress: { contains: q } },
        { user: { name: { contains: q } } },
        { seller: { shopName: { contains: q } } },
        { items: { some: { productName: { contains: q } } } },
        ...phones.map((v) => ({ shippingPhone: { contains: v } })),
      ],
    });
  }
  return and;
}

// 처리할 일이 남은 주문 — 최근 목록에서 밀려나면 발송·취소 승인을 놓친다.
const OPEN: Prisma.OrderWhereInput = {
  paymentStatus: "COMPLETED",
  status: { notIn: ["CANCELLED", "REFUNDED"] },
  OR: [
    { cancelStatus: { in: ["REQUESTED", "DEPOSIT_CONFIRMED", "APPROVED"] } },
    { partialCancelRequests: { some: { status: { in: ["REQUESTED", "PROCESSING"] } } } },
    { status: { in: ["PAID", "CONFIRMED"] }, OR: [{ deliveryStatus: null }, { deliveryStatus: { in: ["PAYMENT_COMPLETED", "PREPARING"] } }] },
  ],
};

export async function loadOrderList<I extends Prisma.OrderInclude>(base: Prisma.OrderWhereInput, sp: SearchParams, include: I) {
  const info = readOrderListInfo(sp);
  const and = conditions(info);
  const where: Prisma.OrderWhereInput = { AND: [base, ...and] };
  const orderBy: Prisma.OrderOrderByWithRelationInput[] = [{ createdAt: "desc" }, { id: "desc" }];
  type Row = Prisma.OrderGetPayload<{ include: I }>;
  const rows = (await prisma.order.findMany({ where, include, orderBy, take: info.limit + 1 })) as Row[];
  info.more = rows.length > info.limit;
  const orders = rows.slice(0, info.limit);
  if (info.more) {
    const open = (await prisma.order.findMany({
      where: { AND: [where, OPEN, { createdAt: { lte: orders[orders.length - 1].createdAt } }] },
      include, orderBy, take: OPEN_MAX,
    })) as Row[];
    const loaded = new Set(orders.map((o) => o.id));
    for (const o of open) if (!loaded.has(o.id)) orders.push(o);
  }
  // 일부만 불러왔거나 조건을 걸었으면 매출 카드는 전체 주문으로 따로 계산해야 한다
  return { orders, info, partial: info.more || and.length > 0 };
}

const PAID_STATUS = ["PAID", "CONFIRMED", "SHIPPING", "DELIVERED"] as const;

function periods(now = new Date()) {
  const ago = (days: number) => new Date(now.getTime() - days * DAY);
  return { today: startOfTodaySeoul(now), week1: ago(7), month1: ago(30), month3: ago(90) };
}

/** 결제 금액 그대로 더하는 화면(본사·총판) — DB 에서 바로 합산 */
export async function orderSalesTotals(base: Prisma.OrderWhereInput): Promise<OrderSalesSummary> {
  const at = periods();
  const sum = async (since?: Date) => {
    const r = await prisma.order.aggregate({
      where: { AND: [base, { status: { in: [...PAID_STATUS] } }, ...(since ? [{ createdAt: { gte: since } }] : [])] },
      _sum: { finalAmount: true, partialCancelAmount: true },
    });
    return Number(r._sum.finalAmount ?? 0) - Number(r._sum.partialCancelAmount ?? 0);
  };
  const [count, totalAll, today, week1, month1, month3] = await Promise.all([
    prisma.order.count({ where: base }), sum(), sum(at.today), sum(at.week1), sum(at.month1), sum(at.month3),
  ]);
  return { count, totalAll, today, week1, month1, month3 };
}

/** 주문마다 자기 몫을 따로 계산하는 화면(파트너·브랜드) — 계산이 끝난 줄을 더한다 */
export function summarizeSales(rows: { status: string; createdAt: Date; amount: number }[]): OrderSalesSummary {
  const at = periods();
  const paid = rows.filter((r) => (PAID_STATUS as readonly string[]).includes(r.status));
  const sum = (since?: Date) => paid.reduce((s, r) => (!since || r.createdAt >= since ? s + Math.max(0, r.amount) : s), 0);
  return { count: rows.length, totalAll: sum(), today: sum(at.today), week1: sum(at.week1), month1: sum(at.month1), month3: sum(at.month3) };
}
