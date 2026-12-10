import { redirect } from "next/navigation";
import { auth } from "@/lib/auth";
import { prisma } from "@/lib/prisma";
import { getSettlementBusinessDays } from "@/lib/settings";
import { getSellerSettlementSummary, getPlatformFees } from "@/lib/settlement";
import { channelSlotIds } from "@/lib/liveChannel";
import { getPlatformRevenue } from "@/lib/revenue";
import AdminMallPayouts, { type AdminMallPayoutRow } from "@/components/admin/AdminMallPayouts";
import { mallPayoutReady, serializeMallPayout } from "@/lib/mall/payout";
import AdminPayoutSettlement from "@/components/admin/AdminPayoutSettlement";
import { cardOrderNetAmount } from "@/lib/shopOrderSettlement";

export const dynamic = "force-dynamic";

export default async function AdminSettlementsPage() {
  const session = await auth();
  if (session?.user?.role !== "SUPER_ADMIN") redirect("/");

  const businessDays = await getSettlementBusinessDays();

  // 순매출 = Order(상품주문) + SocialOrder(카드결제) 실결제액 − 취소 − 부분취소
  const socialCardOrders = await prisma.socialOrder.findMany({
    where: {
      orderType: "CARD",
      paymentStatus: "PAID",
      // Prisma 5 + MySQL: NULL 비교 버그 방지를 위해 AND 안에 OR 래핑
      AND: [{ OR: [{ cancelStatus: null }, { NOT: { cancelStatus: "COMPLETED" } }] }],
    },
    select: { amount: true, partialCancelledAmount: true },
  } as any).catch(() => [] as any[]);
  const socialSales = (socialCardOrders as any[]).reduce(
    (sum: number, o: any) => sum + cardOrderNetAmount(o),
    0,
  );
  // Order 도 카드 주문서와 같이 부분취소 누적액(partialCancelAmount)을 차감한다.
  // (전액취소는 status 로 제외, 부분취소는 status 가 PAID 로 남으므로 금액으로 차감)
  const orderSalesAgg = await prisma.order.aggregate({
    where: {
      paymentStatus: "COMPLETED",
      status: { notIn: ["CANCELLED", "REFUNDED", "REFUND_REQUESTED"] },
    },
    _sum: { finalAmount: true, partialCancelAmount: true },
  });
  const orderSales = Math.max(
    0,
    Number(orderSalesAgg._sum?.finalAmount ?? 0) -
      Number(orderSalesAgg._sum?.partialCancelAmount ?? 0),
  );
  const totalSales = socialSales + orderSales;

  // 총 결제 누적액 = 취소 포함 전체 결제 금액 (Order + SocialOrder, 환불·취소 차감 전 순수 결제 누적액)
  const [grossSocialAgg, grossOrderAgg] = await Promise.all([
    prisma.socialOrder.aggregate({
      where: { orderType: 'CARD', paymentStatus: 'PAID' },
      _sum: { amount: true },
    } as any),
    prisma.order.aggregate({
      where: { paymentStatus: 'COMPLETED' },
      _sum: { finalAmount: true },
    }),
  ]);
  const totalPaidRevenue =
    Number(grossSocialAgg._sum?.amount ?? 0) +
    Number(grossOrderAgg._sum?.finalAmount ?? 0);
  // 총 누적매출 카드에는 취소·부분취소를 차감한 금액을 보여준다 (정산과 같은 기준).
  // 취소 전 결제 누적액과의 차이는 "취소·부분취소 차감액" 카드로 따로 표시한다.
  const totalGrossRevenue = totalSales;
  const totalCancelDeducted = Math.max(0, totalPaidRevenue - totalSales);

  // 정산 대기/가능액은 각 셀러가 보는 정산액과 정확히 일치해야 하므로,
  // 셀러 정산과 동일한 로직(getSellerSettlementSummary)으로 셀러별 합산한다.
  // (공급가·플랫폼 수수료 차감 후 세전 정산액 기준)
  // ★ availableTotal: 정산일 도래분 누적(지급완료 미차감) → 이미 지급된 금액도 포함되어 실제
  //   출금 가능액보다 부풀려진다. withdrawableAmount(지급완료·진행중 차감 후 실출금 가능액)를 써야 한다.
  // 2026-12-08 K 라이브 박스: 에이전시 채널 방송실 매출은 에이전시 정산으로 가고, 파트너 방송실은 셀러 몫이 0원이라 셀러 합계에서 뺀다
  const slotIds = await channelSlotIds().catch(() => [] as string[]);
  const sellers = await prisma.sellerProfile.findMany({
    where: slotIds.length ? { id: { notIn: slotIds } } : undefined,
    select: { id: true },
  });
  const fees = await getPlatformFees();
  let availableTotal = 0;
  let pendingTotal = 0;
  let carryOverDeficitCount = 0;
  // 이미 출금(지급·진행 중)한 금액이 정산 가능액을 넘어선 셀러의 초과분 합계.
  // 취소 승인으로 생기며, 그 셀러의 다음 정산 확정액에서 먼저 차감된다(정산 대기에서 아직 빠지지 않은 금액).
  let carryOverDeficitTotal = 0;
  // 위 초과분 중 정산 예정 금액에서 먼저 차감한 금액 합계 (정산 대기에 이미 반영됨)
  let scheduledDeductTotal = 0;
  await Promise.all(
    sellers.map(async (s) => {
      const summary = await getSellerSettlementSummary(s.id, fees);
      // withdrawableAmount = availableTotal - 지급완료(PAID) - 진행중(REQUESTED/APPROVED)
      // 이미 나간 돈을 차감해 실제 출금 신청 가능한 금액만 표시한다.
      availableTotal += summary.withdrawableAmount;
      // 정산 대기는 '취소 부족분을 정산 예정에서 먼저 차감한 금액'으로 합산한다 (2026-11-16)
      pendingTotal += summary.scheduledNetTotal;
      scheduledDeductTotal += summary.deficitCoveredByScheduled;
      if (summary.carryOverDeficit > 0) {
        carryOverDeficitCount++;
        carryOverDeficitTotal += summary.carryOverDeficit;
      }
    }),
  );

  // K 라이브 박스 수익 — /admin/revenue 와 동일한 계산(lib/revenue.ts)을 사용한다.
  // 두 화면이 각자 다른 공식을 쓰면 같은 지표가 서로 다른 숫자를 내므로 하나로 모은다.
  const revenue = await getPlatformRevenue({ fees });
  const platformRevenue = revenue.netRevenue;

  // 셀러 출금요청 목록
  const rows = await prisma.payoutRequest.findMany({
    include: { seller: { select: { shopName: true } } },
    orderBy: { requestedAt: "desc" },
  });

  // 개인 셀러 주민번호는 암호화 보관분을 가린 번호로만 보여 준다(lib/residentNo)
  const { sellerResidentMasks } = await import("@/lib/residentNo");
  const residentMasks = await sellerResidentMasks(rows.filter((p) => !p.isBusiness).map((p) => p.sellerId));
  const payouts = rows.map((p) => ({
    id: p.id,
    sellerName: p.seller?.shopName || "라이브 셀러",
    amount: Number(p.amount),
    netAmount: Number(p.netAmount),
    orderCount: p.orderCount,
    status: p.status,
    isBusiness: p.isBusiness,
    bizNumber: p.isBusiness ? p.bizNumber : residentMasks.get(p.sellerId) ?? null,
    companyName: p.companyName,
    bankName: p.bankName,
    accountNumber: p.accountNumber,
    accountHolder: p.accountHolder,
    requestedAt: p.requestedAt.toISOString(),
    note: p.note,
  }));

  const requestedTotal = payouts
    .filter((p) => p.status === "REQUESTED")
    .reduce((sum, p) => sum + p.amount, 0);
  const unpaidApprovedTotal = payouts
    .filter((p) => p.status === "APPROVED")
    .reduce((sum, p) => sum + p.amount, 0);
  const paidTotal = payouts
    .filter((p) => p.status === "PAID")
    .reduce((sum, p) => sum + p.amount, 0);

  // 몰(K 브랜드몰) 셀러 출금 신청 — K 라이브 박스 셀러 출금과 따로 보여 준다 (2026-11-25)
  const mallReadyNow = await mallPayoutReady();
  let mallRows: AdminMallPayoutRow[] = [];
  if (mallReadyNow) {
    const mp = await (prisma as any).mallPayoutRequest.findMany({ orderBy: { requestedAt: "desc" }, take: 300 });
    const shops = await prisma.sellerProfile.findMany({ where: { id: { in: [...new Set<string>(mp.map((x: any) => x.sellerId))] } }, select: { id: true, shopName: true } });
    const sm = new Map(shops.map((x) => [x.id, x.shopName]));
    const { sellerResidentMasks: masksOf } = await import("@/lib/residentNo");
    const mallMasks = await masksOf(mp.filter((x: any) => !x.isBusiness).map((x: any) => x.sellerId));
    mallRows = mp.map((x: any) => ({ ...serializeMallPayout(x), sellerName: sm.get(x.sellerId) || "셀러", residentMask: mallMasks.get(x.sellerId) ?? null }));
  }

  return (
    <AdminPayoutSettlement
      mallSection={<AdminMallPayouts rows={mallRows} ready={mallReadyNow} />}
      totals={{
        totalGrossRevenue,
        totalSales,
        totalPaidRevenue,
        totalCancelDeducted,
        pendingTotal,
        availableTotal,
        requestedTotal,
        unpaidApprovedTotal,
        paidTotal,
        platformRevenue,
        businessDays,
        carryOverDeficitCount,
        carryOverDeficitTotal,
        scheduledDeductTotal,
      }}
      payouts={payouts}
    />
  );
}
