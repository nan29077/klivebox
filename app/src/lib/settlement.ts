// 셀러 정산 집계 서버 유틸.
// - 주문(Order) 데이터에서 "영업일 기준 N일 후" 규칙으로 정산일을 계산해
//   '정산 가능 금액'(정산일 도래)과 '정산 예정 금액'(정산일 전)을 집계한다.
// - N은 최고관리자 권한설정(settlementBusinessDays, 기본 5)을 읽어 사용한다.
// - 출금 요청(PayoutRequest) 중 반려(REJECTED)를 제외한 전 상태(요청/승인/지급완료)를
//   가용 금액에서 차감한다. 진행 중 금액을 차감하지 않으면 지급 처리 전에
//   같은 금액을 중복 신청할 수 있어 이중 지급 사고로 이어진다. (docs/SETTLEMENT_ISSUES.md #1)
// prisma 를 사용하므로 서버 컴포넌트 / route handler 에서만 사용하세요.

import { prisma } from "@/lib/prisma";
import { getSettlementBusinessDays, getMiddleSettleDays } from "@/lib/settings";
import { resolveSettleRule } from "@/lib/settleRule";
import { mainOrderAgencyBase, partnerAgencyFee, partnerAgencyOrdersFor } from "@/lib/partnerAgency";
import { orderFullyShippedByPartner, partnerShipStartAt, partnerShipperOf } from "@/lib/partnerShip";
import { ruleLabel, settleDateOf } from "@/lib/settleRuleShared";
import {
  getKstSettlementDate,
  isSettlementReleased,
  isSettlementReleasePending,
  kstCalendarDay,
  toYmd,
} from "@/lib/businessDays";
import { withVatRate, feeMultiplier } from "@/lib/utils";
import {
  buildCardOrderLines,
  summarizeAccountDeposits,
  type ShopOrderForSettlement,
} from "@/lib/shopOrderSettlement";
import { deficitCoverage } from "@/lib/cancelSettlementImpact";
import { calcOrderItems, keepRatio, loadSplitRateBook, PARTNER_SPLIT_ENABLED, sourcedPartnerOf, type ItemCalc } from "@/lib/partnerSplit";

// ───── 정산 수취인 판정 ─────
// A. 브랜드 직접 등록 (brandId 有, middleAdminId 無) → 브랜드사 (supplyPrice 기준)
// B. 파트너 영업 브랜드 (middleAdminId 有)      → 파트너만 (supplyPrice 기준)
// C. 셀러 본인 등록 (sellerId 有)                   → 셀러 (기존 셀러 정산)
export type SettlementRole = "SELLER" | "MIDDLE_ADMIN" | "BRAND";
export type SettlementRecipient = { role: SettlementRole; id: string } | null;

export function productSettlementRecipient(p: {
  sellerId?: string | null;
  middleAdminId?: string | null;
  brandId?: string | null;
}): SettlementRecipient {
  if (p.sellerId) return { role: "SELLER", id: p.sellerId };
  if (p.middleAdminId) return { role: "MIDDLE_ADMIN", id: p.middleAdminId };
  if (p.brandId) return { role: "BRAND", id: p.brandId };
  return null;
}

// 정산 대상 주문 1건의 계산 결과
export interface SettlementOrder {
  // 취소 전 미리보기(preview) 대상 주문만 — 이번 부분환불이 확정되면 이 주문 정산액에서 빠질 금액(2026-12-03)
  projectedPartialDeduction?: number;
  orderId: string;
  orderNumber: string;
  saleDate: string; // 판매(결제완료) 기준일 ISO
  settlementDate: string; // 정산 가능 전환일 ISO (영업일+N)
  settlementYmd: string; // 정산일 YYYY-MM-DD
  saleYmd: string; // 판매일 YYYY-MM-DD
  grossAmount: number; // 결제 금액(정산 기준 매출)
  supplyAmount: number; // 공급가 합계 (B타입 상품만, 브랜드 정산액)
  effectiveAmount: number; // 실효 매출 = grossAmount - supplyAmount (수수료 산정 기준)
  commissionRate: number; // 적용 수수료율(%)
  commissionAmount: number; // 수수료
  settlementAmount: number; // 정산액(세전) = effectiveAmount - 수수료 - 장바구니 할인(셀러 부담)
  cartDiscountAmount: number; // 장바구니 할인액(셀러 부담분, 정산에서 차감됨)
  partialCancelAmount?: number; // 부분취소 누적 환불액 (셀러 몫이 정산에서 차감됨)
  available: boolean; // 정산 확정(정산일 낮 12시 KST 경과) 여부 — 출금 가능 금액 구성 (취소 진행 중이면 항상 false)
  // 정산일 당일 0시~12시(KST): 정산일은 왔지만 아직 출금 불가. 금액은 scheduledTotal 에 포함된다.
  // 셀러 화면에서만 "오늘 정산확정 · 낮 12시 이후 출금 신청 가능"으로 보여 준다.
  releasePending?: boolean;
  cancelPending: boolean; // 결제취소 진행 중(요청/입금확인/승인 전) — 정산 예정과 별도로 표시
  productType: "seller" | "supply" | "mixed"; // A타입(셀러등록), B타입(공급), 혼합
  productNames?: string[]; // 주문에 포함된 상품명(상세내역 표시용)
  /** 2026-12-08 K 라이브 박스: "APPEARANCE" = 파트너·에이전시 채널 방송 출연 수수료(다른 셀러 방송실의 주문, 판매 금액은 채널 몫) */
  kind?: "APPEARANCE";
  appearHost?: string; // 출연한 채널 이름
  appearRate?: number; // 주문 당시 출연 수수료 %
}

export interface PayoutSummary {
  id: string;
  amount: number;
  netAmount: number;
  orderCount: number;
  status: string;
  isBusiness: boolean;
  bankName: string | null;
  accountNumber: string | null;
  accountHolder: string | null;
  note: string | null;
  requestedAt: string;
  processedAt: string | null;
}

export interface SellerSettlementSummary {
  businessDays: number;
  /** 2026-12-04 K 라이브 박스: 이 회원에게 쓰는 정산 확정일(예: "결제 후 5영업일", "매월 10일(지난달분)") — 개별 값이면 own=true */
  settleRuleText?: string;
  settleRuleOwn?: boolean;
  commissionRate: number;
  orders: SettlementOrder[];
  availableTotal: number; // 정산일 도래분 정산액 합계(세전)
  scheduledTotal: number; // 정산일 전(예정)분 정산액 합계(세전) — 취소 진행 중은 제외
  releasePendingTotal: number; // scheduledTotal 중 "오늘 정산일·낮 12시 전" 금액 (12시에 출금 가능으로 넘어감)
  cancelPendingTotal: number; // 결제취소 진행 중 주문의 정산액 합계(세전) — 취소 확정 시 0으로 빠짐
  totalGrossAmount: number; // 총 판매금액 합계
  totalSupplyAmount: number; // 총 공급가 합계 (브랜드 정산액)
  totalCommissionAmount: number; // 총 플랫폼 수수료 합계
  reservedAmount: number; // 지급완료(PAID)된 출금 금액(세전) — 가용금액 차감용
  inProgressAmount: number; // "출금 진행중"(요청/승인, 지급완료·반려 제외) — 가용금액 차감용
  manualAdjustment: number; // 관리자 수기 조정 합계(ManualSettlement, 음수=차감) — availableTotal 에 이미 합산됨
  withdrawableAmount: number; // 실제 출금 신청 가능 금액 = availableTotal - reservedAmount - inProgressAmount
  carryOverDeficit: number; // 이미 지급된 금액이 정산 가능액을 초과한 경우 초과분(정산 이월 필요액)
  // ── 부족분은 정산 예정 금액에서 먼저 차감한다 (2026-11-16, lib/cancelSettlementImpact.ts) ──
  // scheduledTotal(원래 정산 예정)은 그대로 두고, 차감 결과를 별도 필드로 준다(기존 화면 호환).
  deficitCoveredByScheduled: number; // 부족분 중 정산 예정에서 메우는 금액
  scheduledNetTotal: number; // 차감 후 정산 예정 = scheduledTotal − deficitCoveredByScheduled
  uncoveredDeficit: number; // 정산 예정으로도 못 메우는 부족분
  payouts: PayoutSummary[];
  // ── 계좌이체 주문서 (모니터링 전용) ────────────────────────
  // 구매자가 셀러 계좌로 직접 입금한 금액이라 K 라이브 박스가 정산해 주지 않는다.
  // ★ availableTotal / withdrawableAmount 등 정산 금액에는 절대 포함하지 않는다.
  accountDepositTotal: number; // 입금 확인된 계좌이체 주문서 금액 합계
  accountDepositCount: number; // 그 건수
  /** 2026-12-08 파트너·에이전시 채널 출연 수수료 합계(취소 진행 중 제외, 확정+예정) — 위 합계에 이미 들어 있다 */
  appearanceTotal?: number;
}

// 정산 기준이 되는 "확정 매출" 주문만 집계:
// 결제완료(paymentStatus=COMPLETED) & 취소/환불이 아닌 주문.
function isSettleableOrder(paymentStatus: string, status: string): boolean {
  if (paymentStatus !== "COMPLETED") return false;
  if (["CANCELLED", "REFUNDED", "REFUND_REQUESTED"].includes(status)) return false;
  return true;
}

const round = (n: number) => Math.round(n);

// ───── 역할별 플랫폼 수수료율 ─────
// PlatformFeeSettings(단일 레코드)에서 셀러/파트너/브랜드 수수료율(%)을 읽어 정산 계산에 사용한다.
export interface PlatformFees {
  sellerFeeRate: number; // % 단위 (예: 5.0)
  middleAdminFeeRate: number;
  brandFeeRate: number;
}

export const DEFAULT_PLATFORM_FEES: PlatformFees = {
  sellerFeeRate: 5,
  middleAdminFeeRate: 5,
  brandFeeRate: 5,
};

// PlatformFeeSettings 조회 (없거나 오류 시 기본값 5/5/5)
export async function getPlatformFees(): Promise<PlatformFees> {
  try {
    const row = await (prisma as any).platformFeeSettings.findFirst({ orderBy: { id: "asc" } });
    if (!row) return { ...DEFAULT_PLATFORM_FEES };
    return {
      sellerFeeRate: Number(row.sellerFeeRate),
      middleAdminFeeRate: Number(row.middleAdminFeeRate),
      brandFeeRate: Number(row.brandFeeRate),
    };
  } catch {
    return { ...DEFAULT_PLATFORM_FEES };
  }
}

// 공급자(브랜드/파트너) 수수료율 결정 — 파트너 영업 상품이면 파트너율, 그 외 브랜드율
function resolveSupplierFeeRate(
  product: { middleAdminId?: string | null; brandId?: string | null },
  fees: PlatformFees,
): number {
  if (product.middleAdminId) return fees.middleAdminFeeRate;
  if (product.brandId) return fees.brandFeeRate;
  return fees.brandFeeRate; // 최고관리자 등록 상품도 brandFeeRate 적용
}

// 수수료율(%) → 정산 잔여 비율. 부가세 포함 실효율(rate × 1.1)을 차감한 비율.
// 예: 5% → 1 - 5×1.1/100 = 0.945
// 수수료 계산식은 lib/utils.ts 에 하나만 두고 여기서 재수출한다.
// (주문서 정산 등 정산 모듈을 통째로 불러올 수 없는 곳에서도 같은 식을 쓰기 위해)
export { feeMultiplier };

export async function getSellerSettlementSummary(
  sellerId: string,
  fees: PlatformFees,
  // 부분환불 미리보기(2026-12-03) — 이 주문에 additionalRefund 원을 더 환불하면 정산액이 얼마나 줄어드는지 계산한다.
  // 실제 정산 금액(합계)은 바뀌지 않고, 그 주문 줄의 projectedPartialDeduction 에만 담긴다.
  preview?: { orderId: string; additionalRefund: number },
): Promise<SellerSettlementSummary> {
  const businessDays = await getSettlementBusinessDays();
  // 2026-12-04 K 라이브 박스: 회원별 정산 확정일(개별 값 우선, 없으면 일괄 값). K 라이브 박스 방식(PARTNER_SPLIT 꺼짐)은 기존 영업일 그대로
  const settle = PARTNER_SPLIT_ENABLED
    ? await resolveSettleRule("SELLER", sellerId).catch(() => ({ rule: { mode: "BIZ_DAYS" as const, value: businessDays }, own: false }))
    : { rule: { mode: "BIZ_DAYS" as const, value: businessDays }, own: false };
  const settleDate = (d: Date) => settleDateOf(d, settle.rule);
  // 정산 확정 판단 기준 시각 — 한 번만 읽어 이 요약 안에서는 같은 시각으로 계산한다.
  const now = new Date();
  // 셀러 개별 수수료율(SellerProfile.commissionRate, 관리자 셀러관리에서 설정)을 우선 적용하고,
  // 값이 없으면 전역 플랫폼 수수료율(sellerFeeRate)로 폴백한다. 표시는 실효율(rate × 1.1) 기준.
  const profile = await prisma.sellerProfile.findUnique({
    where: { id: sellerId },
    select: { commissionRate: true, userId: true },
  });
  const sellerRate =
    profile?.commissionRate != null ? Number(profile.commissionRate) : fees.sellerFeeRate;
  const vatCommissionRate = withVatRate(sellerRate);
  const sellerFeeMul = feeMultiplier(sellerRate);

  const [rawOrders, payoutRows] = await Promise.all([
    prisma.order.findMany({
      where: {
        sellerId,
        paymentStatus: "COMPLETED",
        status: { notIn: ["CANCELLED", "REFUNDED", "REFUND_REQUESTED"] },
      },
      select: {
        id: true,
        orderNumber: true,
        finalAmount: true,
        totalAmount: true,
        discountAmount: true,
        cartDiscountAmount: true,
        partialCancelAmount: true,
        shippingFee: true,
        paidAt: true,
        createdAt: true,
        status: true,
        paymentStatus: true,
        cancelStatus: true,
        sellerFeeRateSnap: true,
        items: {
          select: {
            id: true,
            recipientRole: true,
            recipientId: true,
            productId: true,
            productName: true,
            quantity: true,
            totalPrice: true,
            // 정산 스냅샷 (주문 시점 고정값). 있으면 Product 현재값 대신 이걸 쓴다.
            supplyPriceSnap: true,
            priceModelSnap: true,
            productCommissionRateSnap: true,
            sellerFeeRateSnap: true,
            isSellerProductSnap: true,
          },
        },
      },
      orderBy: { createdAt: "desc" },
    }),
    prisma.payoutRequest.findMany({
      where: { sellerId },
      orderBy: { requestedAt: "desc" },
    }),
  ]);

  // ── 셀러샵 주문서(SocialOrder) ────────────────────────────────────────
  // 카드결제 주문서: K 라이브 박스 결제망으로 결제돼 돈이 K 라이브 박스로 들어온다 → 정산 대상.
  // 계좌이체 주문서: 셀러 계좌로 직접 입금 → 정산 대상 아님. 금액만 따로 보여준다.
  const shopOrders: ShopOrderForSettlement[] = await prisma.socialOrder
    .findMany({
      where: { sellerId, paymentStatus: "PAID" },
      select: {
        id: true,
        orderType: true,
        amount: true,
        paymentStatus: true,
        cancelStatus: true,
        paidAt: true,
        createdAt: true,
        title: true,
        partialCancelledAmount: true,
        settlementRateSnapshot: true,
      } as any,
      orderBy: { createdAt: "desc" },
    })
    .then((rows: any[]) =>
      rows.map((r) => ({
        ...r,
        amount: r.amount != null ? Number(r.amount) : null,
        settlementRateSnapshot: r.settlementRateSnapshot != null ? Number(r.settlementRateSnapshot) : null,
      })),
    )
    .catch(() => []);

  // 계좌이체 — 집계만 한다(정산에 넣지 않는다)
  const accountDeposits = summarizeAccountDeposits(shopOrders);

  // 주문 아이템에서 상품 ID 수집 → 공급가/등록자 정보 일괄 조회
  const allProductIds = [...new Set(rawOrders.flatMap((o) => o.items.map((i) => i.productId)))];
  const productInfoMap = new Map<
    string,
    {
      supplyPrice: number | null;
      isSellerProduct: boolean;
      name: string;
      priceModel: string;
      commissionRate: number | null; // 수수료(COMMISSION) 제공 시 셀러 수수료율(%)
      ownerSellerId: string | null; // K 라이브 박스 계산용(lib/partnerSplit.ts)
      middleAdminId: string | null;
    }
  >();
  if (allProductIds.length > 0) {
    const prods = await prisma.product.findMany({
      where: { id: { in: allProductIds } },
      select: { id: true, supplyPrice: true, sellerId: true, name: true, priceModel: true, commissionRate: true, middleAdminId: true },
    });
    for (const p of prods) {
      productInfoMap.set(p.id, {
        supplyPrice: p.supplyPrice != null ? Number(p.supplyPrice) : null,
        // A타입: 이 셀러가 직접 등록한 상품, B타입: 그 외(브랜드/관리자/파트너 등록)
        isSellerProduct: p.sellerId === sellerId,
        name: p.name,
        priceModel: String(p.priceModel),
        commissionRate: p.commissionRate != null ? Number(p.commissionRate) : null,
        ownerSellerId: p.sellerId ?? null,
        middleAdminId: p.middleAdminId ?? null,
      });
    }
  }

  // K 라이브 박스: 셀러 수수료는 결제한 상품 금액 기준 + 파트너 소속이면 파트너와 배분 (lib/partnerSplit.ts)
  const splitBook = PARTNER_SPLIT_ENABLED
    ? await loadSplitRateBook({ sellerIds: [sellerId], orderItemIds: rawOrders.flatMap((o) => o.items.map((i) => i.id)) })
    : null;
  const productOf = (id: string) => {
    const p = productInfoMap.get(id);
    return p ? { supplyPrice: p.supplyPrice, priceModel: p.priceModel, commissionRate: p.commissionRate, sellerId: p.ownerSellerId, middleAdminId: p.middleAdminId } : null;
  };

  const orders: SettlementOrder[] = [];
  let availableTotal = 0;
  let scheduledTotal = 0;
  let releasePendingTotal = 0;
  let cancelPendingTotal = 0;
  let totalGrossAmount = 0;
  let totalSupplyAmount = 0;
  let totalCommissionAmount = 0;

  for (const o of rawOrders) {
    if (!isSettleableOrder(o.paymentStatus, o.status)) continue;

    // 아이템별 정산 계산 — 상품 유형(Case 1/2A/2B)에 따라 셀러 정산액을 산정한다.
    let supplyAmount = 0; // 공급자 몫(셀러 정산에서 빠지는 금액, 표시용)
    let effBase = 0; // 셀러 정산 기준액(플랫폼 수수료 차감 전)
    let sellerSettle = 0; // 셀러 정산액(플랫폼 수수료 차감 후)
    let hasSellerProduct = false;
    let hasSupplyProduct = false;
    const productNames: string[] = [];
    const calcs: (ItemCalc | null)[] | null = splitBook
      ? calcOrderItems({ sellerId, totalAmount: o.totalAmount, discountAmount: o.discountAmount, finalAmount: o.finalAmount, shippingFee: (o as any).shippingFee, partialCancelAmount: (o as any).partialCancelAmount, items: o.items }, productOf, sellerRate, splitBook)
      : null;
    for (const [itemIndex, item] of o.items.entries()) {
      const live = productInfoMap.get(item.productId);

      // 주문 시점 스냅샷이 있으면 그것만으로 계산한다(요율 변경·상품 삭제에 영향받지 않음).
      // 스냅샷 도입(2026-07-12) 이전 주문만 live 값으로 폴백한다.
      const hasSnap = item.sellerFeeRateSnap != null && item.isSellerProductSnap != null;
      const info = hasSnap
        ? {
            supplyPrice: item.supplyPriceSnap != null ? Number(item.supplyPriceSnap) : null,
            isSellerProduct: item.isSellerProductSnap === true,
            priceModel: item.priceModelSnap ?? "SUPPLY",
            commissionRate:
              item.productCommissionRateSnap != null
                ? Number(item.productCommissionRateSnap)
                : null,
            // 셀러 일반상품(DirectProduct)은 Product 조회가 빗나가므로 주문 시점 상품명을 쓴다.
            name: live?.name ?? item.productName ?? "",
          }
        : live;
      if (!info) continue; // 스냅샷도 없고 상품도 삭제된 주문 — 기존 동작 유지(0원)

      // 수수료율도 스냅샷 우선. 주문마다 다를 수 있으므로 아이템 단위로 적용한다.
      const itemFeeMul = hasSnap
        ? feeMultiplier(Number(item.sellerFeeRateSnap))
        : sellerFeeMul;

      if (info.name && !productNames.includes(info.name)) productNames.push(info.name);
      const itemSale = Number(item.totalPrice); // 판매가 × 수량

      const calc = calcs?.[itemIndex];
      if (calc) {
        // K 라이브 박스 계산 — 셀러 몫(배분 뒤) − 셀러 수수료(결제 금액 기준). 배분 상품은 0원 하한(모자란 금액은 파트너 몫에서)
        if (calc.type === "direct") hasSellerProduct = true;
        else hasSupplyProduct = true;
        effBase += calc.sellerShare;
        sellerSettle += calc.sellerNet;
        supplyAmount += Math.max(0, itemSale - calc.sellerShare); // 셀러 몫이 아닌 금액(공급가·파트너 몫)
        continue;
      }

      if (info.isSellerProduct) {
        // Case 1 — 셀러 직접 등록 상품: 판매가 × (1 - sellerFeeRate × 1.1 / 100)
        hasSellerProduct = true;
        effBase += itemSale;
        sellerSettle += itemSale * itemFeeMul;
      } else if (info.priceModel === "COMMISSION" && info.commissionRate != null) {
        // Case 2B — 수수료(COMMISSION) 기반 셀러 신청 상품
        hasSupplyProduct = true;
        const sellerPortion = itemSale * (info.commissionRate / 100);
        effBase += sellerPortion;
        sellerSettle += sellerPortion * itemFeeMul;
        supplyAmount += itemSale - sellerPortion; // 공급자 몫(수수료 전)
      } else {
        // Case 2A — 공급가(SUPPLY) 기반 셀러 신청 상품
        hasSupplyProduct = true;
        const supply = (info.supplyPrice ?? 0) * item.quantity;
        const margin = Math.max(0, itemSale - supply);
        effBase += margin;
        sellerSettle += margin * itemFeeMul;
        supplyAmount += supply;
      }
    }

    // 아이템이 없는 주문(소셜 주문서 등 상품 매핑 없이 결제된 수기 주문)은
    // 공급가/커미션 산정이 불가능하므로 주문 결제액 전액을 셀러 정산 기준으로 삼는다.
    // (셀러 직접 등록 상품과 동일하게 플랫폼 수수료만 차감)
    // 요율은 주문 단위 스냅샷(Order.sellerFeeRateSnap) 우선 — 아이템이 없어 아이템 단위
    // 스냅샷을 쓸 수 없으므로, 이게 없으면 요율 변경 시 정산액이 소급 변동한다.
    if (o.items.length === 0) {
      hasSellerProduct = true;
      effBase = Number(o.finalAmount);
      const orderFeeMul =
        o.sellerFeeRateSnap != null ? feeMultiplier(Number(o.sellerFeeRateSnap)) : sellerFeeMul;
      sellerSettle = effBase * orderFeeMul;
    }

    const productType: SettlementOrder["productType"] =
      hasSellerProduct && hasSupplyProduct ? "mixed" : hasSellerProduct ? "seller" : "supply";

    const saleDate = o.paidAt ?? o.createdAt;
    const settlementDate = settleDate(saleDate);
    // 부분취소 누적 환불액 — 환불된 몫은 매출/정산에서 제외한다.
    const partialCancelAmount = Number((o as any).partialCancelAmount ?? 0);
    const gross = Number(o.finalAmount) - partialCancelAmount; // 표시용 판매금액(부분취소 차감 후)
    const effectiveAmount = round(effBase); // 수수료 산정 기준(셀러 몫)
    // 장바구니 할인(셀러 부담) — 플랫폼 수수료는 할인 전 기준으로 계산하고,
    // 수수료 차감 후 정산액에서 할인액을 그대로 뺀다 (마진 초과 시 0원 하한).
    // K 라이브 박스(배분 계산)는 부분취소를 상품별 금액에 비율로 이미 반영했다 → 장바구니 할인도 같은 비율, 환불액 차감은 하지 않음
    const splitMode = !!calcs && o.items.length > 0;
    const keep = splitMode ? keepRatio(o as any) : 1;
    const cartDiscountAmount = round(Number((o as any).cartDiscountAmount ?? 0) * keep);
    const settlementBeforeCartDiscount = round(sellerSettle);
    const commissionAmount = Math.max(0, effectiveAmount - settlementBeforeCartDiscount);
    // 부분취소분의 셀러 몫(수수료 차감 후)을 정산액에서 뺀다. 공급가 마진형 주문은
    // 환불분 원가 배분이 모호하므로 동일 규칙(환불액 × 셀러 수수료 잔여율)을 적용한다.
    const partialCancelFeeMul =
      o.sellerFeeRateSnap != null ? feeMultiplier(Number(o.sellerFeeRateSnap)) : sellerFeeMul;
    const partialCancelDeduct = splitMode ? 0 : round(partialCancelAmount * partialCancelFeeMul);
    const settlementAmount = Math.max(
      0,
      settlementBeforeCartDiscount - round(cartDiscountAmount) - partialCancelDeduct,
    );
    // 취소 전 미리보기 — 실제 정산과 같은 계산(남은 비율)으로 "환불 뒤 정산액"을 다시 낸 차이 (2026-12-03)
    // 예전 안내는 환불액 × (1 − 수수료)라, 공급가 상품·파트너 배분 주문에서 실제 차감보다 크게 보였다.
    let projectedPartialDeduction: number | undefined;
    if (preview && preview.orderId === o.id && preview.additionalRefund > 0) {
      const add = Math.round(preview.additionalRefund);
      if (splitMode && calcs) {
        const nextPc = partialCancelAmount + add;
        const calcs2 = calcOrderItems({ sellerId, totalAmount: o.totalAmount, discountAmount: o.discountAmount, finalAmount: o.finalAmount, shippingFee: (o as any).shippingFee, partialCancelAmount: nextPc, items: o.items }, productOf, sellerRate, splitBook);
        let nextSettle = sellerSettle;
        calcs.forEach((c, i) => {
          if (c) nextSettle += (calcs2[i]?.sellerNet ?? 0) - c.sellerNet;
        });
        const keep2 = keepRatio({ finalAmount: o.finalAmount, shippingFee: (o as any).shippingFee, partialCancelAmount: nextPc });
        const cart2 = round(Number((o as any).cartDiscountAmount ?? 0) * keep2);
        const next = Math.max(0, round(nextSettle) - cart2);
        projectedPartialDeduction = Math.max(0, settlementAmount - next);
      } else {
        projectedPartialDeduction = Math.min(settlementAmount, round(add * partialCancelFeeMul));
      }
    }
    // 결제취소 진행 중(요청/입금확인/승인 전) 주문은 취소가 확정되면 정산에서 빠지므로
    // 정산일이 도래했어도 출금 가능 금액에 포함하지 않는다. (docs/SETTLEMENT_ISSUES.md #5)
    // 취소 요청이 철회되면 cancelStatus 가 초기화되어 자동으로 다시 포함된다.
    // 예전에는 이 금액을 '정산 예정'에 섞어 넣어 셀러가 "판매도 없는데 정산 예정이 생겼다"고
    // 오해했다(2026-09-10 테스트샵 문의). 그래서 '취소 진행중'(cancelPendingTotal)으로 따로 센다.
    const cancelPending = ["REQUESTED", "DEPOSIT_CONFIRMED", "APPROVED"].includes(
      o.cancelStatus ?? "",
    );
    const available = !cancelPending && isSettlementReleased(settlementDate, now);
    const releasePending = !cancelPending && !available && isSettlementReleasePending(settlementDate, now);

    if (cancelPending) cancelPendingTotal += settlementAmount;
    else if (available) availableTotal += settlementAmount;
    else {
      scheduledTotal += settlementAmount;
      if (releasePending) releasePendingTotal += settlementAmount;
    }

    totalGrossAmount += gross;
    totalSupplyAmount += supplyAmount;
    totalCommissionAmount += commissionAmount;

    orders.push({
      orderId: o.id,
      orderNumber: o.orderNumber,
      saleDate: saleDate.toISOString(),
      settlementDate: settlementDate.toISOString(),
      settlementYmd: toYmd(settlementDate),
      saleYmd: toYmd(kstCalendarDay(saleDate)),
      grossAmount: gross,
      supplyAmount,
      effectiveAmount,
      commissionRate: vatCommissionRate,
      commissionAmount,
      settlementAmount,
      cartDiscountAmount,
      partialCancelAmount,
      projectedPartialDeduction,
      available,
      releasePending,
      cancelPending,
      productType,
      productNames,
    });
  }

  // ── 카드결제 주문서를 정산에 반영 ─────────────────────────────────────
  // K 라이브 박스 결제망으로 결제된 돈이므로 기존 주문과 똑같이 처리한다.
  //   정산액 = 결제금액 × (1 − 셀러 수수료율 × 1.1 / 100)
  // 상품이 없어 공급가·브랜드 정산·파트너 마진은 없다(전액이 셀러 몫).
  // 취소가 확정된 건은 애초에 목록에서 빠지고, 취소 처리를 기다리는 건은
  // 정산일이 지났어도 출금 가능 금액에 넣지 않는다(기존 주문과 같은 규칙).
  for (const line of buildCardOrderLines(shopOrders, sellerRate)) {
    const settlementDate = settleDate(line.saleDate);
    const available = !line.cancelPending && isSettlementReleased(settlementDate, now);
    const releasePending =
      !line.cancelPending && !available && isSettlementReleasePending(settlementDate, now);

    if (line.cancelPending) cancelPendingTotal += line.settlementAmount;
    else if (available) availableTotal += line.settlementAmount;
    else {
      scheduledTotal += line.settlementAmount;
      if (releasePending) releasePendingTotal += line.settlementAmount;
    }

    totalGrossAmount += line.grossAmount;
    totalCommissionAmount += line.commissionAmount;
    // 공급가는 없다 — totalSupplyAmount 는 건드리지 않는다.

    orders.push({
      orderId: line.id,
      orderNumber: line.title,
      saleDate: line.saleDate.toISOString(),
      settlementDate: settlementDate.toISOString(),
      settlementYmd: toYmd(settlementDate),
      saleYmd: toYmd(kstCalendarDay(line.saleDate)),
      grossAmount: line.grossAmount,
      supplyAmount: 0,
      effectiveAmount: line.grossAmount,
      commissionRate: vatCommissionRate,
      commissionAmount: line.commissionAmount,
      settlementAmount: line.settlementAmount,
      cartDiscountAmount: 0,
      partialCancelAmount: 0,
      available,
      releasePending,
      cancelPending: line.cancelPending,
      productType: "seller",
      productNames: ["카드결제 주문서"],
    });
  }

  // ── 파트너·에이전시 채널 출연 수수료 (2026-12-08, K 라이브 박스) ─────────────────
  // 채널 방송에 진행 셀러로 나온 주문: 채널 순이익 × 주문 당시 %. 다른 수입과 같은 정산 확정일 규칙으로 함께 지급한다.
  // 판매 금액은 채널 주인 몫이라 총 판매금액(totalGrossAmount)에는 넣지 않는다. 취소되면 빠지고 부분취소는 비율만큼 줄어든다.
  let appearanceTotal = 0;
  if (PARTNER_SPLIT_ENABLED) {
    try {
      const { appearanceFees, hostName } = await import("@/lib/liveChannel");
      const rows = [...(await appearanceFees({ appearSellerId: sellerId })).values()].filter((r) => r.fee > 0);
      const hostNames = new Map<string, string>();
      for (const r of rows) {
        const key = `${r.hostType}:${r.hostId}`;
        if (!hostNames.has(key)) hostNames.set(key, await hostName(r.hostType, r.hostId));
        const settlementDate = settleDate(r.saleAt);
        const available = !r.cancelPending && isSettlementReleased(settlementDate, now);
        const releasePending = !r.cancelPending && !available && isSettlementReleasePending(settlementDate, now);
        if (r.cancelPending) cancelPendingTotal += r.fee;
        else if (available) availableTotal += r.fee;
        else {
          scheduledTotal += r.fee;
          if (releasePending) releasePendingTotal += r.fee;
        }
        if (!r.cancelPending) appearanceTotal += r.fee;
        orders.push({
          orderId: `appear:${r.orderId}`,
          orderNumber: r.orderNumber,
          saleDate: r.saleAt.toISOString(),
          settlementDate: settlementDate.toISOString(),
          settlementYmd: toYmd(settlementDate),
          saleYmd: toYmd(kstCalendarDay(r.saleAt)),
          grossAmount: 0,
          supplyAmount: 0,
          effectiveAmount: r.net,
          commissionRate: 0,
          commissionAmount: 0,
          settlementAmount: r.fee,
          cartDiscountAmount: 0,
          partialCancelAmount: 0,
          available,
          releasePending,
          cancelPending: r.cancelPending,
          productType: "seller",
          productNames: [`파트너·에이전시 채널 출연 수수료 · ${hostNames.get(key)}`, ...r.names.slice(0, 2)],
          kind: "APPEARANCE",
          appearHost: hostNames.get(key),
          appearRate: r.rate,
        });
      }
    } catch (e) {
      console.error("[settlement] 채널 출연 수수료 집계 실패:", (e as Error)?.message ?? e);
    }
  }

  // 관리자 수기 조정(회원관리 수기 추가/차감, ManualSettlement recipientType=SELLER,
  // recipientId=셀러 userId) 합계를 확정 금액에 반영한다. 이걸 빼먹으면 관리자 화면
  // (adminSellers.ts)에서는 차감된 것으로 보이지만 셀러 정산/출금 가능 금액은 그대로라
  // 부분취소 등 수기 회수분을 셀러가 그대로 출금할 수 있다.
  let manualAdjustment = 0;
  try {
    const adjAgg = await (prisma as any).manualSettlement.aggregate({
      where: { recipientType: "SELLER", recipientId: profile?.userId ?? "" },
      _sum: { amount: true },
    });
    manualAdjustment = Number(adjAgg?._sum?.amount ?? 0);
  } catch {
    /* 클라이언트 미생성 등 — 조정 없음으로 간주 */
  }
  availableTotal += manualAdjustment;

  // 지급완료(PAID)된 출금 금액 — 이미 나간 돈
  const reservedAmount = payoutRows
    .filter((p) => p.status === "PAID")
    .reduce((sum, p) => sum + Number(p.amount), 0);

  // "출금 진행중"(요청/승인, 지급완료·반려 제외) 금액 — 아직 나가지 않았지만 예약된 돈.
  // 반려(REJECTED)되면 자동으로 다시 출금 가능 금액에 포함된다.
  const inProgressAmount = payoutRows
    .filter((p) => p.status === "REQUESTED" || p.status === "APPROVED")
    .reduce((sum, p) => sum + Number(p.amount), 0);

  // 출금 신청 가능 금액 = 정산 도래분 - 지급완료 - 진행중(이중 신청 방지)
  const withdrawableAmount = Math.max(0, availableTotal - reservedAmount - inProgressAmount);
  // 이미 지급된 금액이 정산 가능액을 초과한 경우 초과분 (부분취소 등으로 정산액이 줄어든 경우 발생)
  const carryOverDeficit = Math.max(0, reservedAmount + inProgressAmount - availableTotal);
  // 부족분은 정산 예정 금액에서 먼저 차감 (관리자 지급 검증과 같은 계산)
  const coverage = deficitCoverage({ availableTotal, scheduledTotal, reservedAmount, inProgressAmount });

  const payouts: PayoutSummary[] = payoutRows.map((p) => ({
    id: p.id,
    amount: Number(p.amount),
    netAmount: Number(p.netAmount),
    orderCount: p.orderCount,
    status: p.status,
    isBusiness: p.isBusiness,
    bankName: p.bankName,
    accountNumber: p.accountNumber,
    accountHolder: p.accountHolder,
    note: p.note,
    requestedAt: p.requestedAt.toISOString(),
    processedAt: p.processedAt ? p.processedAt.toISOString() : null,
  }));

  return {
    businessDays: settle.rule.mode === "BIZ_DAYS" ? settle.rule.value : businessDays,
    settleRuleText: ruleLabel(settle.rule),
    settleRuleOwn: settle.own,
    commissionRate: vatCommissionRate,
    orders,
    availableTotal,
    scheduledTotal,
    releasePendingTotal,
    cancelPendingTotal,
    totalGrossAmount,
    totalSupplyAmount,
    totalCommissionAmount,
    reservedAmount,
    inProgressAmount,
    manualAdjustment,
    withdrawableAmount,
    carryOverDeficit,
    deficitCoveredByScheduled: coverage.coveredByScheduled,
    scheduledNetTotal: coverage.scheduledNet,
    uncoveredDeficit: coverage.uncovered,
    payouts,
    // 계좌이체 주문서 — 위 정산 금액과 완전히 분리된 참고값이다.
    accountDepositTotal: accountDeposits.total,
    accountDepositCount: accountDeposits.count,
    appearanceTotal,
  };
}

// ───── 브랜드/파트너 정산 집계 (셀러 정산과 동일한 요약 구조, 공급가 기준, 수수료 차감) ─────
// 셀러 정산 UI(SellerSettlementClient)를 그대로 재사용할 수 있도록 SellerSettlementSummary 형태로 반환.
// 출금(payout)은 브랜드/파트너에 없으므로 payouts=[], withdrawable=availableTotal 로 채운다.
// K 라이브 박스 파트너 정산 주문 목록 — 파트너 직접 소싱 상품(원가 + 파트너 몫) + 소속 셀러가 판 K 라이브 박스 공급 상품(파트너 몫 + 추가 수수료)
// 정산 대상 주문(결제 완료·취소 아님)만. 주문 시점 기록(고정 이후)이 있으면 그 파트너·비율을 쓴다.
/** 파트너 정산 1건 상세 (2026-12-04) — share: 배분 몫(에이전시 떼기 전), agencyFee: 파트너 소속 에이전시 몫, shipping: 파트너가 받는 배송비 */
export type PartnerOrderShare = {
  gross: number;
  settle: number;
  order: { id: string; orderNumber: string; paidAt: Date | null; createdAt: Date };
  names: string[];
  /** 판 셀러(SellerProfile.id) */
  sellerId: string | null;
  share: number;
  agencyFee: number;
  agencyId: string | null;
  /** 에이전시 수수료 기준 금액(결제한 상품 금액 − 부분취소, 배송비 제외) — 에이전시 기록이 있는 주문만 */
  agencyBase: number;
  shipping: number;
  /** 2026-12-08 파트너 채널 방송 진행 셀러 출연 수수료(파트너 몫에서 뺀다) */
  appearFee?: number;
  appearSellerId?: string | null;
};

async function partnerSplitOrders(middleAdminId: string, fees: PlatformFees) {
  // 2026-12-08 파트너 채널 방송 주문은 진행 셀러 출연 수수료를 뺀 금액이 정산액 — 내역에서 알아볼 수 있게 이름 뒤에 붙인다
  return (await partnerOrderShares(middleAdminId, fees)).map(({ gross, settle, order, names, appearFee }) => ({
    gross,
    settle,
    order,
    names: appearFee ? [...names, `채널 방송 진행 셀러 출연 수수료 −${appearFee.toLocaleString("ko-KR")}원`] : names,
  }));
}

/**
 * K 라이브 박스 파트너 주문별 정산액.
 *  - 배분 몫(lib/partnerSplit) − 파트너 소속 에이전시 몫(판매가 × %, 파트너 몫까지만) + 파트너가 받는 배송비(파트너가 전부 보내는 주문, lib/partnerShip)
 *  - 에이전시 기록·배송비 규칙 표·설정이 없으면 예전과 같은 금액(배분 몫)만 나온다.
 */
export async function partnerOrderShares(middleAdminId: string, fees: PlatformFees): Promise<PartnerOrderShare[]> {
  const db = prisma as any;
  const [mySellers, myProducts, snapOrders] = await Promise.all([
    prisma.sellerProfile.findMany({ where: { middleAdminId }, select: { id: true } }),
    prisma.product.findMany({ where: { middleAdminId }, select: { id: true } }),
    db.kliveboxOrderItemSplit ? db.kliveboxOrderItemSplit.findMany({ where: { middleAdminId }, select: { orderId: true } }) : [],
  ]);
  const or: any[] = [{ items: { some: { recipientRole: "MIDDLE_ADMIN", recipientId: middleAdminId } } }];
  if (mySellers.length) or.push({ sellerId: { in: mySellers.map((s) => s.id) } });
  if (myProducts.length) or.push({ items: { some: { recipientRole: null, productId: { in: myProducts.map((p) => p.id) } } } });
  if (snapOrders.length) or.push({ id: { in: [...new Set(snapOrders.map((r: any) => r.orderId as string))] } });
  const orders = await prisma.order.findMany({
    where: { paymentStatus: "COMPLETED", status: { notIn: ["CANCELLED", "REFUNDED", "REFUND_REQUESTED"] }, OR: or },
    select: {
      id: true,
      orderNumber: true,
      paidAt: true,
      createdAt: true,
      sellerId: true,
      totalAmount: true,
      discountAmount: true,
      finalAmount: true,
      shippingFee: true,
      partialCancelAmount: true,
      seller: { select: { commissionRate: true, middleAdminId: true } },
      items: {
        select: {
          id: true,
          itemType: true,
          productId: true,
          productName: true,
          quantity: true,
          totalPrice: true,
          supplyPriceSnap: true,
          priceModelSnap: true,
          productCommissionRateSnap: true,
          sellerFeeRateSnap: true,
          isSellerProductSnap: true,
          recipientRole: true,
          recipientId: true,
        },
      },
    },
  });
  const pids = [...new Set(orders.flatMap((o) => o.items.map((i) => i.productId)))];
  const prods = pids.length
    ? await prisma.product.findMany({ where: { id: { in: pids } }, select: { id: true, supplyPrice: true, priceModel: true, commissionRate: true, sellerId: true, middleAdminId: true, brandId: true } })
    : [];
  const pm = new Map(prods.map((p) => [p.id, p]));
  const book = await loadSplitRateBook({
    middleAdminIds: [middleAdminId],
    sellerIds: orders.map((o) => o.sellerId),
    orderItemIds: orders.flatMap((o) => o.items.map((i) => i.id)),
  });
  // 2026-12-04 파트너 소속 에이전시 기록 · 파트너 배송비 시작 시각
  const [agencyRows, shipStart, appearRows] = await Promise.all([
    partnerAgencyOrdersFor(middleAdminId, "KLIVEBOX", orders.map((o) => o.id)),
    partnerShipStartAt(),
    // 2026-12-08 파트너 채널 방송 진행 셀러 출연 수수료
    import("@/lib/liveChannel").then((m) => m.appearanceFees({ hostType: "PARTNER", hostId: middleAdminId })),
  ]);
  const out: PartnerOrderShare[] = [];
  for (const o of orders) {
    const sellerRate = o.seller?.commissionRate != null ? Number(o.seller.commissionRate) : fees.sellerFeeRate;
    const calcs = calcOrderItems({ sellerId: o.sellerId, totalAmount: o.totalAmount, discountAmount: o.discountAmount, finalAmount: o.finalAmount, shippingFee: (o as any).shippingFee, partialCancelAmount: (o as any).partialCancelAmount, items: o.items }, (id) => pm.get(id) as any, sellerRate, book);
    let amount = 0;
    const names: string[] = [];
    o.items.forEach((it, i) => {
      const c = calcs[i];
      if (!c) return;
      let v = 0;
      if (c.partnerId === middleAdminId) v = c.partnerTotal;
      else if (!c.partnerId && sourcedPartnerOf(it, pm.get(it.productId) as any) === middleAdminId) v = c.supply; // 소속이 바뀐 옛 주문: 원가만
      if (v > 0) {
        amount += v;
        if (it.productName && !names.includes(it.productName)) names.push(it.productName);
      }
    });
    // 파트너 소속 에이전시 몫 — 판매가(결제한 상품 금액) × 주문 당시 %, 파트너 몫까지만
    const ag = agencyRows.get(o.id);
    const agencyFee = ag ? Math.min(Math.max(0, amount), partnerAgencyFee(mainOrderAgencyBase(o), ag.rate)) : 0;
    // 파트너가 전부 보내는 주문이면 구매자가 낸 배송비는 파트너 몫
    const shipper = partnerShipperOf({ paidAt: o.paidAt, createdAt: o.createdAt, sellerMiddleAdminId: o.seller?.middleAdminId ?? null }, shipStart);
    const shipping =
      shipper === middleAdminId && orderFullyShippedByPartner(o.items, (id) => pm.get(id) as any, middleAdminId, book.channelPartnerOf(o.sellerId) === middleAdminId ? o.sellerId : null)
        ? Math.round(Number((o as any).shippingFee ?? 0)) // 음수면 앞 주문에서 받은 배송비를 이 주문에서 돌려준 금액
        : 0;
    const ap = appearRows.get(o.id);
    const appearFee = ap ? Math.min(Math.max(0, amount - agencyFee), ap.fee) : 0;
    const settle = Math.max(0, amount - agencyFee - appearFee) + shipping;
    if (amount > 0 || shipping !== 0) {
      if (shipping !== 0 && !names.length) for (const it of o.items) if (it.productName && !names.includes(it.productName)) names.push(it.productName);
      out.push({
        gross: amount + shipping,
        settle,
        order: { id: o.id, orderNumber: o.orderNumber, paidAt: o.paidAt, createdAt: o.createdAt },
        names,
        sellerId: o.sellerId ?? null,
        share: amount,
        agencyFee,
        agencyId: ag?.agencyId ?? null,
        agencyBase: ag ? mainOrderAgencyBase(o) : 0,
        shipping,
        appearFee,
        appearSellerId: ap?.appearSellerId ?? null,
      });
    }
  }
  return out;
}

export async function getRecipientSettlementSummary(opts: {
  role: "BRAND" | "MIDDLE_ADMIN";
  recipientId: string;
  fees: PlatformFees;
  settleDays: number;
}): Promise<SellerSettlementSummary> {
  const now = new Date();
  // 2026-12-04 K 라이브 박스 파트너: 회원별 정산 확정일(개별 값 우선, 없으면 일괄 값). 브랜드·K 라이브 박스는 기존 영업일 그대로
  const partnerSettle =
    PARTNER_SPLIT_ENABLED && opts.role === "MIDDLE_ADMIN"
      ? await resolveSettleRule("PARTNER", opts.recipientId)
      : null;
  const recipientSettleDate = (d: Date) => (partnerSettle ? settleDateOf(d, partnerSettle.rule) : getKstSettlementDate(d, opts.settleDays));
  const productWhere =
    opts.role === "BRAND"
      ? { brandId: opts.recipientId, middleAdminId: null }
      : { middleAdminId: opts.recipientId };

  // K 라이브 박스 파트너는 배분 계산(partnerSplitOrders)을 쓴다 — 수수료를 떼지 않음
  const useSplit = PARTNER_SPLIT_ENABLED && opts.role === "MIDDLE_ADMIN";
  // 공급자 플랫폼 수수료율(%) — 브랜드/파트너 역할에 따라 결정, 부가세 포함 실효율 차감
  const supplierFeeRate = opts.role === "BRAND" ? opts.fees.brandFeeRate : opts.fees.middleAdminFeeRate;
  const vatSupplierRate = withVatRate(supplierFeeRate);
  const supplierFeeMul = feeMultiplier(supplierFeeRate);

  const products = await prisma.product.findMany({
    where: productWhere,
    select: { id: true, supplyPrice: true, name: true, priceModel: true, commissionRate: true },
  });
  const productMap = new Map(
    products.map((p) => [
      p.id,
      {
        supply: p.supplyPrice != null ? Number(p.supplyPrice) : 0,
        name: p.name,
        priceModel: String(p.priceModel),
        commissionRate: p.commissionRate != null ? Number(p.commissionRate) : null,
      },
    ]),
  );

  const orders: SettlementOrder[] = [];
  let availableTotal = 0;
  let scheduledTotal = 0;
  let releasePendingTotal = 0;

  {
    // 스냅샷이 있는 주문은 recipientRole/recipientId 로 직접 찾는다 — 이후 상품 소유자가
    // 바뀌어도 과거 주문의 정산 귀속이 흔들리지 않는다.
    // 스냅샷 이전 주문(recipientRole=null)만 현재 상품 소유 관계로 폴백한다.
    const items = await prisma.orderItem.findMany({
      where: {
        order: { paymentStatus: "COMPLETED", status: { notIn: ["CANCELLED", "REFUNDED", "REFUND_REQUESTED"] } },
        OR: [
          { recipientRole: opts.role, recipientId: opts.recipientId },
          ...(products.length > 0
            ? [{ recipientRole: null, productId: { in: products.map((p) => p.id) } }]
            : []),
        ],
      },
      select: {
        productId: true,
        quantity: true,
        totalPrice: true,
        productName: true,
        supplyPriceSnap: true,
        priceModelSnap: true,
        productCommissionRateSnap: true,
        supplierFeeRateSnap: true,
        recipientRole: true,
        order: { select: { id: true, orderNumber: true, paidAt: true, createdAt: true } },
      },
    });

    // 주문 단위로 공급자 정산 기준액 합산 + 상품명 수집
    // - SUPPLY(공급가) 상품: 공급가 × 수량
    // - COMMISSION(수수료) 상품: 판매가 × (1 - 셀러 커미션율/100) = 공급자 몫
    const byOrder = new Map<
      string,
      { gross: number; settle: number; order: (typeof items)[number]["order"]; names: string[] }
    >();
    for (const it of items) {
      const hasSnap = it.recipientRole != null;
      const live = productMap.get(it.productId);
      const info = hasSnap
        ? {
            supply: it.supplyPriceSnap != null ? Number(it.supplyPriceSnap) : 0,
            name: it.productName,
            priceModel: it.priceModelSnap ?? "SUPPLY",
            commissionRate:
              it.productCommissionRateSnap != null ? Number(it.productCommissionRateSnap) : null,
          }
        : live;
      if (!info) continue;

      // 공급자 수수료율도 스냅샷 우선
      const itemFeeMul =
        hasSnap && it.supplierFeeRateSnap != null
          ? feeMultiplier(Number(it.supplierFeeRateSnap))
          : supplierFeeMul;

      const itemSale = Number(it.totalPrice);
      const base =
        info.priceModel === "COMMISSION" && info.commissionRate != null
          ? itemSale * (1 - info.commissionRate / 100)
          : info.supply * it.quantity;
      const ex = byOrder.get(it.order.id);
      if (ex) {
        ex.gross += base;
        ex.settle += base * itemFeeMul;
        if (info.name && !ex.names.includes(info.name)) ex.names.push(info.name);
      } else {
        byOrder.set(it.order.id, {
          gross: base,
          settle: base * itemFeeMul,
          order: it.order,
          names: info.name ? [info.name] : [],
        });
      }
    }

    // K 라이브 박스 파트너: 위 '공급가 × (1 − 수수료)' 대신 원가(직접 소싱) + 파트너 몫 + K 라이브 박스 추가 수수료로 다시 계산 (lib/partnerSplit.ts)
    if (useSplit) {
      byOrder.clear();
      for (const e of await partnerSplitOrders(opts.recipientId, opts.fees)) byOrder.set(e.order.id, e);
    }

    for (const { gross: grossRaw, settle: settleRaw, order: o, names } of byOrder.values()) {
      const saleDate = o.paidAt ?? o.createdAt;
      const settlementDate = recipientSettleDate(saleDate);
      const gross = round(grossRaw); // 공급자 정산 기준액(공급가/커미션 기준)
      // 공급자 정산액 = 공급가 × (1 - supplierFeeRate × 1.1 / 100)
      const settlementAmount = round(settleRaw);
      const commissionAmount = Math.max(0, gross - settlementAmount);
      // 브랜드·파트너도 정산일 낮 12시(KST)에 정산 가능으로 넘어간다 (안내 문구는 셀러만)
      const available = isSettlementReleased(settlementDate, now);
      const releasePending = !available && isSettlementReleasePending(settlementDate, now);
      if (available) availableTotal += settlementAmount;
      else {
        scheduledTotal += settlementAmount;
        if (releasePending) releasePendingTotal += settlementAmount;
      }
      orders.push({
        orderId: o.id,
        orderNumber: o.orderNumber,
        saleDate: saleDate.toISOString(),
        settlementDate: settlementDate.toISOString(),
        settlementYmd: toYmd(settlementDate),
        saleYmd: toYmd(kstCalendarDay(saleDate)),
        grossAmount: gross,
        supplyAmount: gross, // 브랜드/파트너 정산은 공급가 기준 = grossAmount
        effectiveAmount: gross, // 수수료 산정 기준(공급가)
        commissionRate: useSplit ? 0 : vatSupplierRate,
        commissionAmount,
        settlementAmount,
        cartDiscountAmount: 0, // 장바구니 할인은 셀러 부담 — 공급자 정산에는 영향 없음
        available,
        releasePending,
        cancelPending: false,
        productType: "supply",
        productNames: names,
      });
    }
  }

  orders.sort((a, b) => new Date(b.saleDate).getTime() - new Date(a.saleDate).getTime());

  const totalSupplyAmount = orders.reduce((s, o) => s + o.supplyAmount, 0);
  const totalCommissionAmount = orders.reduce((s, o) => s + o.commissionAmount, 0);

  // ── 이미 지급한 공급자 정산 차감 (이중 지급 방지) ──
  // 셀러는 PayoutRequest 로 지급분을 차감하지만 브랜드/파트너는 그 장치가 없어
  // 지급해도 "정산 가능액"이 그대로 남아 같은 금액을 반복 지급할 수 있었다.
  // 지급 기록: 브랜드=BrandSettlement, 파트너(공급분)=MiddleManagerSettlement.
  // (파트너의 영업 커미션(MiddleAdminCommission)은 별개 재원이라 여기서 차감하지 않는다)
  const paid = await getSupplierPaidAmounts(opts.role, opts.recipientId);
  const withdrawableAmount = Math.max(0, availableTotal - paid.reserved - paid.inProgress);

  return {
    businessDays: partnerSettle && partnerSettle.rule.mode === "BIZ_DAYS" ? partnerSettle.rule.value : opts.settleDays,
    ...(partnerSettle ? { settleRuleText: ruleLabel(partnerSettle.rule), settleRuleOwn: partnerSettle.own } : {}),
    commissionRate: useSplit ? 0 : vatSupplierRate,
    orders,
    availableTotal,
    scheduledTotal,
    releasePendingTotal,
    // 브랜드/파트너 정산은 취소 확정 주문만 제외하고 취소 진행 중 구분이 없다.
    cancelPendingTotal: 0,
    totalGrossAmount: totalSupplyAmount,
    totalSupplyAmount,
    totalCommissionAmount,
    reservedAmount: paid.reserved,
    inProgressAmount: paid.inProgress,
    // 브랜드/파트너 수기 정산은 getSupplierPaidAmounts(지급 기록)로 관리되므로 여기선 0
    manualAdjustment: 0,
    withdrawableAmount,
    carryOverDeficit: Math.max(0, paid.reserved + paid.inProgress - availableTotal),
    // 브랜드·파트너 지급 검증은 기존 그대로(withdrawableAmount) — 표시용으로만 같은 계산을 채운다.
    ...(() => {
      const c = deficitCoverage({
        availableTotal,
        scheduledTotal,
        reservedAmount: paid.reserved,
        inProgressAmount: paid.inProgress,
      });
      return {
        deficitCoveredByScheduled: c.coveredByScheduled,
        scheduledNetTotal: c.scheduledNet,
        uncoveredDeficit: c.uncovered,
      };
    })(),
    payouts: [],
    // 브랜드·파트너는 셀러샵 주문서와 무관하다 (주문서는 셀러에게만 귀속).
    accountDepositTotal: 0,
    accountDepositCount: 0,
  };
}

// 공급자(브랜드/파트너)에게 이미 나갔거나 예약된 정산 금액.
// reserved   = 지급 완료된 금액
// inProgress = 정산 레코드는 생성됐으나 아직 지급 전인 금액
export async function getSupplierPaidAmounts(
  role: "BRAND" | "MIDDLE_ADMIN",
  recipientId: string,
  db: Pick<typeof prisma, "brandSettlement" | "middleManagerSettlement"> = prisma,
): Promise<{ reserved: number; inProgress: number }> {
  if (role === "BRAND") {
    const rows = await db.brandSettlement.findMany({
      where: { brandId: recipientId },
      select: { settlementAmount: true, totalSupply: true, isPaid: true },
    });
    // settlementAmount(수수료 차감 후 실지급액)가 기준. 이 컬럼 도입 이전 레코드는
    // totalSupply(수수료 차감 전)밖에 없으므로 차선책으로 그 값을 쓴다(과소 차감보다 안전).
    const amountOf = (r: (typeof rows)[number]) =>
      r.settlementAmount != null ? Number(r.settlementAmount) : Number(r.totalSupply);
    return {
      reserved: rows.filter((r) => r.isPaid).reduce((s, r) => s + amountOf(r), 0),
      inProgress: rows.filter((r) => !r.isPaid).reduce((s, r) => s + amountOf(r), 0),
    };
  }

  const rows = await db.middleManagerSettlement.findMany({
    where: { middleAdminId: recipientId },
    select: { totalAmount: true, status: true },
  });
  return {
    reserved: rows
      .filter((r) => r.status === "PAID")
      .reduce((s, r) => s + Number(r.totalAmount), 0),
    inProgress: rows
      .filter((r) => r.status !== "PAID" && r.status !== "REJECTED")
      .reduce((s, r) => s + Number(r.totalAmount), 0),
  };
}

// ───── 파트너 정산 집계 (상품 단위, 공급가 기준, 읽기 전용) ─────
export interface MiddleSettlementLine {
  orderId: string;
  orderNumber: string;
  orderDate: string; // 주문(결제)일 ISO
  productName: string;
  brandName: string;
  supplyPrice: number; // 공급가(단가)
  quantity: number;
  amount: number; // 정산 예정액 = 공급가 × 수량
  settlementYmd: string; // 정산 예정일 YYYY-MM-DD
  available: boolean; // 정산일 도래 여부
}
