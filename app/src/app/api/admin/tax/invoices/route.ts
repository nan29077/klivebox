import { NextRequest, NextResponse } from "next/server";
import { auth } from "@/lib/auth";
import { prisma } from "@/lib/prisma";
import { INVOICE_ELIGIBLE_TAX_TYPES, getSellerPeriodAggregates, yearMonthRange } from "@/lib/taxAdmin";

async function requireSuperAdmin() {
  const session = await auth();
  if (!session) return { error: NextResponse.json({ error: "로그인 필요" }, { status: 401 }) };
  if (session.user?.role !== "SUPER_ADMIN") {
    return { error: NextResponse.json({ error: "최고관리자만 접근 가능" }, { status: 403 }) };
  }
  return { session };
}

// GET ?yearMonth=2026-06 — 해당 월 수수료 세금계산서 발행 대상 자동 계산 + 기존 발행 상태 병합
export async function GET(req: NextRequest) {
  const auth_ = await requireSuperAdmin();
  if (auth_.error) return auth_.error;

  const yearMonth = req.nextUrl.searchParams.get("yearMonth") || "";
  if (!/^\d{4}-\d{2}$/.test(yearMonth)) {
    return NextResponse.json({ error: "yearMonth 형식이 올바르지 않습니다 (예: 2026-06)" }, { status: 400 });
  }

  const sellers = await prisma.sellerProfile
    .findMany({
      select: { id: true, shopName: true, businessRegistrationNo: true, taxType: true } as any,
    })
    .catch(() =>
      prisma.sellerProfile.findMany({ select: { id: true, shopName: true, businessRegistrationNo: true } })
    );

  const eligibleSellers = (sellers as any[]).filter((s) =>
    INVOICE_ELIGIBLE_TAX_TYPES.includes(s.taxType || "INDIVIDUAL")
  );

  const { start, end } = yearMonthRange(yearMonth);
  const aggMap = await getSellerPeriodAggregates(prisma, { start, end });

  const existing = await (prisma as any).sellerTaxInvoice
    .findMany({ where: { yearMonth } })
    .catch(() => [] as any[]);
  const existingMap = new Map(existing.map((r: any) => [r.sellerId, r]));

  const rows = eligibleSellers
    .map((s) => {
      const agg = aggMap.get(s.id);
      const ex: any = existingMap.get(s.id);
      const supplyAmount = ex ? Number(ex.supplyAmount) : agg?.supplyAmount ?? 0;
      const vatAmount = ex ? Number(ex.vatAmount) : agg?.vatAmount ?? 0;
      const totalAmount = ex ? Number(ex.totalAmount) : agg?.feeTotal ?? 0;
      return {
        sellerId: s.id,
        shopName: s.shopName,
        taxType: s.taxType || "INDIVIDUAL",
        businessRegistrationNo: s.businessRegistrationNo || "",
        commissionRate: agg?.commissionRate ?? 5,
        yearMonth,
        supplyAmount,
        vatAmount,
        totalAmount,
        status: ex?.status || "PENDING",
        issuedAt: ex?.issuedAt || null,
        invoiceId: ex?.id || null,
      };
    })
    .filter((r) => r.supplyAmount > 0 || r.status !== "PENDING");

  return NextResponse.json({ rows, yearMonth });
}

// POST — 개별/일괄 발행완료 처리 (내부 기록. 실제 발행은 홈택스에서)
export async function POST(req: NextRequest) {
  const auth_ = await requireSuperAdmin();
  if (auth_.error) return auth_.error;

  const body = await req.json();
  const items: { sellerId: string; yearMonth: string; supplyAmount: number; vatAmount: number; totalAmount: number }[] =
    body.items || [];
  if (!Array.isArray(items) || items.length === 0) {
    return NextResponse.json({ error: "items 필수" }, { status: 400 });
  }

  try {
    const results = await Promise.all(
      items.map((it) =>
        (prisma as any).sellerTaxInvoice.upsert({
          where: { sellerId_yearMonth: { sellerId: it.sellerId, yearMonth: it.yearMonth } },
          create: {
            sellerId: it.sellerId,
            yearMonth: it.yearMonth,
            supplyAmount: it.supplyAmount,
            vatAmount: it.vatAmount,
            totalAmount: it.totalAmount,
            status: "ISSUED",
            issuedAt: new Date(),
          },
          update: { status: "ISSUED", issuedAt: new Date() },
        })
      )
    );
    return NextResponse.json({ count: results.length, message: `${results.length}건 발행완료 처리되었습니다.` });
  } catch (e) {
    return NextResponse.json(
      { error: "저장 실패 — 스키마 마이그레이션이 아직 적용되지 않았을 수 있습니다." },
      { status: 500 }
    );
  }
}
