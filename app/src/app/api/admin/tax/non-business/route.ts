import { NextRequest, NextResponse } from "next/server";
import { auth } from "@/lib/auth";
import { prisma } from "@/lib/prisma";
import {
  NON_BUSINESS_ANNUAL_THRESHOLD,
  NON_BUSINESS_MONTHLY_THRESHOLD,
  getSellerPeriodAggregates,
} from "@/lib/taxAdmin";

async function requireSuperAdmin() {
  const session = await auth();
  if (!session) return { error: NextResponse.json({ error: "로그인 필요" }, { status: 401 }) };
  if (session.user?.role !== "SUPER_ADMIN") {
    return { error: NextResponse.json({ error: "최고관리자만 접근 가능" }, { status: 403 }) };
  }
  return { session };
}

// GET — 비사업자 셀러 모니터링 (탭6)
export async function GET() {
  const auth_ = await requireSuperAdmin();
  if (auth_.error) return auth_.error;

  const sellers = await prisma.sellerProfile
    .findMany({
      where: { taxType: "INDIVIDUAL" as any },
      select: { id: true, shopName: true, createdAt: true, user: { select: { email: true, phone: true } } } as any,
    })
    .catch(() =>
      prisma.sellerProfile.findMany({
        where: { isBusinessOperator: false },
        select: { id: true, shopName: true, createdAt: true, user: { select: { email: true, phone: true } } },
      })
    );

  if (sellers.length === 0) return NextResponse.json({ rows: [] });

  const now = new Date();
  const yearStart = new Date(now.getFullYear(), 0, 1);
  const yearEnd = new Date(now.getFullYear() + 1, 0, 1);
  const threeMonthsAgo = new Date(now.getFullYear(), now.getMonth() - 2, 1);
  const thisMonthStart = new Date(now.getFullYear(), now.getMonth(), 1);
  const thisMonthEnd = new Date(now.getFullYear(), now.getMonth() + 1, 1);

  const sellerIds = sellers.map((s) => s.id);
  const [annualAgg, recent3moAgg, thisMonthAgg, notices] = await Promise.all([
    getSellerPeriodAggregates(prisma, { start: yearStart, end: yearEnd }),
    getSellerPeriodAggregates(prisma, { start: threeMonthsAgo, end: yearEnd }),
    getSellerPeriodAggregates(prisma, { start: thisMonthStart, end: thisMonthEnd }),
    (prisma as any).taxNoticeLog
      .findMany({ where: { sellerId: { in: sellerIds } }, orderBy: { sentAt: "desc" } })
      .catch(() => [] as any[]),
  ]);

  const lastNoticeMap = new Map<string, any>();
  for (const n of notices) {
    if (!lastNoticeMap.has(n.sellerId)) lastNoticeMap.set(n.sellerId, n);
  }

  const rows = (sellers as any[]).map((s) => {
    const annual = annualAgg.get(s.id)?.confirmedAmount ?? 0;
    const recent3mo = recent3moAgg.get(s.id)?.confirmedAmount ?? 0;
    const thisMonth = thisMonthAgg.get(s.id)?.confirmedAmount ?? 0;
    const monthlyAvg = Math.round(recent3mo / 3);
    let alertLevel: "danger" | "warning" | "none" = "none";
    if (annual > NON_BUSINESS_ANNUAL_THRESHOLD) alertLevel = "danger";
    else if (thisMonth > NON_BUSINESS_MONTHLY_THRESHOLD) alertLevel = "warning";

    return {
      sellerId: s.id,
      shopName: s.shopName,
      email: s.user?.email || "",
      annualConfirmedAmount: annual,
      recent3moAmount: recent3mo,
      monthlyAvgAmount: monthlyAvg,
      thisMonthAmount: thisMonth,
      startedAt: s.createdAt,
      alertLevel,
      lastNoticeAt: lastNoticeMap.get(s.id)?.sentAt || null,
    };
  });

  rows.sort((a, b) => b.annualConfirmedAmount - a.annualConfirmedAmount);

  return NextResponse.json({ rows });
}

// POST — 사업자등록 안내 발송 (mock, 이력만 기록)
export async function POST(req: NextRequest) {
  const auth_ = await requireSuperAdmin();
  if (auth_.error) return auth_.error;

  const { sellerId, memo } = await req.json();
  if (!sellerId) return NextResponse.json({ error: "sellerId 필수" }, { status: 400 });

  try {
    const log = await (prisma as any).taxNoticeLog.create({
      data: { sellerId, noticeType: "BUSINESS_REG_REQUIRED", memo: memo || null },
    });
    return NextResponse.json({ log, message: "사업자등록 안내 발송 이력이 기록되었습니다. (실제 발송은 별도 채널 연동 필요)" });
  } catch (e) {
    return NextResponse.json(
      { error: "저장 실패 — 스키마 마이그레이션이 아직 적용되지 않았을 수 있습니다." },
      { status: 500 }
    );
  }
}
