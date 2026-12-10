// 플랫폼(K 라이브 박스) 수익 집계.
//
// 이전 구현(admin/revenue/page.tsx)은 다음 세 가지가 틀려서 수익을 과대 계상했다:
//  1. 결제액 전액(finalAmount)에 요율을 곱함 → 공급가(브랜드/파트너 몫)까지 플랫폼
//     수수료 기준에 포함시킴. 실제 수수료 기준은 "각 수취인의 몫"이다.
//  2. 전역 sellerFeeRate 만 사용 → 셀러별 개별 요율을 무시.
//  3. take: 500 → 주문이 500건을 넘으면 합계 자체가 틀림.
//
// 여기서는 settlement.ts 와 완전히 동일한 규칙(스냅샷 우선)으로 계산해,
// 셀러/공급자 정산액과 플랫폼 수익의 합이 결제액과 정확히 맞아떨어지게 한다.
//   결제액 = 셀러 정산액 + 공급자 정산액 + 플랫폼 수수료
//
// prisma 를 사용하므로 서버에서만 호출할 것.

import { prisma } from "@/lib/prisma";
import { commissionTotalsByOrder } from "@/lib/commissionRules";
import { getPlatformFees, type PlatformFees } from "@/lib/settlement";
import {
  cardOrderCommissionAmount,
  cardOrderCommissionRate,
  cardOrderNetAmount,
  orderNetAmount,
} from "@/lib/shopOrderSettlement";
import { calcOrderItems, loadSplitRateBook, PARTNER_SPLIT_ENABLED } from "@/lib/partnerSplit";
import { cardFeeOf, DEFAULT_CARD_RATE } from "@/lib/cardFee";
import { izbeauRateResolver } from "@/lib/feeSettings";
import { brandMallSplit } from "@/lib/mall/brandSplit";
import { agencyBaseOfItem, getAgencyDefaults, MALL_SALES, testOrderIds } from "@/lib/agency";


// PG 수수료율(%) — 부가세 포함 실효율 (2.6% + 0.26%). 플랫폼이 실제로 부담하는 비용.
export const PG_FEE_RATE = DEFAULT_CARD_RATE;

// 수수료율(%) → 부가세 포함 실효 수수료율. 예: 5% → 5.5%
const vatFee = (rate: number) => (rate * 1.1) / 100;

export interface RevenueRow {
  orderId: string;
  orderNumber: string;
  sellerName: string;
  finalAmount: number;
  sellerFee: number; // 셀러에게서 받은 플랫폼 수수료
  supplierFee: number; // 브랜드/파트너에게서 받은 플랫폼 수수료
  platformFee: number; // sellerFee + supplierFee
  marginRevenue: number; // 관리자 마진(adminMargin × 수량)
  middleCommission?: number; // 중간관리자 영업 마진(플랫폼 부담)
  partnerCommission?: number; // 총판 커미션(플랫폼 부담)
  // K 라이브 박스: 본사(공급 사업자) 몫 — 2026-11-28
  izbeauFee?: number; // 본사 → K 라이브 박스 수수료(K 라이브 박스 수익)
  izbeauSupply?: number; // 본사 공급가 합계
  izbeauBonus?: number; // 본사가 파트너에게 주는 추가 수수료
  agencyFee?: number; // 본사가 에이전시에게 주는 수수료
  izbeauSettle?: number; // 본사 정산액 = 공급가 − K 라이브 박스 수수료 − 추가 수수료 − 에이전시 수수료
  createdAt: string;
}

/** K 라이브 박스: 본사 몫 요약(K 라이브 박스·본사는 다른 사업자) */
export interface IzbeauSummary {
  rate: number; // 본사 → K 라이브 박스 수수료율 %(기본값 — 카테고리별로 다를 수 있음)
  mallRate: number; // K 브랜드몰 판매분 율 %
  supply: number; // 본사 공급가 합계(부분취소 반영)
  fee: number; // 본사 → K 라이브 박스 수수료(K 라이브 박스 판매분)
  bonus: number; // 파트너 추가 수수료(본사 부담)
  agencyFee: number; // 에이전시 수수료(본사 부담, K 라이브 박스 판매분)
  agencyBase: "SALE" | "SUPPLY";
  settle: number; // 본사 정산액(K 라이브 박스 판매분)
  // K 브랜드몰 판매분 — fee 는 K 라이브 박스 수익(K 라이브 박스가 낸 적립금을 뺀 값). 나머지는 2026-11-30 추가
  mall: {
    sales: number;
    fee: number;
    agencyFee: number;
    orderCount: number;
    shipping?: number;
    cardFee?: number; // 카드 결제 수수료(상품 + 배송비)
    netBase?: number; // 배분 기준(판매금액 − 카드 결제 수수료)
    izbeauFee?: number; // 본사 → K 라이브 박스 수수료
    reward?: number; // 셀러 적립금(크루 포인트 포함)
    rewardBySellerda?: number; // 그중 K 라이브 박스가 낸 몫
    partnerFee?: number; // 파트너 K 브랜드몰 수수료
    izbeauSettle?: number; // 본사 정산
    cardRate?: number;
    rewardPayer?: "IZBEAU" | "SELLERDA";
  };
}

export interface PlatformRevenue {
  rows: RevenueRow[];
  rowsTruncated: boolean; // 표시용 행을 잘랐는지 (합계는 항상 전체 기준)
  orderCount: number;
  totalSales: number; // 총 결제액(GMV)
  totalSellerFee: number;
  totalSupplierFee: number;
  totalPlatformFee: number; // 수수료 수익 (부가세 포함)
  totalMarginRevenue: number; // 상품 마진 수익
  totalPgFee: number; // PG 수수료(비용)
  estimatedPgOrders: number; // 카드율 기록 이전 주문 수
  totalMiddleCommission: number; // 중간관리자 영업 마진(플랫폼 부담, 취소·부분취소 반영)
  totalPartnerCommission: number; // 총판 커미션(플랫폼 부담, 취소·부분취소 반영)
  netRevenue: number; // 순수익 = 수수료 + 마진 − PG − 중간관리자 마진 − 총판 커미션
  izbeau?: IzbeauSummary; // K 라이브 박스에서만
}

const MAX_ROWS = 1000; // 표시용 상한. 합계는 전체 주문으로 계산한다.

export async function getPlatformRevenue(opts: {
  dateFilter?: object;
  fees?: PlatformFees;
}): Promise<PlatformRevenue> {
  const fees = opts.fees ?? (await getPlatformFees());

  // take 제한 없음 — 합계가 틀리면 안 되므로 전 주문을 집계한다.
  const orders = await prisma.order.findMany({
    where: {
      paymentStatus: "COMPLETED",
      status: { notIn: ["CANCELLED", "REFUNDED", "REFUND_REQUESTED"] },
      ...(opts.dateFilter ?? {}),
    },
    select: {
      id: true,
      orderNumber: true,
      finalAmount: true,
      totalAmount: true,
      discountAmount: true,
      partialCancelAmount: true,
      shippingFee: true,
      createdAt: true,
      sellerId: true,
      cardRateSnap: true,
      agencyIdSnap: true, agencyRateSnap: true, agencyBaseSnap: true,
      sellerFeeRateSnap: true,
      seller: { select: { shopName: true, commissionRate: true } },
      items: {
        select: {
          id: true,
          productId: true,
          quantity: true,
          totalPrice: true,
          supplyPriceSnap: true,
          priceModelSnap: true,
          productCommissionRateSnap: true,
          sellerFeeRateSnap: true,
          supplierFeeRateSnap: true,
          isSellerProductSnap: true,
          recipientRole: true,
          recipientId: true,
        },
      },
    },
    orderBy: { createdAt: "desc" },
  });

  // 스냅샷이 없는 과거 주문(폴백용) + 관리자 마진용 상품 정보
  const productIds = [...new Set(orders.flatMap((o) => o.items.map((i) => i.productId)))];
  const products = productIds.length
    ? await prisma.product.findMany({
        where: { id: { in: productIds } },
        select: {
          id: true,
          adminMargin: true,
          supplyPrice: true,
          priceModel: true,
          commissionRate: true,
          sellerId: true,
          middleAdminId: true,
          categoryId: true,
        },
      })
    : [];
  const pmap = new Map(products.map((p) => [p.id, p]));
  // K 라이브 박스: 셀러 수수료(결제 금액 기준)·파트너 배분·추가 수수료 (lib/partnerSplit.ts)
  const splitBook = PARTNER_SPLIT_ENABLED
    ? await loadSplitRateBook({ sellerIds: orders.map((o) => o.sellerId), orderItemIds: orders.flatMap((o) => o.items.map((i) => i.id)) })
    : null;
  const bonusByOrder = new Map<string, number>(); // 파트너 추가 수수료 — K 라이브 박스에서는 본사 부담(플랫폼 순수익에서 빼지 않음)
  // K 라이브 박스: 본사 수수료율·셀러별 소속 에이전시
  const izRes = PARTNER_SPLIT_ENABLED ? await izbeauRateResolver() : null;
  const izRateOf = (pid: string) => (izRes ? izRes.rateOfCategory(pmap.get(pid)?.categoryId) : 0);
  const izRate = izRes?.mallRate ?? 0; // 몰(K 브랜드몰) 판매분 율
  const agBook = PARTNER_SPLIT_ENABLED ? await getAgencyDefaults() : null;
  const iz = { supply: 0, fee: 0, bonus: 0, agencyFee: 0 };

  const rows: RevenueRow[] = [];
  let totalSales = 0;
  let totalPgFee = 0;
  let estimatedPgOrders = 0;
  const addPgFee = (amount: number, rate: unknown) => {
    if (amount <= 0) return;
    if (rate == null) estimatedPgOrders++;
    totalPgFee += cardFeeOf(amount, rate ?? PG_FEE_RATE);
  };
  let totalSellerFee = 0;
  let totalSupplierFee = 0;
  let totalMarginRevenue = 0;

  for (const o of orders) {
    // 판매금액(GMV)·PG 수수료 기준 = 부분취소 누적액 차감 후 실결제액 (카드 주문서와 동일).
    // 수수료 산정 기준(sellerBase 등)은 정산(settlement.ts)과 같이 취소 전 결제액을 유지한다.
    const finalAmount = orderNetAmount(o);
    addPgFee(finalAmount, o.cardRateSnap);
    const paidAmount = Number(o.finalAmount);
    // 셀러 요율: 주문 스냅샷 > 셀러 프로필 > 전역
    const orderSellerRate =
      o.sellerFeeRateSnap != null
        ? Number(o.sellerFeeRateSnap)
        : o.seller?.commissionRate != null
          ? Number(o.seller.commissionRate)
          : fees.sellerFeeRate;

    let sellerBase = 0; // 셀러 몫 (셀러 수수료 부과 기준)
    let sellerFee = 0;
    let supplierFee = 0;
    let marginRevenue = 0;
    let oIzFee = 0;
    let oIzSupply = 0;
    let oIzBonus = 0;
    let oAgBase = 0;
    const calcs = splitBook
      ? calcOrderItems({ sellerId: o.sellerId, totalAmount: o.totalAmount, discountAmount: o.discountAmount, finalAmount: o.finalAmount, shippingFee: o.shippingFee, partialCancelAmount: o.partialCancelAmount, items: o.items }, (id) => pmap.get(id) as any, orderSellerRate, splitBook, izRateOf)
      : null;

    for (const [itemIndex, it] of o.items.entries()) {
      const live = pmap.get(it.productId);
      const hasSnap = it.sellerFeeRateSnap != null && it.isSellerProductSnap != null;

      const supplyPrice = hasSnap
        ? it.supplyPriceSnap != null
          ? Number(it.supplyPriceSnap)
          : null
        : live?.supplyPrice != null
          ? Number(live.supplyPrice)
          : null;
      const priceModel = hasSnap ? (it.priceModelSnap ?? "SUPPLY") : String(live?.priceModel ?? "SUPPLY");
      const prodCommRate = hasSnap
        ? it.productCommissionRateSnap != null
          ? Number(it.productCommissionRateSnap)
          : null
        : live?.commissionRate != null
          ? Number(live.commissionRate)
          : null;
      const isSellerProduct = hasSnap
        ? it.isSellerProductSnap === true
        : live?.sellerId === o.sellerId;
      const sellerRate = hasSnap ? Number(it.sellerFeeRateSnap) : orderSellerRate;
      const supplierRate = hasSnap
        ? it.supplierFeeRateSnap != null
          ? Number(it.supplierFeeRateSnap)
          : fees.brandFeeRate
        : live?.middleAdminId
          ? fees.middleAdminFeeRate
          : fees.brandFeeRate;

      if (!hasSnap && !live) continue; // 스냅샷도 상품도 없음 → settlement.ts 와 동일하게 0원 처리

      const itemSale = Number(it.totalPrice);

      // settlement.ts 와 동일한 3분기: 셀러 몫과 공급자 몫을 나눈다.
      let sBase: number;
      let supBase: number;
      if (isSellerProduct) {
        sBase = itemSale; // Case 1 — 셀러 직접 등록: 전액이 셀러 몫
        supBase = 0;
      } else if (priceModel === "COMMISSION" && prodCommRate != null) {
        sBase = itemSale * (prodCommRate / 100); // Case 2B
        supBase = itemSale - sBase;
      } else {
        const supply = (supplyPrice ?? 0) * it.quantity; // Case 2A
        sBase = Math.max(0, itemSale - supply);
        supBase = supply;
      }

      const calc = calcs?.[itemIndex];
      if (calc) {
        // 셀러가 낸 수수료(셀러 몫이 모자라면 파트너 몫에서 채운 만큼까지만 들어옴)
        sellerBase += calc.sellerShare;
        sellerFee += calc.fee - (calc.shortfall - calc.shortfallFromPartner);
        // 파트너 직접 소싱 상품은 공급자 수수료 없음(원가 그대로 지급).
        // 본사 공급 상품은 '공급자 수수료' 대신 본사가 결제한 상품 금액의 N%를 K 라이브 박스에 낸다(2026-11-28)
        if (calc.izbeau) {
          oIzFee += calc.izbeauFee;
          oIzSupply += calc.supply;
          oIzBonus += calc.bonus;
          if (o.agencyIdSnap) oAgBase += agencyBaseOfItem(calc, o.agencyBaseSnap === "SUPPLY" ? "SUPPLY" : "SALE");
        } else if (calc.kind !== "SOURCED") supplierFee += supBase * vatFee(supplierRate);
        if (calc.bonus > 0 && !calc.izbeau) bonusByOrder.set(o.id, (bonusByOrder.get(o.id) ?? 0) + calc.bonus);
        marginRevenue += Number(live?.adminMargin ?? 0) * it.quantity;
        continue;
      }

      sellerBase += sBase;
      sellerFee += sBase * vatFee(sellerRate);
      supplierFee += supBase * vatFee(supplierRate);

      // 관리자 마진 — 수수료와 별개 수익원
      marginRevenue += Number(live?.adminMargin ?? 0) * it.quantity;
    }

    // 아이템 없는 주문(수기/소셜 주문서): 결제액 전액이 셀러 몫
    if (o.items.length === 0) {
      sellerBase = paidAmount;
      sellerFee = paidAmount * vatFee(orderSellerRate);
    }

    const sFee = Math.round(sellerFee);
    const supFee = Math.round(supplierFee);
    const oAgFee = Math.round(oAgBase * Number(o.agencyRateSnap ?? 0) / 100);
    iz.supply += oIzSupply;
    iz.fee += oIzFee;
    iz.bonus += oIzBonus;
    iz.agencyFee += oAgFee;

    totalSales += finalAmount;
    totalSellerFee += sFee;
    totalSupplierFee += supFee;
    totalMarginRevenue += marginRevenue;

    if (rows.length < MAX_ROWS) {
      rows.push({
        orderId: o.id,
        orderNumber: o.orderNumber,
        sellerName: o.seller?.shopName ?? "-",
        finalAmount,
        sellerFee: sFee,
        supplierFee: supFee,
        platformFee: sFee + supFee + oIzFee,
        marginRevenue,
        ...(PARTNER_SPLIT_ENABLED
          ? { izbeauFee: oIzFee, izbeauSupply: oIzSupply, izbeauBonus: oIzBonus, agencyFee: oAgFee, izbeauSettle: oIzSupply - oIzFee - oIzBonus - oAgFee }
          : {}),
        createdAt: o.createdAt.toISOString(),
      });
    }
  }

  // ── 카드결제 주문서(SocialOrder) 매출 합산 ──────────────────────────────
  // 취소 확정(cancelStatus="COMPLETED") 건은 제외한다.
  // 상품 없음 → 공급자 정산·관리자 마진 없음. 결제액 전액이 셀러 몫.
  const socialOrders = await prisma.socialOrder.findMany({
    where: {
      paymentStatus: "PAID",
      orderType: "CARD",
      ...(opts.dateFilter ?? {}),
      // cancelStatus가 NULL(미취소)이거나 COMPLETED가 아닌 경우 포함
      // MySQL에서 NULL != 'COMPLETED'는 NULL(false)이므로 OR IS NULL 명시 필요
      // top-level OR 대신 AND 안에 래핑하여 Prisma 쿼리 빌더 충돌 방지
      AND: [
        {
          OR: [
            { cancelStatus: null },
            { NOT: { cancelStatus: "COMPLETED" } },
          ],
        },
      ],
    },
    select: {
      id: true,
      title: true,
      amount: true,
      partialCancelledAmount: true,
      settlementRateSnapshot: true, cardRateSnap: true,
      paidAt: true,
      createdAt: true,
      sellerId: true,
    },
    orderBy: { createdAt: "desc" },
  }).catch((e) => {
    console.error("[revenue] socialOrders 조회 오류:", (e as Error)?.message ?? String(e));
    return [];
  });

  // SocialOrder.sellerId → SellerProfile 일괄 조회 (shopName, commissionRate)
  const soSellerIds = [...new Set(socialOrders.map((so) => so.sellerId))];
  const soSellerProfiles = soSellerIds.length
    ? await prisma.sellerProfile.findMany({
        where: { id: { in: soSellerIds } },
        select: { id: true, shopName: true, commissionRate: true },
      })
    : [];
  const soSellerMap = new Map(soSellerProfiles.map((s) => [s.id, s]));

  for (const so of socialOrders) {
    // ★ 셀러 정산(buildCardOrderLines)과 같은 기준 — 부분취소 누적액 차감, 결제 시점 요율 스냅샷 우선.
    //   전에는 결제액 전액 + 셀러 현재 요율로 계산해 /admin/settlements 의 총매출(부분취소 차감)과
    //   같은 화면의 플랫폼 수익이 서로 다른 매출을 기준으로 삼았다.
    const amount = cardOrderNetAmount(so);
    addPgFee(amount, so.cardRateSnap);
    if (amount <= 0) continue;
    const sellerProfile = soSellerMap.get(so.sellerId);
    const sellerRate = cardOrderCommissionRate(
      so,
      sellerProfile?.commissionRate != null ? Number(sellerProfile.commissionRate) : fees.sellerFeeRate,
    );
    // 정산액과 수수료의 합이 결제액과 정확히 맞도록 정산 쪽 공식을 그대로 쓴다.
    const sFee = cardOrderCommissionAmount(amount, sellerRate);

    totalSales += amount;
    totalSellerFee += sFee;
    // 공급자 수수료·관리자 마진 없음

    if (rows.length < MAX_ROWS) {
      rows.push({
        orderId: so.id,
        orderNumber: so.title ?? so.id,
        sellerName: sellerProfile?.shopName ?? "-",
        finalAmount: amount,
        sellerFee: sFee,
        supplierFee: 0,
        platformFee: sFee,
        marginRevenue: 0,
        createdAt: (so.paidAt ?? so.createdAt ?? new Date()).toISOString(),
      });
    }
  }

  // K 라이브 박스: K 브랜드몰(몰) 판매분 — 카드 결제 수수료를 뺀 금액에서 본사가 나눈다(2026-11-30)
  //   K 라이브 박스 수익 = 배분 기준 × 본사 수수료율 (셀러 적립금을 K 라이브 박스가 내도록 바꾼 주문은 그만큼 뺀다)
  //   에이전시·파트너 수수료, 셀러 적립금(기본)은 본사 부담 → 본사 정산에서 빠진다
  const mall: IzbeauSummary["mall"] = { sales: 0, fee: 0, agencyFee: 0, orderCount: 0 };
  if (PARTNER_SPLIT_ENABLED) {
    try {
      const range = (opts.dateFilter as { createdAt?: object } | undefined)?.createdAt;
      const sp = await brandMallSplit(prisma, range, { fallbackIzbeauRate: izRate });
      Object.assign(mall, {
        sales: sp.sales,
        fee: sp.sellerdaRevenue,
        agencyFee: sp.agencyFee,
        orderCount: sp.orderCount,
        shipping: sp.shipping,
        cardFee: sp.cardFee,
        netBase: sp.netBase,
        izbeauFee: sp.izbeauFee,
        reward: sp.reward,
        rewardBySellerda: sp.rewardBySellerda,
        partnerFee: sp.partnerFee,
        izbeauSettle: sp.izbeauSettle,
        cardRate: sp.rateNow.card,
        rewardPayer: sp.rateNow.rewardPayer,
      });
    } catch (e) {
      console.error("[revenue] K 브랜드몰 판매분 집계 오류:", (e as Error)?.message);
    }
  }

  const totalPlatformFee = totalSellerFee + totalSupplierFee + iz.fee + mall.fee;

  // 플랫폼 몫에서 나가는 커미션 (중간관리자 영업 마진 · 총판 커미션) — 셀러샵 주문서는 대상 아님
  const commissionMap = await commissionTotalsByOrder(prisma, orders.map((o) => o.id));
  let totalMiddleCommission = 0;
  let totalPartnerCommission = 0;
  for (const v of commissionMap.values()) {
    totalMiddleCommission += v.middle;
    totalPartnerCommission += v.partner;
  }
  // 파트너 추가 수수료 — K 라이브 박스에서는 본사가 내므로 여기 들어오지 않는다(본사 공급이 아닌 예외만)
  for (const b of bonusByOrder.values()) totalMiddleCommission += b;
  totalMiddleCommission = Math.round(totalMiddleCommission);
  totalPartnerCommission = Math.round(totalPartnerCommission);
  for (const r of rows) {
    const v = commissionMap.get(r.orderId);
    const bonus = bonusByOrder.get(r.orderId) ?? 0;
    if (v || bonus) {
      r.middleCommission = Math.round((v?.middle ?? 0) + bonus);
      r.partnerCommission = Math.round(v?.partner ?? 0);
    }
  }

  return {
    rows,
    rowsTruncated: orders.length + socialOrders.length > MAX_ROWS,
    orderCount: orders.length + socialOrders.length,
    totalSales,
    totalSellerFee,
    totalSupplierFee,
    totalPlatformFee,
    totalMarginRevenue,
    totalPgFee,
    estimatedPgOrders,
    totalMiddleCommission,
    totalPartnerCommission,
    netRevenue: totalPlatformFee + totalMarginRevenue - totalPgFee - totalMiddleCommission - totalPartnerCommission,
    ...(PARTNER_SPLIT_ENABLED
      ? {
          izbeau: {
            rate: izRes ? izRes.rateOfCategory(null) : 0,
            mallRate: izRate,
            supply: iz.supply,
            fee: iz.fee,
            bonus: iz.bonus,
            agencyFee: iz.agencyFee,
            agencyBase: agBook?.sellerdaBase ?? "SALE",
            settle: iz.supply - iz.fee - iz.bonus - iz.agencyFee,
            mall,
          },
        }
      : {}),
  };
}
