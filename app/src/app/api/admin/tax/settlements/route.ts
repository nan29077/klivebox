import { NextRequest, NextResponse } from "next/server";
import { auth } from "@/lib/auth";
import { prisma } from "@/lib/prisma";
import { getSellerPeriodAggregates } from "@/lib/taxAdmin";

async function requireSuperAdmin() {
  const session = await auth();
  if (!session) return { error: NextResponse.json({ error: "로그인 필요" }, { status: 401 }) };
  if (session.user?.role !== "SUPER_ADMIN") {
    return { error: NextResponse.json({ error: "최고관리자만 접근 가능" }, { status: 403 }) };
  }
  return { session };
}

// GET ?start=&end=&sellerId=(옵션) — 셀러별 정산 명세서 (탭3)
export async function GET(req: NextRequest) {
  const auth_ = await requireSuperAdmin();
  if (auth_.error) return auth_.error;

  const sp = req.nextUrl.searchParams;
  const start = sp.get("start");
  const end = sp.get("end");
  const sellerId = sp.get("sellerId") || undefined;
  if (!start || !end) return NextResponse.json({ error: "start, end 필수" }, { status: 400 });

  const startDate = new Date(start);
  const endDate = new Date(end);
  if ([startDate, endDate].some((d) => Number.isNaN(d.getTime()) || d.getFullYear() < 2000 || d.getFullYear() > 2100))
    return NextResponse.json({ error: "기간을 확인해 주세요." }, { status: 400 });

  const aggMap = await getSellerPeriodAggregates(prisma, { start: startDate, end: endDate, sellerId });

  const sellerIds = [...aggMap.keys()];
  const sellers = sellerIds.length
    ? await prisma.sellerProfile.findMany({
        where: { id: { in: sellerIds } },
        select: { id: true, shopName: true, businessRegistrationNo: true },
      })
    : [];
  const sellerNameMap = new Map(sellers.map((s) => [s.id, s]));

  const rows = [...aggMap.values()]
    .map((agg) => ({
      ...agg,
      shopName: sellerNameMap.get(agg.sellerId)?.shopName || "",
      businessRegistrationNo: sellerNameMap.get(agg.sellerId)?.businessRegistrationNo || "",
    }))
    .sort((a, b) => b.confirmedAmount - a.confirmedAmount);

  let detail: any = null;
  if (sellerId) {
    const [orders, socialOrders] = await Promise.all([
      prisma.order.findMany({
        where: { sellerId, paymentStatus: "COMPLETED", paidAt: { gte: startDate, lt: endDate } },
        select: { id: true, orderNumber: true, paidAt: true, finalAmount: true, cancelAmount: true, partialCancelAmount: true },
        orderBy: { paidAt: "desc" },
        take: 200,
      }),
      prisma.socialOrder.findMany({
        where: { sellerId, paymentStatus: "PAID", paidAt: { gte: startDate, lt: endDate } },
        select: { id: true, title: true, paidAt: true, amount: true, cancelAmount: true, partialCancelledAmount: true },
        orderBy: { paidAt: "desc" },
        take: 200,
      }),
    ]);
    detail = {
      orders: orders.map((o) => ({
        id: o.id,
        label: o.orderNumber,
        date: o.paidAt,
        amount: Number(o.finalAmount),
        cancelled: Number(o.cancelAmount || 0) + Number(o.partialCancelAmount || 0),
      })),
      socialOrders: socialOrders.map((o) => ({
        id: o.id,
        label: o.title || "주문서",
        date: o.paidAt,
        amount: Number(o.amount || 0),
        // 전액취소액 + 부분취소 누적액 (일반 주문의 cancelAmount + partialCancelAmount 와 같은 구성)
        cancelled: Number(o.cancelAmount || 0) + Number(o.partialCancelledAmount || 0),
      })),
    };
  }

  return NextResponse.json({ rows, detail });
}
