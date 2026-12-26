import "server-only";
// 방송 특가 — 서버 계산. 상품 상세·결제 화면·주문 API·방송 화면 데이터가 모두 여기 한 곳의 규칙을 쓴다.
// 조회가 실패하거나 조건이 맞지 않으면 null(= 평소 가격). 이 파일 때문에 주문·화면이 멈추는 일은 없어야 한다.
import { channelPrices } from "@/lib/klivebox/prices";
import { lowestMemberUnitPrice } from "@/lib/mall/pricing";
import { loadMallRates } from "@/lib/mall/core";
import { rateExtremes } from "@/lib/mall/livePrice";
import { prisma } from "@/lib/prisma";
import { getPlatformFees } from "@/lib/settlement";
import {
  checkLivePrice,
  livePriceWindowOpen,
  upcomingLivePrice,
  type LivePriceBasis,
  type LivePriceCheck,
  type LivePricePhase,
} from "./price";

export type LivePriceFacts = { name: string; basePrice: number; variantPrices: number[]; mallCeiling?: number; basis: LivePriceBasis };

export type LiveLinePrice = {
  liveStreamId: string;
  liveStreamProductId: string;
  /** 특가 단가 */
  price: number;
  /** 정가 단가(특가 적용 전) */
  listPrice: number;
};

/** 특가 판단에 필요한 상품 정보 — 셀러 기준(본인 상품인지, 수수료율) */
export async function loadLivePriceFacts(sellerId: string, productIds: string[]): Promise<Map<string, LivePriceFacts>> {
  const ids = Array.from(new Set(productIds.map((x) => String(x)).filter(Boolean)));
  const out = new Map<string, LivePriceFacts>();
  if (!sellerId || ids.length === 0) return out;
  const [products, fees, seller] = await Promise.all([
    prisma.product.findMany({
      where: { id: { in: ids }, saleChannel: "LIVE" },
      select: {
        id: true,
        name: true,
        basePrice: true,
        supplyPrice: true,
        priceModel: true,
        sellerId: true,
        variants: { where: { isActive: true }, select: { price: true } },
      },
    }),
    getPlatformFees(),
    prisma.sellerProfile.findUnique({ where: { id: sellerId }, select: { commissionRate: true } }),
  ]);
  // 주문 API 의 sellerFeeRateSnap 과 같은 기준: 셀러 개별 요율 우선, 없으면 전역 요율
  const feeRate = seller?.commissionRate != null ? Number(seller.commissionRate) : fees.sellerFeeRate;
  const links = await prisma.mallProduct.findMany({ where: { linkedProductId: { in: ids }, isActive: true }, select: { id: true, linkedProductId: true } });
  const ceilings = new Map<string, number>();
  if (links.length) {
    const [tiers, rates, limits] = await Promise.all([channelPrices(prisma, links), loadMallRates(prisma), rateExtremes(prisma)]);
    for (const link of links) {
      const prices = tiers.get(link.id);
      // 2026-12-17 구영 님 결정: 본사가 인터넷 최저가를 아직 넣지 않아 몰 회원가가 없으면 방송 특가 상한도 두지 않는다
      // (예전에는 상한을 0으로 봐서 그 상품은 특가를 아예 넣을 수 없었다). 최저가가 들어오면 그때부터 회원가보다 낮아야 한다.
      if (link.linkedProductId && prices) ceilings.set(link.linkedProductId, lowestMemberUnitPrice(prices.regular, rates, limits).price);
    }
  }
  for (const p of products) {
    const basePrice = Number(p.basePrice);
    const basis: LivePriceBasis =
      p.sellerId === sellerId
        ? { model: "SELLER_OWN" }
        : String(p.priceModel) === "COMMISSION"
          ? { model: "COMMISSION" }
          : { model: "SUPPLY", supplyPrice: p.supplyPrice != null ? Number(p.supplyPrice) : basePrice, feeRate };
    out.set(p.id, { name: p.name, basePrice, mallCeiling: ceilings.get(p.id), variantPrices: p.variants.map((v) => Number(v.price)), basis });
  }
  return out;
}

function checkWithFacts(livePrice: unknown, facts: LivePriceFacts | undefined): LivePriceCheck {
  if (!facts) return { ok: false, reason: "상품을 찾을 수 없어요." };
  if (facts.mallCeiling !== undefined && Number(livePrice) >= facts.mallCeiling) return { ok: false, reason: "방송 특가는 K 브랜드몰·공동구매 몰 회원가보다 낮아야 합니다. 본사의 인터넷 최저가와 회원가를 확인해 주세요." };
  return checkLivePrice({ livePrice, basePrice: facts.basePrice, variantPrices: facts.variantPrices, basis: facts.basis });
}

/**
 * 방송 상품 저장 전 확인(라이브 만들기·상품 교체).
 * livePrices: { 상품 ID: 입력값 } — 비었거나 0 이면 특가 없음.
 * 문제가 있으면 셀러에게 보여 줄 안내 문구, 없으면 null.
 */
export async function livePriceInputProblem(
  sellerId: string,
  productIds: unknown[],
  livePrices: unknown,
): Promise<string | null> {
  const map = livePrices && typeof livePrices === "object" ? (livePrices as Record<string, unknown>) : {};
  const ids = Array.from(new Set((Array.isArray(productIds) ? productIds : []).map((x) => String(x)).filter(Boolean)));
  const priced = ids.filter((id) => hasLivePriceInput(map[id]));
  if (priced.length === 0) return null;
  const facts = await loadLivePriceFacts(sellerId, priced);
  for (const id of priced) {
    const r = checkWithFacts(map[id], facts.get(id));
    if (!r.ok) return `「${facts.get(id)?.name ?? "상품"}」 방송 특가를 저장할 수 없어요. ${r.reason}`;
  }
  return null;
}

/**
 * 셀러 방송 목록용(2026-12-17 재점검): 저장된 특가 중 지금 규칙에 안 맞아 결제 때 적용되지 않는 상품과 그 이유.
 * 예) 방송을 만든 뒤 본사가 인터넷 최저가를 넣어 몰 회원가가 특가보다 낮아진 경우 — 구매자는 정가로 사게 되므로 셀러에게 알린다.
 */
export async function livePriceIssues(sellerId: string, rows: { productId: string; livePrice: unknown }[]): Promise<Map<string, string>> {
  const out = new Map<string, string>();
  const priced = rows.filter((r) => r.livePrice != null && Number(r.livePrice) > 0);
  if (!priced.length) return out;
  try {
    const facts = await loadLivePriceFacts(sellerId, priced.map((r) => r.productId));
    for (const r of priced) {
      const c = checkWithFacts(Number(r.livePrice), facts.get(r.productId));
      if (!c.ok) out.set(r.productId, c.reason);
    }
  } catch (e) {
    console.error("[live-price] 특가 확인 실패", (e as Error).message);
  }
  return out;
}

/** 입력값에 특가가 들어 있는가(빈 칸·0 은 "특가 없음") */
export function hasLivePriceInput(v: unknown): boolean {
  if (v == null) return false;
  const s = String(v).trim();
  if (s === "") return false;
  const n = Number(s);
  return !(Number.isFinite(n) && n === 0);
}

/** 저장할 특가 값(없으면 null) — 확인(livePriceInputProblem)을 통과한 뒤에 쓴다 */
export function livePriceToSave(v: unknown): number | null {
  if (!hasLivePriceInput(v)) return null;
  const n = Number(String(v).trim());
  return Number.isFinite(n) && n > 0 ? n : null;
}

/**
 * 방송 특가 단가 — 상품 상세(phase=display)·결제 화면·주문 API(phase=order)가 같이 쓴다.
 * unitPrice: 평소 단가(옵션가 또는 판매가). 조건이 맞지 않으면 null.
 */
export async function liveUnitPrice(opts: {
  sellerId: string;
  productId: string;
  unitPrice: number;
  liveStreamId: string;
  phase?: LivePricePhase;
  now?: Date;
}): Promise<LiveLinePrice | null> {
  const liveStreamId = String(opts.liveStreamId || "").slice(0, 64);
  if (!liveStreamId || !opts.sellerId || !opts.productId || !(opts.unitPrice > 0)) return null;
  try {
    const row = await prisma.liveStreamProduct.findUnique({
      where: { liveStreamId_productId: { liveStreamId, productId: opts.productId } },
      select: {
        id: true,
        livePrice: true,
        isVisible: true,
        liveStream: { select: { id: true, sellerId: true, status: true, endedAt: true } },
      },
    });
    if (!row || row.livePrice == null) return null;
    if (row.isVisible === false) return null; // 셀러가 노출을 끈 상품은 방송 특가로 팔지 않는다(2026-12-03)
    if (row.liveStream.sellerId !== opts.sellerId) return null; // 다른 셀러의 방송
    if (!livePriceWindowOpen(row.liveStream, opts.phase ?? "order", opts.now)) return null;
    const facts = (await loadLivePriceFacts(opts.sellerId, [opts.productId])).get(opts.productId);
    const r = checkWithFacts(Number(row.livePrice), facts);
    if (!r.ok || !facts) return null;
    // 옵션가가 판매가와 같은 상품만 특가 대상 — 넘어온 평소 단가도 판매가와 같아야 한다
    if (Math.round(opts.unitPrice) !== Math.round(facts.basePrice)) return null;
    return { liveStreamId: row.liveStream.id, liveStreamProductId: row.id, price: r.price, listPrice: facts.basePrice };
  } catch (e) {
    console.error("[live-price] 방송 특가 확인 실패", (e as Error).message);
    return null;
  }
}

/**
 * 시청자 화면용 가격 정리.
 *  · 방송 중이고 규칙에 맞는 특가만 livePrice 로 내려준다(= 결제 때 실제로 적용되는 값)
 *  · 예정 방송은 livePrice 를 비우고 upcomingLivePrice 로만 알린다
 *  · 끝난 방송은 둘 다 비운다
 * 확인에 실패하면 특가 없이(정가) 내려준다.
 */
export async function viewerLivePrices(
  live: { sellerId: string; status: string; endedAt?:Date|null },
  rows: { productId: string; livePrice: unknown }[],
): Promise<Map<string, { livePrice: number | null; upcomingLivePrice: number | null }>> {
  const out = new Map<string, { livePrice: number | null; upcomingLivePrice: number | null }>();
  for (const r of rows) out.set(r.productId, { livePrice: null, upcomingLivePrice: null });
  const priced = rows.filter((r) => r.livePrice != null && Number(r.livePrice) > 0);
  const active = livePriceWindowOpen(live,"order");
  if (priced.length === 0 || (!active && live.status !== "SCHEDULED")) return out;
  try {
    const facts = await loadLivePriceFacts(live.sellerId, priced.map((r) => r.productId));
    for (const r of priced) {
      const f = facts.get(r.productId);
      const checked = checkWithFacts(Number(r.livePrice), f);
      if (!checked.ok || !f) continue;
      if (active) out.set(r.productId, { livePrice: checked.price, upcomingLivePrice: null });
      else out.set(r.productId, { livePrice: null, upcomingLivePrice: upcomingLivePrice(live.status, checked.price, f.basePrice) });
    }
  } catch (e) {
    console.error("[live-price] 시청 화면 가격 정리 실패", (e as Error).message);
  }
  return out;
}

/** 주문 생성 후 방송 특가 구매 기록(실패해도 주문에는 영향 없음 — 결제 단가는 이미 주문 항목에 저장돼 있다). */
export async function recordLivePriceOrders(
  order: { id: string; sellerId: string; items: { id: string; productId: string; itemType: string; variantId?: string | null; liveOriginId?: string | null }[] },
  lines: (LiveLinePrice & { productId: string; variantId: string | null; quantity: number })[],
) {
  const available = [...order.items];
  for (const l of lines) {
    try {
      const index = available.findIndex(
        (i) => i.itemType === "PRODUCT" && i.productId === l.productId && (i.variantId ?? null) === (l.variantId ?? null) && (!i.liveOriginId || i.liveOriginId === l.liveStreamId),
      );
      const item = index < 0 ? undefined : available.splice(index, 1)[0];
      await (prisma as any).livePriceOrder.create({
        data: {
          orderId: order.id,
          orderItemId: item?.id ?? null,
          liveStreamId: l.liveStreamId,
          productId: l.productId,
          variantId: l.variantId,
          sellerId: order.sellerId,
          listPrice: l.listPrice,
          salePrice: l.price,
          quantity: l.quantity,
        },
      });
    } catch (e) {
      console.error("[live-price] 방송 특가 주문 기록 실패", (e as Error).message);
    }
  }
}
