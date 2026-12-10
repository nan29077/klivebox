import { redirect } from "next/navigation";
import { auth } from "@/lib/auth";
import { prisma } from "@/lib/prisma";
import { getRecipientSettlementSummary, getPlatformFees } from "@/lib/settlement";
import { getMiddleSettleDays } from "@/lib/settings";
import SellerSettlementClient from "@/components/seller/SellerSettlementClient";
import MiddleSettlementSection from "@/components/middle/MiddleSettlementSection";
import SupplierSettlementTable from "@/components/settlement/SupplierSettlementTable";
import CommissionLedger from "@/components/settlement/CommissionLedger";
import { getMiddleCommissionLedger } from "@/lib/commissionLedger";
import { PARTNER_SPLIT_ENABLED } from "@/lib/partnerSplit";
import Link from "next/link";
import MiddleMallFeeCard, { type MallFeeRow, type MallFeeSummary } from "@/components/middle/MiddleMallFeeCard";
import { partnerMallSettlementSummary } from "@/lib/mall/core";
import { getFeeConfig } from "@/lib/feeSettings";

export const dynamic = "force-dynamic";

export default async function MiddleSettlementsPage() {
  let session;
  try {
    session = await auth();
  } catch {
    redirect("/auth/login");
  }
  if (session?.user?.role !== "MIDDLE_ADMIN") redirect("/");

  const middleAdminId = (session!.user as any).middleAdminId as string | undefined;
  if (!middleAdminId) redirect("/");

  const middle = await prisma.middleAdminProfile.findUnique({
    where: { id: middleAdminId },
    select: { name: true, commissionRate: true },
  });
  if (!middle) redirect("/");

  const [settleDays, fees] = await Promise.all([getMiddleSettleDays(), getPlatformFees()]);
  const summary = await getRecipientSettlementSummary({
    role: "MIDDLE_ADMIN",
    recipientId: middleAdminId,
    fees,
    settleDays,
  });

  // 영업 마진 적립 현황 (브랜드·셀러 경로) — 정산 가능/대기/처리 중/지급 완료
  const ledger = await getMiddleCommissionLedger(middleAdminId).catch(() => null);

  let settlements: any[] = [];
  try {
    settlements = await (prisma as any).middleAdminSettlement.findMany({
      where: { middleAdminId },
      orderBy: { createdAt: "desc" },
    });
  } catch {
    // ignore
  }

  const serializedSettlements = settlements.map((s: any) => ({
    id: s.id,
    periodStart: s.periodStart.toISOString(),
    periodEnd: s.periodEnd.toISOString(),
    totalSales: Number(s.totalSales),
    marginAmount: Number(s.marginAmount),
    settlementAmount: Number(s.settlementAmount),
    status: s.status,
    paidAt: s.paidAt?.toISOString() ?? null,
    invoiceStatus: s.invoiceStatus ?? "NONE",
    invoiceRequestedAt: s.invoiceRequestedAt?.toISOString() ?? null,
    invoiceIssuedAt: s.invoiceIssuedAt?.toISOString() ?? null,
    invoiceNumber: s.invoiceNumber ?? null,
    createdAt: s.createdAt.toISOString(),
  }));

  // K 브랜드몰 수수료(소속 셀러 K 브랜드몰 판매분, 2026-11-30)
  let mallFee: { summary: MallFeeSummary; rows: MallFeeRow[]; rate: number; cardRate: number } | null = null;
  if (PARTNER_SPLIT_ENABLED) {
    try {
      const userId = session!.user.id as string;
      const [[sum], cfg, info, recent] = await Promise.all([
        partnerMallSettlementSummary(prisma as any, userId),
        getFeeConfig(),
        (prisma as any).sellerdaPartnerInfo.findUnique({ where: { middleAdminId }, select: { mallRate: true } }).catch(() => null),
        (prisma as any).mallPartnerReward.findMany({ where: { partnerUserId: userId }, orderBy: { createdAt: "desc" }, take: 30, select: { orderId: true, baseAmount: true, rate: true, amount: true, status: true, settledAt: true } }),
      ]);
      const orders = recent.length
        ? await (prisma as any).mallOrder.findMany({ where: { id: { in: recent.map((r: any) => r.orderId) } }, select: { id: true, orderNumber: true, paidAt: true } })
        : [];
      const om = new Map<string, any>(orders.map((o: any) => [o.id, o]));
      mallFee = {
        summary: sum ?? { pending: 0, payable: 0, clawback: 0, net: 0, settledTotal: 0 },
        rows: recent.map((r: any) => ({
          orderNumber: om.get(r.orderId)?.orderNumber ?? r.orderId,
          paidAt: om.get(r.orderId)?.paidAt ? new Date(om.get(r.orderId).paidAt).toISOString() : null,
          baseAmount: Number(r.baseAmount),
          rate: Number(r.rate),
          amount: Number(r.amount),
          status: r.status,
          settled: !!r.settledAt,
        })),
        rate: info?.mallRate == null ? cfg.partnerMallRate : Number(info.mallRate),
        cardRate: cfg.cardRate,
      };
    } catch (e) {
      console.error("[middle/settlements] K 브랜드몰 수수료:", (e as Error)?.message);
    }
  }

  const brands = await prisma.brandProfile.findMany({
    where: { middleAdminId },
    select: { id: true, brandName: true },
  });
  const brandIds = brands.map((b) => b.id);
  let brandPayouts: { brandId: string; brandName: string; payableAmount: number }[] = [];

  if (brandIds.length > 0) {
    const products = await prisma.product.findMany({
      where: { brandId: { in: brandIds }, middleAdminId },
      select: { id: true, brandId: true, supplyPrice: true },
    });
    const productMap = new Map(products.map((p) => [p.id, p]));
    const items = await prisma.orderItem.findMany({
      where: {
        productId: { in: products.map((p) => p.id) },
        order: {
          paymentStatus: "COMPLETED",
          status: { notIn: ["CANCELLED", "REFUNDED", "REFUND_REQUESTED"] },
        },
      },
      select: { productId: true, quantity: true },
    });
    const brandSupplyMap = new Map<string, number>();
    for (const item of items) {
      const product = productMap.get(item.productId);
      if (!product?.brandId) continue;
      const supply = Number(product.supplyPrice ?? 0) * item.quantity;
      brandSupplyMap.set(product.brandId, (brandSupplyMap.get(product.brandId) ?? 0) + supply);
    }
    brandPayouts = brands.map((b) => ({
      brandId: b.id,
      brandName: b.brandName,
      payableAmount: brandSupplyMap.get(b.id) ?? 0,
    }));
  }

  return (
    <div className="animate-fade-in space-y-6">
      <SellerSettlementClient
        summary={summary}
        shopName={middle.name}
        defaultAccountHolder={middle.name}
        defaultIsBusiness={true}
        readOnly
        title="정산 관리"
      />
      {PARTNER_SPLIT_ENABLED && (
        <div className="rounded-2xl border border-[#c9dcfb] bg-[#f3f8ff] p-4 text-[13px] leading-relaxed text-gray-700" data-testid="middle-split-note">
          <b className="text-gray-900">파트너 정산 기준</b>
          <p className="mt-1">· 우리가 직접 소싱한 상품: 공급가(원가) + (판매가 − 공급가) × 파트너 몫</p>
          <p>· 소속 셀러가 판 본사 공급 상품: (판매가 − 공급가) × 파트너 몫 + 본사 추가 수수료</p>
          <p>· 소속 셀러가 판 K 브랜드몰 상품: (판매금액 − 카드 결제 수수료) × K 브랜드몰 수수료</p>
          <p>· 우리 소속 에이전시가 데려온 셀러의 주문: 위 금액에서 에이전시 몫(판매가 × 에이전시 %)을 빼요(우리 몫까지만)</p>
          <p>· 우리가 전부 보내는 주문(본사 상품·우리 상품만): 구매자가 낸 배송비를 더해요</p>
          <p className="mt-1 text-[12px] text-gray-500">셀러 몫이 셀러 수수료보다 적으면 모자란 금액은 파트너 몫에서 빠져요. 표의 &lsquo;차감&rsquo;은 소속 에이전시 몫이에요.</p>
          <span className="mt-2 inline-flex flex-wrap gap-3">
            <Link href="/middle/split" className="font-semibold text-[#0050c8] underline">정산 비율 보기·바꾸기</Link>
            <Link href="/middle/payouts" className="font-semibold text-[#0050c8] underline">정산 예정·확정·출금 신청</Link>
            <Link href="/middle/agencies" className="font-semibold text-[#0050c8] underline">에이전시 관리</Link>
          </span>
        </div>
      )}
      {mallFee && <MiddleMallFeeCard {...mallFee} />}
      <SupplierSettlementTable
        orders={summary.orders}
        feeRate={summary.commissionRate}
        supplyLabel={PARTNER_SPLIT_ENABLED ? "받을 금액" : "공급가"}
      />
      {ledger && (
        <CommissionLedger
          title="영업 마진 적립 현황"
          description={`소속 브랜드·셀러 주문에서 적립된 마진입니다. 결제 후 정산일(영업일 ${settleDays}일)이 지나면 '정산 가능'으로 바뀌고, 취소·부분취소는 자동으로 차감됩니다.`}
          summary={ledger.summary}
          rows={ledger.rows}
        />
      )}
      <MiddleSettlementSection
        settlements={serializedSettlements}
        brandPayouts={brandPayouts}
      />
    </div>
  );
}
