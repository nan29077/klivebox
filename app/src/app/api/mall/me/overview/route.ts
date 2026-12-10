// 크루(구매 회원) 마이페이지 요약 (2026-11-24)
//  - 내 캡틴(구독) · 라이브 알림 받는 셀러 · 주문 상태별 개수 · 지금까지 아낀 금액 · 내 정보(가린 값) · 알림 설정
import { NextResponse } from "next/server";
import { prisma } from "@/lib/prisma";
import { getSessionUser, mallDemo, mallErrorResponse } from "@/lib/mall/server";
import { getMySubscription } from "@/lib/subscription";

export const dynamic = "force-dynamic";

const PAID = ["PAID", "PREPARING", "SHIPPING", "DELIVERED", "CONFIRMED"];
const maskEmail = (e: string | null | undefined) => {
  // 간편로그인으로 만든 내부용 주소(.local 등)는 보여 주지 않는다
  if (!e || /\.(local|internal|invalid)$/i.test(e)) return null;
  const [id, host] = e.split("@");
  if (!host) return null;
  return (id.length <= 2 ? id[0] + "*" : id.slice(0, 2) + "*".repeat(Math.min(4, id.length - 2))) + "@" + host;
};
const maskPhone = (p: string | null | undefined) => {
  const d = (p ?? "").replace(/\D/g, "");
  return d.length >= 10 ? `${d.slice(0, 3)}-****-${d.slice(-4)}` : null;
};

export async function GET() {
  try {
    const user = await getSessionUser();
    if (!user) return NextResponse.json({ error: "로그인이 필요합니다." }, { status: 401 });
    if (await mallDemo()) return NextResponse.json(demo());
    const [u, member, buyer, sub, groups, saved] = await Promise.all([
      prisma.user.findUnique({ where: { id: user.id }, select: { name: true, email: true, phone: true, createdAt: true } }),
      prisma.mallMember.findUnique({ where: { userId: user.id }, select: { joinedAt: true, phone: true, entryType: true } }),
      prisma.buyerProfile.findUnique({ where: { userId: user.id }, select: { id: true, liveAlimtalkOptIn: true, notifyOrder: true } }),
      getMySubscription(prisma, user.id).catch(() => null),
      prisma.mallOrder.groupBy({ by: ["status"], where: { userId: user.id }, _count: { _all: true } }),
      prisma.mallOrder.aggregate({ where: { userId: user.id, status: { in: PAID as any } }, _sum: { discountAmount: true, pointUsed: true, finalAmount: true }, _count: { _all: true } }),
    ]);
    const follows = buyer
      ? await prisma.sellerFollower.findMany({ where: { buyerId: buyer.id }, orderBy: { createdAt: "desc" }, take: 100, select: { sellerId: true, createdAt: true } })
      : [];
    const sellerIds = Array.from(new Set([...follows.map((f) => f.sellerId), ...(sub ? [sub.sellerId] : [])]));
    const sellers = sellerIds.length
      ? await prisma.sellerProfile.findMany({ where: { id: { in: sellerIds } }, select: { id: true, shopName: true, slug: true, shopLogo: true } })
      : [];
    const sm = new Map(sellers.map((s) => [s.id, s]));
    const count = (ks: string[]) => groups.filter((g) => ks.includes(g.status)).reduce((a, g) => a + g._count._all, 0);
    const cap = sub ? sm.get(sub.sellerId) : null;
    return NextResponse.json({
      captain: sub && cap ? { sellerId: cap.id, shopName: cap.shopName, slug: cap.slug, logo: cap.shopLogo, since: sub.changedAt, canChangeAt: sub.canChangeAt } : null,
      alerts: follows.map((f) => sm.get(f.sellerId)).filter(Boolean).map((s) => ({ sellerId: s!.id, shopName: s!.shopName, slug: s!.slug, logo: s!.shopLogo })),
      orderCounts: {
        pending: count(["PENDING"]),
        paid: count(["PAID", "PREPARING"]),
        shipping: count(["SHIPPING"]),
        delivered: count(["DELIVERED"]),
        confirmed: count(["CONFIRMED"]),
        cancelled: count(["CANCELLED", "RETURNED"]),
      },
      savings: { discount: Number(saved._sum.discountAmount ?? 0), point: Number(saved._sum.pointUsed ?? 0), paid: Number(saved._sum.finalAmount ?? 0), orders: saved._count._all },
      profile: {
        name: u?.name ?? "",
        email: maskEmail(u?.email),
        phone: maskPhone(member?.phone ?? u?.phone),
        joinedAt: member?.joinedAt ?? u?.createdAt ?? null,
      },
      settings: buyer ? { liveAlimtalkOptIn: buyer.liveAlimtalkOptIn, notifyOrder: buyer.notifyOrder } : null,
    });
  } catch (e) {
    return mallErrorResponse(e);
  }
}

function demo() {
  const ago = (d: number) => new Date(Date.now() - d * 86400000).toISOString();
  return {
    demo: true,
    captain: { sellerId: "demo-seller", shopName: "예시 셀러샵", slug: "demo", logo: null, since: ago(12), canChangeAt: ago(-18) },
    alerts: [
      { sellerId: "demo-seller", shopName: "예시 셀러샵", slug: "demo", logo: null },
      { sellerId: "demo-seller2", shopName: "뷰티 라이브 하나", slug: "demo2", logo: null },
    ],
    orderCounts: { pending: 0, paid: 1, shipping: 1, delivered: 0, confirmed: 1, cancelled: 0 },
    savings: { discount: 12_400, point: 1_200, paid: 98_600, orders: 3 },
    profile: { name: "김크루", email: "kr****@example.com", phone: "010-****-1234", joinedAt: ago(30) },
    settings: { liveAlimtalkOptIn: true, notifyOrder: true },
  };
}
