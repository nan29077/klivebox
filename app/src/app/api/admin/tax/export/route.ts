import { NextRequest, NextResponse } from "next/server";
import * as XLSX from "xlsx";
import { auth } from "@/lib/auth";
import { prisma } from "@/lib/prisma";
import {
  VAT_PERIODS,
  getSellerPeriodAggregates,
  vatPeriodRange,
  yearMonthRange,
  yearRange,
} from "@/lib/taxAdmin";
import { createZip } from "@/lib/simpleZip";

async function requireSuperAdmin() {
  const session = await auth();
  if (!session) return { error: NextResponse.json({ error: "로그인 필요" }, { status: 401 }) };
  if (session.user?.role !== "SUPER_ADMIN") {
    return { error: NextResponse.json({ error: "최고관리자만 접근 가능" }, { status: 403 }) };
  }
  return { session };
}

function sheetFromAoa(name: string, aoa: any[][]) {
  return { name, ws: XLSX.utils.aoa_to_sheet(aoa) };
}

function buildWorkbookBuffer(sheets: { name: string; ws: XLSX.WorkSheet }[]) {
  const wb = XLSX.utils.book_new();
  for (const s of sheets) XLSX.utils.book_append_sheet(wb, s.ws, s.name);
  return XLSX.write(wb, { type: "buffer", bookType: "xlsx" }) as Buffer;
}

function fileResponse(buf: Buffer, filename: string, mime = "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet") {
  return new NextResponse(new Uint8Array(buf), {
    headers: {
      "Content-Type": mime,
      "Content-Disposition": `attachment; filename*=UTF-8''${encodeURIComponent(filename)}`,
    },
  });
}

async function buildInvoicesSheet(yearMonth: string) {
  const { start, end } = yearMonthRange(yearMonth);
  const aggMap = await getSellerPeriodAggregates(prisma, { start, end });
  const sellers = await prisma.sellerProfile
    .findMany({ select: { id: true, shopName: true, businessRegistrationNo: true, taxType: true } as any })
    .catch(() => prisma.sellerProfile.findMany({ select: { id: true, shopName: true, businessRegistrationNo: true } }));
  const invoices = await (prisma as any).sellerTaxInvoice.findMany({ where: { yearMonth } }).catch(() => [] as any[]);
  const invMap = new Map(invoices.map((i: any) => [i.sellerId, i]));

  const aoa = [["셀러명", "사업자번호", "과세유형", "수수료율", "기준연월", "공급가액", "VAT", "합계", "발행상태", "발행일"]];
  for (const s of sellers as any[]) {
    const agg = aggMap.get(s.id);
    const inv: any = invMap.get(s.id);
    const supply = inv ? Number(inv.supplyAmount) : agg?.supplyAmount ?? 0;
    if (!supply) continue;
    aoa.push([
      s.shopName,
      s.businessRegistrationNo || "",
      s.taxType || "INDIVIDUAL",
      `${agg?.commissionRate ?? 5}%`,
      yearMonth,
      supply,
      inv ? Number(inv.vatAmount) : agg?.vatAmount ?? 0,
      inv ? Number(inv.totalAmount) : agg?.feeTotal ?? 0,
      inv?.status || "PENDING",
      inv?.issuedAt ? new Date(inv.issuedAt).toISOString().slice(0, 10) : "",
    ] as any);
  }
  return sheetFromAoa(`${yearMonth} 세금계산서`, aoa);
}

async function buildSettlementAllSheet(start: Date, end: Date) {
  const aggMap = await getSellerPeriodAggregates(prisma, { start, end });
  const sellerIds = [...aggMap.keys()];
  const sellers = sellerIds.length
    ? await prisma.sellerProfile.findMany({ where: { id: { in: sellerIds } }, select: { id: true, shopName: true } })
    : [];
  const nameMap = new Map(sellers.map((s) => [s.id, s.shopName]));

  const aoa = [
    ["셀러명", "수수료율", "총 결제금액", "취소/환불", "확정 판매액", "수수료 공급가액", "수수료 VAT", "수수료 합계", "정산가능액", "기출금액", "미출금 잔액"],
  ];
  for (const agg of aggMap.values()) {
    aoa.push([
      nameMap.get(agg.sellerId) || agg.sellerId,
      `${agg.commissionRate}%`,
      agg.totalPaid,
      agg.cancelAmount,
      agg.confirmedAmount,
      agg.supplyAmount,
      agg.vatAmount,
      agg.feeTotal,
      agg.settleable,
      agg.paidOut,
      agg.unpaidBalance,
    ] as any);
  }
  return sheetFromAoa("전체 셀러 정산 집계", aoa);
}

async function buildVatReportSheets(year: number, periodKey: string) {
  const period = VAT_PERIODS.find((p) => p.key === periodKey) || VAT_PERIODS[0];
  const { start, end } = vatPeriodRange(year, period.key);
  const aggMap = await getSellerPeriodAggregates(prisma, { start, end });
  const sellerIds = [...aggMap.keys()];
  const sellers = sellerIds.length
    ? await prisma.sellerProfile
        .findMany({ where: { id: { in: sellerIds } }, select: { id: true, shopName: true, taxType: true } as any })
        .catch(() => prisma.sellerProfile.findMany({ where: { id: { in: sellerIds } }, select: { id: true, shopName: true } }))
    : [];
  const sellerMap = new Map((sellers as any[]).map((s) => [s.id, s]));

  const detailAoa = [["셀러명", "과세유형", "수수료율", "공급가액", "VAT", "합계"]];
  let totalSupply = 0;
  let totalVat = 0;
  for (const agg of aggMap.values()) {
    if (!agg.supplyAmount) continue;
    const s: any = sellerMap.get(agg.sellerId);
    detailAoa.push([s?.shopName || agg.sellerId, s?.taxType || "INDIVIDUAL", `${agg.commissionRate}%`, agg.supplyAmount, agg.vatAmount, agg.feeTotal] as any);
    totalSupply += agg.supplyAmount;
    totalVat += agg.vatAmount;
  }

  const summaryAoa = [
    ["과세기간", `${year}년 ${period.label}`],
    ["과세표준(공급가액 합계)", totalSupply],
    ["세율", "10%"],
    ["납부세액", totalVat],
    ["대상 셀러 수", detailAoa.length - 1],
  ];

  return [sheetFromAoa("요약", summaryAoa), sheetFromAoa("셀러별 상세", detailAoa)];
}

async function buildPaymentStatementSheet(year: number) {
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
  const map = new Map<string, any>();
  for (const p of payouts) {
    const row = map.get(p.sellerId) || {
      shopName: p.companyName || p.seller?.shopName || "",
      bizNumber: p.bizNumber || p.seller?.businessRegistrationNo || "",
      isBusiness: p.isBusiness,
      totalPaid: 0,
      withholdingTax: 0,
    };
    row.totalPaid += Number(p.amount || 0);
    row.withholdingTax += Number(p.withholdingTaxAmount || 0);
    map.set(p.sellerId, row);
  }
  const aoa = [["셀러명", "사업자번호(또는 주민번호란)", "구분", "연간 지급총액", "원천징수세액", "실지급액"]];
  for (const r of map.values()) {
    aoa.push([r.shopName, r.bizNumber || "(미등록)", r.isBusiness ? "사업자" : "비사업자", r.totalPaid, r.withholdingTax, r.totalPaid - r.withholdingTax] as any);
  }
  return sheetFromAoa(`${year}년 지급명세서`, aoa);
}

async function buildCancelSheet(start: Date, end: Date) {
  const [orders, socialOrders] = await Promise.all([
    prisma.order.findMany({
      where: {
        paymentStatus: "COMPLETED",
        OR: [
          { cancelApprovedAt: { gte: start, lt: end } },
          { AND: [{ cancelApprovedAt: null }, { refundedAt: { gte: start, lt: end } }] },
        ],
      },
      select: { orderNumber: true, seller: { select: { shopName: true } }, cancelAmount: true, partialCancelAmount: true, cancelApprovedAt: true, refundedAt: true },
    }),
    prisma.socialOrder.findMany({
      where: { cancelledAt: { gte: start, lt: end } },
      select: { sellerId: true, title: true, cancelAmount: true, cancelledAt: true },
    }).catch(() => [] as any[]),
  ]);

  const socialSellerIds = [...new Set((socialOrders as any[]).map((o) => o.sellerId))];
  const socialSellers = socialSellerIds.length
    ? await prisma.sellerProfile.findMany({ where: { id: { in: socialSellerIds } }, select: { id: true, shopName: true } })
    : [];
  const socialSellerMap = new Map(socialSellers.map((s) => [s.id, s.shopName]));

  const aoa = [["구분", "셀러명", "주문", "취소일", "취소금액"]];
  for (const o of orders) {
    const amt = Number(o.cancelAmount || 0) + Number(o.partialCancelAmount || 0);
    if (!amt) continue;
    aoa.push(["주문", (o as any).seller?.shopName || "", o.orderNumber, (o.cancelApprovedAt || o.refundedAt)?.toISOString().slice(0, 10) || "", amt] as any);
  }
  for (const o of socialOrders as any[]) {
    if (!o.cancelAmount) continue;
    aoa.push(["주문서", socialSellerMap.get(o.sellerId) || "", o.title || "주문서", o.cancelledAt?.toISOString().slice(0, 10) || "", Number(o.cancelAmount)] as any);
  }
  return sheetFromAoa("환불_취소 내역", aoa);
}

async function buildNonBusinessSheet() {
  const sellers = await prisma.sellerProfile
    .findMany({ where: { taxType: "INDIVIDUAL" as any }, select: { id: true, shopName: true, user: { select: { email: true } } } as any })
    .catch(() => prisma.sellerProfile.findMany({ where: { isBusinessOperator: false }, select: { id: true, shopName: true, user: { select: { email: true } } } }));
  const now = new Date();
  const { start, end } = yearRange(now.getFullYear());
  const aggMap = await getSellerPeriodAggregates(prisma, { start, end });
  const notices = await (prisma as any).taxNoticeLog
    .findMany({ where: { sellerId: { in: (sellers as any[]).map((s) => s.id) } }, orderBy: { sentAt: "desc" } })
    .catch(() => [] as any[]);
  const lastNotice = new Map<string, any>();
  for (const n of notices) if (!lastNotice.has(n.sellerId)) lastNotice.set(n.sellerId, n);

  const aoa = [["셀러명", "이메일", "연간 누적판매액", "경보등급", "안내발송이력"]];
  for (const s of sellers as any[]) {
    const annual = aggMap.get(s.id)?.confirmedAmount ?? 0;
    const grade = annual > 24_000_000 ? "위험(사업자등록 필요)" : annual > 0 ? "정상" : "-";
    const notice = lastNotice.get(s.id);
    aoa.push([s.shopName, s.user?.email || "", annual, grade, notice ? new Date(notice.sentAt).toISOString().slice(0, 10) : "없음"] as any);
  }
  return sheetFromAoa("비사업자 셀러 판매현황", aoa);
}

export async function GET(req: NextRequest) {
  const auth_ = await requireSuperAdmin();
  if (auth_.error) return auth_.error;

  const sp = req.nextUrl.searchParams;
  const type = sp.get("type") || "";

  try {
    if (type === "invoices") {
      const yearMonth = sp.get("yearMonth") || "";
      const { ws, name } = await buildInvoicesSheet(yearMonth);
      return fileResponse(buildWorkbookBuffer([{ name, ws }]), `세금계산서_${yearMonth}.xlsx`);
    }

    if (type === "settlement-all") {
      const start = new Date(sp.get("start") || "");
      const end = new Date(sp.get("end") || "");
      const { ws, name } = await buildSettlementAllSheet(start, end);
      return fileResponse(buildWorkbookBuffer([{ name, ws }]), `정산집계_${sp.get("start")}_${sp.get("end")}.xlsx`);
    }

    if (type === "vat-report") {
      const year = Number(sp.get("year")) || new Date().getFullYear();
      const periodKey = sp.get("period") || VAT_PERIODS[0].key;
      const sheets = await buildVatReportSheets(year, periodKey);
      return fileResponse(buildWorkbookBuffer(sheets), `부가세신고자료_${year}_${periodKey}.xlsx`);
    }

    if (type === "payment-statement") {
      const year = Number(sp.get("year")) || new Date().getFullYear();
      const { ws, name } = await buildPaymentStatementSheet(year);
      return fileResponse(buildWorkbookBuffer([{ name, ws }]), `지급명세서_${year}.xlsx`);
    }

    if (type === "non-business") {
      const { ws, name } = await buildNonBusinessSheet();
      return fileResponse(buildWorkbookBuffer([{ name, ws }]), `비사업자셀러_판매현황.xlsx`);
    }

    if (type === "accountant-packet") {
      const year = Number(sp.get("year")) || new Date().getFullYear();
      const quarter = Number(sp.get("quarter")) || 1;
      const qStart = new Date(year, (quarter - 1) * 3, 1);
      const qEnd = new Date(year, quarter * 3, 1);

      const [feeSheet, settlementSheet, cancelSheet] = await Promise.all([
        buildSettlementAllSheet(qStart, qEnd), // 수수료 매출 집계표(정산 집계와 동일 기준 재사용)
        buildSettlementAllSheet(qStart, qEnd),
        buildCancelSheet(qStart, qEnd),
      ]);
      const invoiceMonths: string[] = [];
      let cursor = new Date(qStart);
      while (cursor < qEnd) {
        invoiceMonths.push(`${cursor.getFullYear()}-${String(cursor.getMonth() + 1).padStart(2, "0")}`);
        cursor = new Date(cursor.getFullYear(), cursor.getMonth() + 1, 1);
      }
      const invoiceSheets = await Promise.all(invoiceMonths.map((ym) => buildInvoicesSheet(ym)));

      const files = [
        { name: `수수료매출집계표_${year}Q${quarter}.xlsx`, ws: feeSheet.ws },
        { name: `정산명세서_${year}Q${quarter}.xlsx`, ws: settlementSheet.ws },
        ...invoiceSheets.map((s, i) => ({ name: `세금계산서발행목록_${invoiceMonths[i]}.xlsx`, ws: s.ws })),
        { name: `환불취소내역_${year}Q${quarter}.xlsx`, ws: cancelSheet.ws },
      ];
      const zipEntries = files.map((f) => ({
        name: f.name,
        data: buildWorkbookBuffer([{ name: "Sheet1", ws: f.ws }]),
      }));
      const zipBuf = createZip(zipEntries);
      return fileResponse(zipBuf, `세무기장자료_${year}Q${quarter}.zip`, "application/zip");
    }

    return NextResponse.json({ error: "지원하지 않는 type 입니다." }, { status: 400 });
  } catch (e: any) {
    return NextResponse.json({ error: e?.message || "다운로드 생성 실패" }, { status: 500 });
  }
}
