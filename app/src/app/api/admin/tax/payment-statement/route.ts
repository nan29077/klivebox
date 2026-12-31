import { NextRequest, NextResponse } from "next/server";
import { auth } from "@/lib/auth";
import { prisma } from "@/lib/prisma";
import { yearRange } from "@/lib/taxAdmin";

async function requireSuperAdmin() {
  const session = await auth();
  if (!session) return { error: NextResponse.json({ error: "로그인 필요" }, { status: 401 }) };
  if (session.user?.role !== "SUPER_ADMIN") {
    return { error: NextResponse.json({ error: "최고관리자만 접근 가능" }, { status: 403 }) };
  }
  return { session };
}

// GET ?year=2026 — 연간 지급명세서 집계 (탭5)
export async function GET(req: NextRequest) {
  const auth_ = await requireSuperAdmin();
  if (auth_.error) return auth_.error;

  const year = Number(req.nextUrl.searchParams.get("year")) || new Date().getFullYear();
  if (!Number.isInteger(year) || year < 2000 || year > 2100) return NextResponse.json({ error: "연도를 확인해 주세요." }, { status: 400 });
  const { start, end } = yearRange(year);

  const payouts = await prisma.payoutRequest.findMany({
    where: { status: "PAID", processedAt: { gte: start, lt: end } },
    select: {
      sellerId: true,
      amount: true,
      withholdingTaxAmount: true,
      isBusiness: true,
      bizNumber: true,
      companyName: true,
      seller: { select: { shopName: true, businessRegistrationNo: true } },
    },
  });

  const map = new Map<
    string,
    { sellerId: string; shopName: string; bizNumber: string; isBusiness: boolean; totalPaid: number; withholdingTax: number }
  >();
  for (const p of payouts) {
    const key = p.sellerId;
    let row = map.get(key);
    if (!row) {
      row = {
        sellerId: p.sellerId,
        shopName: p.companyName || p.seller?.shopName || "",
        bizNumber: p.bizNumber || p.seller?.businessRegistrationNo || "",
        isBusiness: p.isBusiness,
        totalPaid: 0,
        withholdingTax: 0,
      };
      map.set(key, row);
    }
    row.totalPaid += Number(p.amount || 0);
    row.withholdingTax += Number(p.withholdingTaxAmount || 0);
  }

  const rows = [...map.values()]
    .map((r) => ({ ...r, netPaid: r.totalPaid - r.withholdingTax }))
    .sort((a, b) => b.totalPaid - a.totalPaid);

  const missingBizInfo = rows.filter((r) => !r.bizNumber).length;

  return NextResponse.json({
    year,
    rows,
    summary: {
      sellerCount: rows.length,
      totalPaid: rows.reduce((s, r) => s + r.totalPaid, 0),
      totalWithholding: rows.reduce((s, r) => s + r.withholdingTax, 0),
      missingBizInfo,
    },
  });
}
