import { NextRequest, NextResponse } from "next/server";
import { auth } from "@/lib/auth";
import { prisma } from "@/lib/prisma";
import { VAT_PERIODS, getSellerPeriodAggregates, vatPeriodRange } from "@/lib/taxAdmin";

async function requireSuperAdmin() {
  const session = await auth();
  if (!session) return { error: NextResponse.json({ error: "로그인 필요" }, { status: 401 }) };
  if (session.user?.role !== "SUPER_ADMIN") {
    return { error: NextResponse.json({ error: "최고관리자만 접근 가능" }, { status: 403 }) };
  }
  return { session };
}

// GET ?year=2026&period=1_PRELIM — 부가세 신고 보조자료 (탭4)
export async function GET(req: NextRequest) {
  const auth_ = await requireSuperAdmin();
  if (auth_.error) return auth_.error;

  const sp = req.nextUrl.searchParams;
  const year = Number(sp.get("year")) || new Date().getFullYear();
  if (!Number.isInteger(year) || year < 2000 || year > 2100) return NextResponse.json({ error: "연도를 확인해 주세요." }, { status: 400 });
  const periodKey = sp.get("period") || VAT_PERIODS[0].key;
  const period = VAT_PERIODS.find((p) => p.key === periodKey) || VAT_PERIODS[0];
  const { start, end } = vatPeriodRange(year, period.key);

  const aggMap = await getSellerPeriodAggregates(prisma, { start, end });
  const sellerIds = [...aggMap.keys()];
  const sellers = sellerIds.length
    ? await prisma.sellerProfile
        .findMany({ where: { id: { in: sellerIds } }, select: { id: true, shopName: true, taxType: true } as any })
        .catch(() =>
          prisma.sellerProfile.findMany({ where: { id: { in: sellerIds } }, select: { id: true, shopName: true } })
        )
    : [];
  const sellerMap = new Map((sellers as any[]).map((s) => [s.id, s]));

  const detail = [...aggMap.values()]
    .map((agg) => {
      const s: any = sellerMap.get(agg.sellerId);
      return {
        sellerId: agg.sellerId,
        shopName: s?.shopName || "",
        taxType: s?.taxType || "INDIVIDUAL",
        commissionRate: agg.commissionRate,
        supplyAmount: agg.supplyAmount,
        vatAmount: agg.vatAmount,
        totalAmount: agg.feeTotal,
      };
    })
    .filter((d) => d.supplyAmount > 0)
    .sort((a, b) => b.supplyAmount - a.supplyAmount);

  const byType: Record<string, { supplyAmount: number; vatAmount: number }> = {};
  for (const d of detail) {
    byType[d.taxType] = byType[d.taxType] || { supplyAmount: 0, vatAmount: 0 };
    byType[d.taxType].supplyAmount += d.supplyAmount;
    byType[d.taxType].vatAmount += d.vatAmount;
  }

  const summary = {
    year,
    periodKey: period.key,
    periodLabel: period.label,
    taxableSupply: detail.reduce((s, d) => s + d.supplyAmount, 0),
    vatPayable: detail.reduce((s, d) => s + d.vatAmount, 0),
    sellerCount: detail.length,
    byType,
  };

  // 세금계산서 발행 현황(해당 과세기간에 걸친 월들)
  const months: string[] = [];
  let cursor = new Date(start);
  while (cursor < end) {
    months.push(`${cursor.getFullYear()}-${String(cursor.getMonth() + 1).padStart(2, "0")}`);
    cursor = new Date(cursor.getFullYear(), cursor.getMonth() + 1, 1);
  }
  const invoices = await (prisma as any).sellerTaxInvoice
    .findMany({ where: { yearMonth: { in: months } } })
    .catch(() => [] as any[]);
  const issuedCount = invoices.filter((i: any) => i.status === "ISSUED").length;

  return NextResponse.json({ summary, detail, invoiceStatus: { total: invoices.length, issued: issuedCount } });
}
