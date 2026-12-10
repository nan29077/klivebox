// 캡틴(인플루언서·셀러) 관리자 대시보드 데이터 (2026-11-24)
//  - 요약 · 크루 목록 · 크루 판매 목록 · 상품별 판매 순위 · 월별 적립/정산
//  - 크루 이름은 일부만, 전화번호·주소는 보여 주지 않는다. 회원별 구독 여부도 보여 주지 않는다.
// GET ?from=YYYY-MM-DD&to=YYYY-MM-DD&view=summary|crews|sales|products|settle&page=1&csv=1
import { NextRequest, NextResponse } from "next/server";
import { prisma } from "@/lib/prisma";
import { mallDemo, mallErrorResponse, requireSeller } from "@/lib/mall/server";
import { countSubscribers } from "@/lib/subscription";

export const dynamic = "force-dynamic";

const PAID = ["PAID", "PREPARING", "SHIPPING", "DELIVERED", "CONFIRMED"] as const;
const n = (v: unknown) => Number(v ?? 0) || 0;
const KST = 9 * 3600 * 1000;
const ym = (d: Date) => new Date(d.getTime() + KST).toISOString().slice(0, 7);
const maskName = (s: string | null | undefined) => {
  const v = (s ?? "").trim();
  if (!v) return "회원";
  return v.length <= 1 ? v + "*" : v[0] + "*".repeat(Math.max(1, v.length - 2)) + (v.length > 2 ? v[v.length - 1] : "");
};
/** YYYY-MM-DD(한국 날짜) → 그날 0시(UTC) */
const kstDay = (s: string | null, endOfDay = false) => {
  if (!s || !/^\d{4}-\d{2}-\d{2}$/.test(s)) return null;
  const d = new Date(`${s}T00:00:00+09:00`);
  return endOfDay ? new Date(d.getTime() + 86400000) : d;
};

export async function GET(req: NextRequest) {
  try {
    const { seller } = await requireSeller();
    const sp = req.nextUrl.searchParams;
    const view = sp.get("view") ?? "summary";
    const from = kstDay(sp.get("from"));
    const to = kstDay(sp.get("to"), true);
    const page = Math.max(1, Number(sp.get("page")) || 1);
    const csv = sp.get("csv") === "1";
    if (await mallDemo()) return NextResponse.json(demoData(view));

    const range = from || to ? { ...(from ? { gte: from } : {}), ...(to ? { lt: to } : {}) } : undefined;
    // 크루 주문 = 이 캡틴 소속으로 들어온 주문(본인 구매 SELF 제외)
    const orderWhere: any = { captainSellerId: seller.id, entryType: { not: "SELF" } };

    if (view === "summary") {
      const now = new Date();
      const months: { month: string; orders: number; sales: number; commission: number }[] = [];
      for (let i = 5; i >= 0; i--) {
        const d = new Date(now.getTime() + KST);
        d.setUTCDate(1);
        d.setUTCMonth(d.getUTCMonth() - i);
        months.push({ month: d.toISOString().slice(0, 7), orders: 0, sales: 0, commission: 0 });
      }
      const sixAgo = new Date(`${months[0].month}-01T00:00:00+09:00`);
      const [crewTotal, crewNew, subs, paidAgg, cancelAgg, rewards, recentOrders] = await Promise.all([
        prisma.mallMember.count({ where: { captainSellerId: seller.id, entryType: "SELLER" } }),
        prisma.mallMember.count({ where: { captainSellerId: seller.id, entryType: "SELLER", ...(range ? { joinedAt: range } : {}) } }),
        countSubscribers(prisma, [seller.id]).then((m) => m.get(seller.id) ?? 0).catch(() => null),
        prisma.mallOrder.aggregate({ where: { ...orderWhere, status: { in: [...PAID] }, ...(range ? { paidAt: range } : {}) }, _sum: { itemAmount: true, finalAmount: true }, _count: { _all: true } }),
        prisma.mallOrder.aggregate({ where: { ...orderWhere, status: { in: ["CANCELLED", "RETURNED"] }, paidAt: { not: null }, ...(range ? { paidAt: range } : {}) }, _sum: { itemAmount: true }, _count: { _all: true } }),
        prisma.mallReward.findMany({ where: { sellerId: seller.id, type: "CAPTAIN_COMMISSION", ...(range ? { createdAt: range } : {}) }, select: { amount: true, status: true, settledAt: true, clawbackAt: true } }),
        prisma.mallOrder.findMany({ where: { ...orderWhere, status: { in: [...PAID] }, paidAt: { gte: sixAgo } }, select: { paidAt: true, itemAmount: true, rewards: { where: { type: "CAPTAIN_COMMISSION" }, select: { amount: true, status: true } } } }),
      ]);
      const reward = { pending: 0, confirmed: 0, settled: 0, cancelled: 0 };
      for (const r of rewards) {
        if (r.status === "CANCELLED") reward.cancelled += n(r.amount);
        else if (r.settledAt) reward.settled += n(r.amount);
        else if (r.status === "CONFIRMED") reward.confirmed += n(r.amount);
        else reward.pending += n(r.amount);
      }
      for (const o of recentOrders) {
        const m = months.find((x) => x.month === ym(o.paidAt ?? new Date()));
        if (!m) continue;
        m.orders += 1;
        m.sales += n(o.itemAmount);
        m.commission += o.rewards.filter((r) => r.status !== "CANCELLED").reduce((a, r) => a + n(r.amount), 0);
      }
      return NextResponse.json({
        crewTotal, crewNew, subscribers: subs,
        orders: paidAgg._count._all, sales: n(paidAgg._sum.itemAmount),
        cancelOrders: cancelAgg._count._all, cancelSales: n(cancelAgg._sum.itemAmount),
        reward, months,
      });
    }

    if (view === "crews") {
      const take = 30;
      const where = { captainSellerId: seller.id, entryType: "SELLER" as const };
      const [total, rows] = await Promise.all([
        prisma.mallMember.count({ where }),
        prisma.mallMember.findMany({ where, orderBy: { joinedAt: "desc" }, skip: csv ? 0 : (page - 1) * take, take: csv ? 5000 : take, select: { userId: true, joinedAt: true, sellerCodeId: true, benefitRevokedAt: true } }),
      ]);
      const ids = rows.map((r) => r.userId);
      const [users, codes, stats] = await Promise.all([
        prisma.user.findMany({ where: { id: { in: ids } }, select: { id: true, name: true } }),
        prisma.mallSellerCode.findMany({ where: { id: { in: rows.map((r) => r.sellerCodeId).filter(Boolean) as string[] } }, select: { id: true, code: true, name: true } }),
        prisma.mallOrder.groupBy({ by: ["userId"], where: { ...orderWhere, userId: { in: ids }, status: { in: [...PAID] }, ...(range ? { paidAt: range } : {}) }, _sum: { itemAmount: true }, _count: { _all: true }, _max: { paidAt: true } }),
      ]);
      const um = new Map(users.map((u) => [u.id, u.name]));
      const cm = new Map(codes.map((c) => [c.id, c]));
      const sm = new Map(stats.map((s) => [s.userId, s]));
      return NextResponse.json({
        total, page, take,
        crews: rows.map((m) => {
          const s = sm.get(m.userId);
          const c = m.sellerCodeId ? cm.get(m.sellerCodeId) : null;
          return {
            id: m.userId.slice(-6),
            name: maskName(um.get(m.userId)),
            via: c ? `${c.name}(${c.code})` : "1인 초대",
            joinedAt: m.joinedAt,
            orders: s?._count._all ?? 0,
            sales: n(s?._sum.itemAmount),
            lastOrderAt: s?._max.paidAt ?? null,
            revoked: !!m.benefitRevokedAt,
          };
        }),
      });
    }

    if (view === "sales") {
      const take = 30;
      const where = { ...orderWhere, paidAt: range ?? { not: null } };
      const [total, rows] = await Promise.all([
        prisma.mallOrder.count({ where }),
        prisma.mallOrder.findMany({
          where, orderBy: { paidAt: "desc" }, skip: csv ? 0 : (page - 1) * take, take: csv ? 5000 : take,
          select: { orderNumber: true, userId: true, status: true, paidAt: true, itemAmount: true, items: { select: { productName: true, quantity: true } }, rewards: { where: { type: "CAPTAIN_COMMISSION" }, select: { amount: true, status: true, settledAt: true } } },
        }),
      ]);
      const users = await prisma.user.findMany({ where: { id: { in: Array.from(new Set(rows.map((r) => r.userId))) } }, select: { id: true, name: true } });
      const um = new Map(users.map((u) => [u.id, u.name]));
      return NextResponse.json({
        total, page, take,
        sales: rows.map((o) => {
          const r = o.rewards[0];
          const first = o.items[0];
          return {
            orderNumber: o.orderNumber,
            crew: maskName(um.get(o.userId)),
            paidAt: o.paidAt,
            status: o.status,
            products: first ? `${first.productName}${o.items.length > 1 ? ` 외 ${o.items.length - 1}건` : ""}` : "-",
            quantity: o.items.reduce((a, i) => a + i.quantity, 0),
            amount: n(o.itemAmount),
            commission: r ? n(r.amount) : 0,
            commissionStatus: !r ? "NONE" : r.status === "CANCELLED" ? "CANCELLED" : r.settledAt ? "SETTLED" : r.status,
          };
        }),
      });
    }

    if (view === "products") {
      const items = await prisma.mallOrderItem.groupBy({
        by: ["productId", "productName"],
        where: { order: { ...orderWhere, status: { in: [...PAID] }, ...(range ? { paidAt: range } : {}) } },
        _sum: { quantity: true, lineAmount: true },
        _count: { _all: true },
      });
      const list = items
        .map((i) => ({ productId: i.productId, name: i.productName, quantity: n(i._sum.quantity), amount: n(i._sum.lineAmount), orders: i._count._all }))
        .sort((a, b) => b.amount - a.amount)
        .slice(0, 50);
      return NextResponse.json({ products: list });
    }

    if (view === "settle") {
      const rows = await prisma.mallReward.findMany({
        where: { sellerId: seller.id, type: "CAPTAIN_COMMISSION" },
        select: { amount: true, status: true, createdAt: true, settledAt: true, clawbackAt: true },
        orderBy: { createdAt: "desc" },
        take: 20000,
      });
      const map = new Map<string, { month: string; count: number; pending: number; confirmed: number; settled: number; cancelled: number; clawback: number }>();
      for (const r of rows) {
        const k = ym(r.createdAt);
        const m = map.get(k) ?? { month: k, count: 0, pending: 0, confirmed: 0, settled: 0, cancelled: 0, clawback: 0 };
        m.count += 1;
        const a = n(r.amount);
        if (r.status === "CANCELLED") {
          m.cancelled += a;
          if (r.settledAt) m.clawback += a; // 정산 후 취소 → 다음 정산에서 차감
        } else if (r.settledAt) m.settled += a;
        else if (r.status === "CONFIRMED") m.confirmed += a;
        else m.pending += a;
        map.set(k, m);
      }
      return NextResponse.json({ months: Array.from(map.values()).sort((a, b) => b.month.localeCompare(a.month)) });
    }

    return NextResponse.json({ error: "요청이 올바르지 않아요." }, { status: 400 });
  } catch (e) {
    return mallErrorResponse(e);
  }
}

/** 로컬 미리보기(DB 없음)용 예시 데이터 — 화면 확인용 */
function demoData(view: string) {
  const now = new Date();
  const mon = (i: number) => {
    const d = new Date(now.getTime() + KST);
    d.setUTCDate(1);
    d.setUTCMonth(d.getUTCMonth() - i);
    return d.toISOString().slice(0, 7);
  };
  const ago = (days: number) => new Date(now.getTime() - days * 86400000).toISOString();
  if (view === "summary")
    return {
      demo: true, crewTotal: 128, crewNew: 14, subscribers: 131, orders: 57, sales: 2_184_000, cancelOrders: 2, cancelSales: 64_000,
      reward: { pending: 98_400, confirmed: 61_200, settled: 412_000, cancelled: 3_200 },
      months: [5, 4, 3, 2, 1, 0].map((i, k) => ({ month: mon(i), orders: 20 + k * 7, sales: 700_000 + k * 260_000, commission: 35_000 + k * 13_000 })),
    };
  if (view === "crews")
    return {
      demo: true, total: 3, page: 1, take: 30,
      crews: [
        { id: "a1b2c3", name: "김*희", via: "첫구매 쿠폰(WELCOME10)", joinedAt: ago(3), orders: 4, sales: 182_000, lastOrderAt: ago(1), revoked: false },
        { id: "d4e5f6", name: "이*", via: "1인 초대", joinedAt: ago(12), orders: 1, sales: 39_000, lastOrderAt: ago(9), revoked: false },
        { id: "g7h8i9", name: "박*수", via: "라이브 코드(LIVE77)", joinedAt: ago(40), orders: 0, sales: 0, lastOrderAt: null, revoked: true },
      ],
    };
  if (view === "sales")
    return {
      demo: true, total: 3, page: 1, take: 30,
      sales: [
        { orderNumber: "M2611240001", crew: "김*희", paidAt: ago(1), status: "SHIPPING", products: "수분 크림 50ml 외 1건", quantity: 2, amount: 58_000, commission: 2_900, commissionStatus: "PENDING" },
        { orderNumber: "M2611150007", crew: "이*", paidAt: ago(9), status: "CONFIRMED", products: "선크림 SPF50", quantity: 1, amount: 39_000, commission: 1_950, commissionStatus: "CONFIRMED" },
        { orderNumber: "M2610300003", crew: "김*희", paidAt: ago(25), status: "CANCELLED", products: "클렌징 폼", quantity: 1, amount: 18_000, commission: 900, commissionStatus: "CANCELLED" },
      ],
    };
  if (view === "products")
    return {
      demo: true,
      products: [
        { productId: "p1", name: "수분 크림 50ml", quantity: 31, amount: 899_000, orders: 27 },
        { productId: "p2", name: "선크림 SPF50", quantity: 22, amount: 858_000, orders: 20 },
        { productId: "p3", name: "클렌징 폼", quantity: 14, amount: 252_000, orders: 12 },
      ],
    };
  return {
    demo: true,
    months: [0, 1, 2].map((i) => ({ month: mon(i), count: 20 - i * 4, pending: i === 0 ? 98_400 : 0, confirmed: i === 0 ? 61_200 : i === 1 ? 40_000 : 0, settled: i === 0 ? 0 : 180_000 - i * 20_000, cancelled: i === 1 ? 3_200 : 0, clawback: 0 })),
  };
}
