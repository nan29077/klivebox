// 주문 상세보기용 "정산 수수료 안내" 계산 서버 유틸.
// - lib/settlement.ts 의 정산 규칙(상품 유형별 Case 1/2A/2B, 부가세 포함 수수료 차감)을
//   주문 1건 단위로 재구성해, 상세 모달/펼침 영역에 표시할 display 구조를 생성한다.
// - 역할별 관점(viewpoint):
//   · SELLER   — 셀러 정산 기준 (아이템별 Case 1/2A/2B)
//   · SUPPLIER — 브랜드/파트너 공급 정산 기준 (본인 공급 상품만)
//   · ADMIN    — 전체 수익 구조 (셀러/공급자/플랫폼)
// prisma 를 사용하므로 서버 컴포넌트 / route handler 에서만 사용하세요.

import { commissionTotalsByOrder } from "@/lib/commissionRules";
import { prisma } from "@/lib/prisma";
import { getPlatformFees, PlatformFees } from "@/lib/settlement";
import { withVatRate } from "@/lib/utils";
import { BONUS_BASE_LABEL, calcOrderItems, loadSplitRateBook, PARTNER_SPLIT_ENABLED, type ItemCalc } from "@/lib/partnerSplit";
import { AGENCY_BASE_LABEL, agencyBaseOfItem, type AgencyBase } from "@/lib/agency";
import { izbeauRateResolver } from "@/lib/feeSettings";

/** 이 주문 셀러의 소속 에이전시(본사가 수수료를 냄) */
type OrderAgency = { rate: number; base: AgencyBase } | null;

export type FeeTone = "default" | "fee" | "settle" | "muted";

export interface OrderFeeLine {
  label: string;
  value: string;
  tone?: FeeTone;
  strong?: boolean;
}

export interface OrderFeeItemCard {
  title: string;
  option?: string | null;
  typeLabel: string;
  lines: OrderFeeLine[];
}

export type FeeStatusTone = "scheduled" | "pending" | "excluded";

export interface OrderFeeInfo {
  viewpointLabel: string;
  items: OrderFeeItemCard[];
  summary: OrderFeeLine[];
  statusLabel: string;
  statusTone: FeeStatusTone;
}

// ───── 입력 타입 ─────
export interface FeeOrderItemInput {
  productId: string;
  quantity: number;
  totalPrice: number; // 판매가 × 수량
  productName: string;
  variantName?: string | null;
}
export interface FeeOrderInput {
  id: string;
  status: string;
  paymentStatus: string;
  items: FeeOrderItemInput[];
}
export interface BuildOrderFeeOpts {
  viewpoint: "SELLER" | "SUPPLIER" | "ADMIN";
  orders: FeeOrderInput[];
  contextSellerId?: string; // SELLER 관점: 직접등록 판정 기준 셀러
  supplierBrandId?: string; // SUPPLIER 관점: 브랜드 공급자
  supplierMiddleId?: string; // SUPPLIER 관점: 파트너 공급자
}

// ───── 포맷 헬퍼 ─────
const won = (n: number) => `${Math.round(n).toLocaleString("ko-KR")}원`;
const pct = (n: number) => `${Number.isInteger(n) ? n : Number(n.toFixed(2))}%`;
const roundW = (n: number) => Math.round(n);
const feeRateLabel = (rate: number) => `${pct(rate)} (부가세 포함 ${pct(withVatRate(rate))})`;

const TYPE_LABEL: Record<ItemType, string> = {
  direct: "직접등록",
  supply: "공급가 기반",
  commission: "수수료 기반",
};

// ───── 상품 정보 ─────
interface ProdInfo {
  sellerId: string | null;
  brandId: string | null;
  middleAdminId: string | null;
  priceModel: string;
  supplyPrice: number | null;
  commissionRate: number | null;
}

type ItemType = "direct" | "supply" | "commission";

interface ItemEcon {
  type: ItemType;
  sale: number;
  supply: number; // 공급가 합계 (supply)
  sellerMargin: number; // supply
  commissionRate: number | null; // commission
  sellerPortion: number; // commission
  sellerSettle: number;
  sellerFeeAmount: number;
  sellerFeeRate: number;
  supplierBase: number; // 공급자 정산 기준액
  supplierSettle: number;
  supplierFeeAmount: number;
  supplierFeeRate: number;
  platformRevenue: number; // 판매가 - 셀러정산 - 공급자정산
  calc?: ItemCalc; // K 라이브 박스 계산(결제 금액 기준 수수료·파트너 배분) — 있을 때만
  agencyFee?: number; // K 라이브 박스: 본사가 에이전시에게 주는 수수료
  agencyRate?: number;
  agencyBase?: AgencyBase;
}

// 상품 유형 판정 — sellerId 가 있으면(그리고 관점 셀러 소유면) 직접등록
function classify(info: ProdInfo, contextSellerId?: string): ItemType {
  if (info.sellerId && (!contextSellerId || info.sellerId === contextSellerId)) return "direct";
  if (info.priceModel === "COMMISSION" && info.commissionRate != null) return "commission";
  return "supply";
}

function computeEcon(
  item: FeeOrderItemInput,
  info: ProdInfo,
  fees: PlatformFees,
  contextSellerId?: string,
  calc?: ItemCalc | null,
  agency: OrderAgency = null,
  agencyFee = 0,
): ItemEcon {
  if (calc) return econFromCalc(calc, info, fees, agency, agencyFee);
  const sale = Number(item.totalPrice);
  const sellerFeeRate = fees.sellerFeeRate;
  const sellerMul = 1 - (sellerFeeRate * 1.1) / 100;
  const supplierFeeRate = info.middleAdminId ? fees.middleAdminFeeRate : fees.brandFeeRate;
  const supplierMul = 1 - (supplierFeeRate * 1.1) / 100;
  const type = classify(info, contextSellerId);

  let supply = 0;
  let sellerMargin = 0;
  let sellerPortion = 0;
  let commissionRate: number | null = null;
  let sellerBase = 0;
  let supplierBase = 0;

  if (type === "direct") {
    sellerBase = sale;
  } else if (type === "commission") {
    commissionRate = info.commissionRate!;
    sellerPortion = roundW(sale * (commissionRate / 100));
    sellerBase = sellerPortion;
    supplierBase = sale - sellerPortion;
  } else {
    supply = (info.supplyPrice ?? 0) * item.quantity;
    sellerMargin = Math.max(0, sale - supply);
    sellerBase = sellerMargin;
    supplierBase = supply;
  }

  const sellerSettle = roundW(sellerBase * sellerMul);
  const sellerFeeAmount = sellerBase - sellerSettle;
  const supplierSettle = roundW(supplierBase * supplierMul);
  const supplierFeeAmount = supplierBase - supplierSettle;
  const platformRevenue = sellerFeeAmount + supplierFeeAmount;

  return {
    type,
    sale,
    supply,
    sellerMargin,
    commissionRate,
    sellerPortion,
    sellerSettle,
    sellerFeeAmount,
    sellerFeeRate,
    supplierBase,
    supplierSettle,
    supplierFeeAmount,
    supplierFeeRate,
    platformRevenue,
  };
}

// K 라이브 박스 계산 결과 → 화면용 숫자 (lib/partnerSplit.ts)
function econFromCalc(c: ItemCalc, info: ProdInfo, fees: PlatformFees, agency: OrderAgency, agencyFee: number): ItemEcon {
  if (c.izbeau) {
    // K 라이브 박스·본사는 다른 사업자(2026-11-28): 본사가 K 라이브 박스에 결제한 상품 금액의 N%를 내고,
    // 파트너 추가 수수료·에이전시 수수료도 본사가 낸다(K 라이브 박스가 대신 지급 → 본사 정산에서 뺌)
    const sellerFeeAmount = c.fee - (c.shortfall - c.shortfallFromPartner);
    return {
      type: c.type,
      sale: c.sale,
      supply: c.supply,
      sellerMargin: c.pool,
      commissionRate: c.type === "commission" ? info.commissionRate : null,
      sellerPortion: c.pool,
      sellerSettle: c.sellerNet,
      sellerFeeAmount,
      sellerFeeRate: c.feeRate,
      supplierBase: c.supply,
      supplierSettle: c.supply - c.izbeauFee - c.bonus - agencyFee,
      supplierFeeAmount: c.izbeauFee,
      supplierFeeRate: c.izbeauRate,
      platformRevenue: sellerFeeAmount + c.izbeauFee,
      calc: c,
      agencyFee,
      agencyRate: agency?.rate ?? 0,
      agencyBase: agency?.base ?? "SALE",
    };
  }
  const supplierFeeRate = c.kind === "SOURCED" ? 0 : info.middleAdminId ? fees.middleAdminFeeRate : fees.brandFeeRate;
  // 공급자: 파트너 직접 소싱이면 원가 + 파트너 몫 + 추가 수수료(=partnerTotal), 그 밖에는 공급가 × (1 − 공급자 수수료)
  const supplierBase = c.kind === "SOURCED" ? c.partnerTotal : c.type === "direct" ? 0 : c.supply;
  const supplierSettle = c.kind === "SOURCED" ? c.partnerTotal : roundW(c.supply * (1 - (supplierFeeRate * 1.1) / 100));
  const supplierFeeAmount = c.kind === "SOURCED" ? 0 : c.supply - supplierSettle;
  const sellerFeeAmount = c.fee - (c.shortfall - c.shortfallFromPartner);
  return {
    type: c.type,
    sale: c.sale,
    supply: c.supply,
    sellerMargin: c.pool,
    commissionRate: c.type === "commission" ? info.commissionRate : null,
    sellerPortion: c.pool,
    sellerSettle: c.sellerNet,
    sellerFeeAmount,
    sellerFeeRate: c.feeRate,
    supplierBase,
    supplierSettle,
    supplierFeeAmount,
    supplierFeeRate,
    platformRevenue: sellerFeeAmount + supplierFeeAmount - c.bonus,
    calc: c,
  };
}

// ───── 정산 상태 표시 ─────
function statusOf(order: FeeOrderInput): { label: string; tone: FeeStatusTone } {
  const excluded = ["CANCELLED", "REFUNDED", "REFUND_REQUESTED"].includes(order.status);
  const settleable = order.paymentStatus === "COMPLETED" && !excluded;
  if (!settleable) {
    if (excluded) return { label: "정산 대상 아님 (취소·환불)", tone: "excluded" };
    return { label: "결제 완료 후 정산 대상", tone: "pending" };
  }
  if (order.status === "CONFIRMED") return { label: "정산 예정 (구매확정 완료)", tone: "scheduled" };
  return { label: "구매확정 후 정산 확정", tone: "pending" };
}

// SUPPLIER 관점에서 이 상품이 본인 공급 상품인지 판정
function supplierIncludes(info: ProdInfo, opts: BuildOrderFeeOpts): boolean {
  if (opts.viewpoint !== "SUPPLIER") return true;
  if (opts.supplierMiddleId) return info.middleAdminId === opts.supplierMiddleId;
  if (opts.supplierBrandId) return info.brandId === opts.supplierBrandId && info.middleAdminId == null;
  return false;
}

function buildOne(
  o: FeeOrderInput,
  pmap: Map<string, ProdInfo>,
  fees: PlatformFees,
  opts: BuildOrderFeeOpts,
  commission?: { middle: number; partner: number },
  calcOf?: (item: FeeOrderItemInput) => ItemCalc | null,
  agency: OrderAgency = null,
): OrderFeeInfo | null {
  const st = statusOf(o);
  const cards: OrderFeeItemCard[] = [];
  let sumSellerSettle = 0;
  let sumSupplierSettle = 0;
  let sumPlatform = 0;
  let supplierCount = 0;
  let agencyBaseTotal = 0;

  for (const item of o.items) {
    const pi = pmap.get(item.productId);
    if (!pi) continue;
    const calc = calcOf ? calcOf(item) : null;
    // 파트너 관점: K 라이브 박스 계산이 있으면 '이 파트너에게 배분된 상품'만(직접 소싱 + 소속 셀러가 판 K 라이브 박스 공급 상품)
    if (calc && opts.viewpoint === "SUPPLIER" && opts.supplierMiddleId) {
      if (calc.partnerId !== opts.supplierMiddleId) continue;
    } else if (!supplierIncludes(pi, opts)) continue;
    // 주문 합계를 원 단위로 반올림하고 그 차액을 각 상품에 배분한다.
    let agencyFee = 0;
    if (calc?.izbeau && agency) {
      const before = Math.round(agencyBaseTotal * agency.rate / 100);
      agencyBaseTotal += agencyBaseOfItem(calc, agency.base);
      agencyFee = Math.round(agencyBaseTotal * agency.rate / 100) - before;
    }
    const e = computeEcon(item, pi, fees, opts.contextSellerId, calc, agency, agencyFee);

    const brandView = opts.viewpoint === "SUPPLIER" && !!opts.supplierBrandId;
    const lines: OrderFeeLine[] = brandView ? [] : [{ label: "판매가", value: won(e.sale) }];

    if (e.calc && opts.viewpoint !== "ADMIN") {
      const c = e.calc;
      if (!brandView && c.payBase !== c.sale) lines.push({ label: "결제한 상품 금액 (할인 뒤)", value: won(c.payBase) });
      if (c.type === "supply") lines.push({ label: c.kind === "SOURCED" ? "공급가 (파트너 원가)" : "공급가", value: won(c.supply), tone: "muted" });
      else if (c.type === "commission") lines.push({ label: "공급자 몫", value: won(c.supply), tone: "muted" });
      if (c.kind && !brandView) {
        lines.push({ label: "나눌 금액", value: won(c.pool) });
        lines.push({ label: `파트너 몫 (${pct(c.partnerRate)})`, value: won(c.partnerShare + c.shortfallFromPartner) });
      }
      if (opts.viewpoint === "SELLER") {
        lines.push({ label: c.kind ? `내 몫 (${pct(100 - c.partnerRate)})` : "셀러 몫", value: won(c.sellerShare) });
        lines.push({ label: "플랫폼 수수료율 (결제 금액 기준)", value: feeRateLabel(c.feeRate) });
        lines.push({ label: "플랫폼 수수료", value: `-${won(c.fee)}`, tone: "fee" });
        if (c.shortfall > 0) lines.push({ label: "내 몫보다 많은 수수료 (파트너 몫에서 부담)", value: won(c.shortfall), tone: "muted" });
        lines.push({ label: "셀러 정산 예정액", value: won(e.sellerSettle), tone: "settle", strong: true });
      } else {
        if (c.shortfallFromPartner > 0) lines.push({ label: "셀러 수수료 부족분 (파트너 몫에서)", value: `-${won(c.shortfallFromPartner)}`, tone: "fee" });
        if (c.bonus > 0 || c.kind === "SUPPLIED") lines.push({ label: `본사 추가 수수료 (${pct(c.bonusRate)}, ${BONUS_BASE_LABEL[c.bonusBase]})`, value: won(c.bonus) });
        lines.push({ label: c.kind === "SOURCED" ? "파트너 정산 예정액 (원가 + 파트너 몫)" : "파트너 정산 예정액 (파트너 몫 + 추가 수수료)", value: won(c.partnerTotal), tone: "settle", strong: true });
      }
    } else if (opts.viewpoint === "SELLER") {
      if (e.type === "supply") {
        lines.push({ label: "공급가", value: won(e.supply) });
        lines.push({ label: "셀러 마진 (판매가 − 공급가)", value: won(e.sellerMargin) });
      } else if (e.type === "commission") {
        lines.push({ label: "커미션율", value: pct(e.commissionRate!) });
        lines.push({ label: "셀러 몫 (판매가 × 커미션율)", value: won(e.sellerPortion) });
      }
      lines.push({ label: "플랫폼 수수료율", value: feeRateLabel(e.sellerFeeRate) });
      lines.push({ label: "플랫폼 수수료", value: `-${won(e.sellerFeeAmount)}`, tone: "fee" });
      lines.push({ label: "셀러 정산 예정액", value: won(e.sellerSettle), tone: "settle", strong: true });
    } else if (opts.viewpoint === "SUPPLIER") {
      if (e.type === "commission") {
        lines.push({ label: "커미션율 (셀러 몫)", value: pct(e.commissionRate!) });
        lines.push({ label: "공급자 정산 기준액", value: won(e.supplierBase) });
      } else {
        lines.push({ label: "공급가", value: won(e.supplierBase) });
      }
      lines.push({ label: "공급자 플랫폼 수수료율", value: feeRateLabel(e.supplierFeeRate) });
      lines.push({ label: "공급자 플랫폼 수수료", value: `-${won(e.supplierFeeAmount)}`, tone: "fee" });
      lines.push({ label: "공급자 정산 예정액", value: won(e.supplierSettle), tone: "settle", strong: true });
    } else {
      // ADMIN
      if (e.calc?.kind) lines.push({ label: `배분 (파트너 ${pct(e.calc.partnerRate)} · 셀러 ${pct(100 - e.calc.partnerRate)})`, value: won(e.calc.pool) });
      lines.push({ label: "셀러 정산액", value: won(e.sellerSettle) });
      if (e.calc?.izbeau) {
        // K 라이브 박스·본사는 다른 사업자 — 본사 몫을 따로 보여 준다
        const c = e.calc;
        if (c.kind === "SUPPLIED") lines.push({ label: "파트너 정산액 (몫 + 본사 추가 수수료)", value: won(c.partnerTotal) });
        lines.push({ label: "본사 공급가", value: won(c.supply), tone: "muted" });
        lines.push({ label: `본사 → K 라이브 박스 수수료 (${pct(c.izbeauRate)}, 결제 금액 기준)`, value: `-${won(c.izbeauFee)}`, tone: "fee" });
        if (c.bonus > 0) lines.push({ label: `본사 → 파트너 추가 수수료 (${pct(c.bonusRate)})`, value: `-${won(c.bonus)}`, tone: "fee" });
        if (e.agencyFee) lines.push({ label: `본사 → 에이전시 수수료 (${pct(e.agencyRate ?? 0)}, ${AGENCY_BASE_LABEL[e.agencyBase ?? "SALE"]})`, value: `-${won(e.agencyFee)}`, tone: "fee" });
        lines.push({ label: "본사 정산액", value: won(e.supplierSettle) });
        lines.push({ label: "K 라이브 박스 수익 (셀러 수수료 + 본사 수수료)", value: won(e.platformRevenue), tone: "settle", strong: true });
        cards.push({
          title: item.productName,
          option: item.variantName ?? null,
          typeLabel: c.kind === "SUPPLIED" ? `본사 공급 · 파트너 배분` : "본사 공급",
          lines,
        });
        sumSellerSettle += e.sellerSettle;
        sumSupplierSettle += e.supplierSettle;
        sumPlatform += e.platformRevenue;
        supplierCount++;
        continue;
      }
      if (e.calc?.kind === "SUPPLIED") {
        lines.push({ label: "공급자 정산액", value: won(e.supplierSettle) });
        lines.push({ label: "파트너 정산액 (몫 + 추가 수수료)", value: won(e.calc.partnerTotal) });
      } else if (e.calc?.kind === "SOURCED") lines.push({ label: "파트너 정산액 (원가 + 몫)", value: won(e.calc.partnerTotal) });
      else if (e.supplierBase > 0) lines.push({ label: "공급자 정산액", value: won(e.supplierSettle) });
      lines.push({ label: "플랫폼 수익", value: won(e.platformRevenue), tone: "settle", strong: true });
    }

    cards.push({
      title: item.productName,
      option: item.variantName ?? null,
      typeLabel: e.calc?.kind === "SOURCED" ? "파트너 직접 소싱" : e.calc?.kind === "SUPPLIED" ? `${TYPE_LABEL[e.type]} · 파트너 배분` : TYPE_LABEL[e.type],
      lines,
    });

    sumSellerSettle += e.sellerSettle;
    sumSupplierSettle += e.calc && opts.viewpoint === "SUPPLIER" && opts.supplierMiddleId ? e.calc.partnerTotal : e.supplierSettle;
    sumPlatform += e.platformRevenue;
    if (e.supplierBase > 0) supplierCount++;
  }

  if (cards.length === 0) return null;

  let viewpointLabel: string;
  let summary: OrderFeeLine[];
  if (opts.viewpoint === "SELLER") {
    viewpointLabel = PARTNER_SPLIT_ENABLED
      ? "셀러 정산 기준 · 플랫폼 수수료(부가세 포함, 결제한 상품 금액 기준) 차감"
      : "셀러 정산 기준 · 플랫폼 수수료(부가세 포함) 차감";
    summary = [
      { label: "셀러 정산 예정액 합계", value: won(sumSellerSettle), tone: "settle", strong: true },
    ];
  } else if (opts.viewpoint === "SUPPLIER") {
    viewpointLabel = opts.supplierMiddleId
      ? PARTNER_SPLIT_ENABLED
        ? "파트너 정산 기준 · 원가·파트너 몫·본사 추가 수수료"
        : "파트너 공급 정산 기준 · 공급가 기준"
      : "브랜드 공급 정산 기준 · 공급가 기준";
    summary = [
      { label: "공급자 정산 예정액 합계", value: won(sumSupplierSettle), tone: "settle", strong: true },
    ];
  } else {
    viewpointLabel = PARTNER_SPLIT_ENABLED ? "전체 수익 구조 · 셀러 / 파트너 / 본사 / K 라이브 박스" : "전체 수익 구조 · 셀러 / 공급자 / 플랫폼";
    summary = [
      { label: "셀러 정산액 합계", value: won(sumSellerSettle) },
      ...(supplierCount > 0
        ? [{ label: PARTNER_SPLIT_ENABLED ? "본사·공급자 정산액 합계" : "공급자 정산액 합계", value: won(sumSupplierSettle) } as OrderFeeLine]
        : []),
      { label: PARTNER_SPLIT_ENABLED ? "K 라이브 박스 수익 합계" : "플랫폼 수익 합계", value: won(sumPlatform), tone: commission ? undefined : "settle", strong: !commission },
      ...(commission
        ? ([
            ...(commission.middle !== 0
              ? [{ label: "파트너 마진 (플랫폼 부담)", value: `-${won(commission.middle)}`, tone: "fee" }]
              : []),
            ...(commission.partner !== 0
              ? [{ label: "총판 커미션 (플랫폼 부담)", value: `-${won(commission.partner)}`, tone: "fee" }]
              : []),
            {
              label: "플랫폼 순수익",
              value: won(sumPlatform - commission.middle - commission.partner),
              tone: "settle",
              strong: true,
            },
          ] as OrderFeeLine[])
        : []),
    ];
  }

  return {
    viewpointLabel,
    items: cards,
    summary,
    statusLabel: st.label,
    statusTone: st.tone,
  };
}

// 주문 목록 → 주문별 수수료 안내 map. 관점에 해당 상품이 없으면 해당 주문은 제외된다.
export async function buildOrderFeeInfoMap(
  opts: BuildOrderFeeOpts,
): Promise<Record<string, OrderFeeInfo>> {
  const { orders } = opts;
  if (!orders.length) return {};

  const fees = await getPlatformFees();
  const ids = [...new Set(orders.flatMap((o) => o.items.map((i) => i.productId)))];
  const prods = ids.length
    ? await prisma.product.findMany({
        where: { id: { in: ids } },
        select: {
          id: true,
          sellerId: true,
          brandId: true,
          middleAdminId: true,
          priceModel: true,
          supplyPrice: true,
          commissionRate: true,
        },
      })
    : [];

  const pmap = new Map<string, ProdInfo>();
  for (const p of prods) {
    pmap.set(p.id, {
      sellerId: p.sellerId,
      brandId: p.brandId,
      middleAdminId: p.middleAdminId,
      priceModel: String(p.priceModel),
      supplyPrice: p.supplyPrice != null ? Number(p.supplyPrice) : null,
      commissionRate: p.commissionRate != null ? Number(p.commissionRate) : null,
    });
  }

  // 관리자 관점: 중간관리자 마진·총판 커미션을 빼서 플랫폼 순수익까지 보여준다
  const commissionMap =
    opts.viewpoint === "ADMIN"
      ? await commissionTotalsByOrder(prisma, orders.map((o) => o.id)).catch(() => new Map())
      : null;

  // K 라이브 박스: 주문의 셀러·할인·주문상품 기록을 한 번에 읽어 계산한다 (lib/partnerSplit.ts)
  let calcsByOrder: Map<string, { productId: string; calc: ItemCalc | null }[]> | null = null;
  const agencies = new Map<string, { rate: number; base: AgencyBase }>();
  if (PARTNER_SPLIT_ENABLED) {
    try {
      const rows = await prisma.order.findMany({
        where: { id: { in: orders.map((o) => o.id) } },
        select: {
          id: true,
          sellerId: true,
          agencyIdSnap: true, agencyRateSnap: true, agencyBaseSnap: true,
          totalAmount: true,
          discountAmount: true,
          finalAmount: true,
          shippingFee: true,
          partialCancelAmount: true,
          seller: { select: { commissionRate: true } },
          items: { select: { id: true, productId: true, quantity: true, totalPrice: true, supplyPriceSnap: true, priceModelSnap: true, productCommissionRateSnap: true, sellerFeeRateSnap: true, isSellerProductSnap: true, recipientRole: true, recipientId: true } },
        },
      });
      const allPids = [...new Set(rows.flatMap((r) => r.items.map((i) => i.productId)))];
      const more = allPids.filter((id) => !pmap.has(id));
      const extra = more.length
        ? await prisma.product.findMany({ where: { id: { in: more } }, select: { id: true, sellerId: true, middleAdminId: true, priceModel: true, supplyPrice: true, commissionRate: true } })
        : [];
      // 본사 → K 라이브 박스 수수료율(카테고리별) — 상품 카테고리를 한 번에 읽는다
      const catRows = allPids.length ? await prisma.product.findMany({ where: { id: { in: allPids } }, select: { id: true, categoryId: true } }) : [];
      const catOf = new Map(catRows.map((p) => [p.id, p.categoryId]));
      const izRes = await izbeauRateResolver();
      const izRateOf = (pid: string) => izRes.rateOfCategory(catOf.get(pid));
      const prodOf = (id: string) => pmap.get(id) ?? (extra.find((p) => p.id === id) as any) ?? null;
      const book = await loadSplitRateBook({ sellerIds: rows.map((r) => r.sellerId), orderItemIds: rows.flatMap((r) => r.items.map((i) => i.id)) });
      calcsByOrder = new Map();
      for (const r of rows) {
        if (opts.viewpoint === "ADMIN" && r.agencyIdSnap) agencies.set(r.id, { rate: Number(r.agencyRateSnap), base: r.agencyBaseSnap === "SUPPLY" ? "SUPPLY" : "SALE" });
        const rate = r.seller?.commissionRate != null ? Number(r.seller.commissionRate) : fees.sellerFeeRate;
        const calcs = calcOrderItems({ sellerId: r.sellerId, totalAmount: r.totalAmount, discountAmount: r.discountAmount, finalAmount: r.finalAmount, shippingFee: r.shippingFee, partialCancelAmount: r.partialCancelAmount, items: r.items }, prodOf, rate, book, izRateOf);
        calcsByOrder.set(r.id, r.items.map((it, i) => ({ productId: it.productId, calc: calcs[i] })));
      }
    } catch (e) {
      console.error("[orderFee] K 라이브 박스 계산 읽기 실패:", (e as Error)?.message);
      calcsByOrder = null;
    }
  }

  const out: Record<string, OrderFeeInfo> = {};
  for (const o of orders) {
    const cm = commissionMap?.get(o.id);
    let calcOf: ((item: FeeOrderItemInput) => ItemCalc | null) | undefined;
    const list = calcsByOrder?.get(o.id);
    if (list) {
      const used = new Set<number>();
      calcOf = (item) => {
        // 같은 상품이 여러 줄일 수 있어 아직 안 쓴 주문상품부터 맞춘다
        const idx = list.findIndex((x, i) => !used.has(i) && x.productId === item.productId);
        if (idx < 0) return null;
        used.add(idx);
        return list[idx].calc;
      };
    }
    const info = buildOne(o, pmap, fees, opts, cm && (cm.middle !== 0 || cm.partner !== 0) ? cm : undefined, calcOf, agencies.get(o.id) ?? null);
    if (info) out[o.id] = info;
  }
  return out;
}
