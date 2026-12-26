// 셀러가 이 상품을 팔 수 있는지 서버에서 확인한다 (2026-11-26, 2026-12-03 보완)
//  - 주문: 판매 중 + (셀러 본인 등록 상품 | 관리자 승인 + 이 셀러가 취급하는 상품)
//    취급 = 승인된 내 샵 상품 · 이 셀러 라이브에 올린 상품 · 이 셀러 숏폼에 연결된 상품
//  - 라이브에 올리기: 판매 중 + (본인 등록 상품 | 관리자 승인 + 승인된 내 샵 상품)
// 화면에서 고를 수 있는 상품과 같은 기준이라, 정상적으로 쓰던 흐름은 그대로 동작한다.
import {hasOptionGroups} from "@/lib/purchaseStock";
import { prisma } from "@/lib/prisma";
import { sellerCanUseProduct } from "@/lib/partnerProducts";
import { agencySlotCanUsePartnerProduct } from "@/lib/liveChannel";
import { LIVE_ONLY_SALE_AFTER_END_MS, manualOpenIds } from "@/lib/live/manualLive";

export type AccessProduct = {
  id: string;
  isActive: boolean;
  saleChannel?: string;
  isApproved: boolean;
  sellerId: string | null;
  middleAdminId?: string | null;
  /** 방송 전용 상품(빠른 등록·말로 등록, 2026-12-24) — 방송 중과 종료 후 24시간에만 판다 */
  isLiveOnly?: boolean | null;
};

export const NOT_SELLABLE_MSG = "판매 중이 아닌 상품이 포함되어 있습니다.";
export const NOT_APPROVED_MSG = "아직 판매 승인이 나지 않은 상품이 포함되어 있어요.";
export const NOT_HANDLED_MSG = "이 셀러가 판매하지 않는 상품이 포함되어 있어요.";
export const LIVE_ONLY_CLOSED_MSG = "방송 전용 상품은 방송 중과 방송 종료 후 24시간 동안만 구매할 수 있어요. 지금은 판매 시간이 아니에요.";

/** 방송이 끝난 뒤에도 결제 단계 주문을 받아 주는 시간(방송 특가 유예와 같음) */
const LIVE_ORDER_GRACE_MS = LIVE_ONLY_SALE_AFTER_END_MS;

/** K 라이브 박스 파트너 상품: 그 파트너 소속 셀러만 판매할 수 있다(lib/partnerProducts) */
async function extraBlock(sellerId: string, product: AccessProduct): Promise<boolean> {
  if (!product.middleAdminId) return false;
  // 2026-12-08 에이전시 채널 방송실: 에이전시가 소속 승인을 받은 파트너의 상품은 팔 수 있다
  const agencySlot = await agencySlotCanUsePartnerProduct(sellerId, product.middleAdminId).catch(() => null);
  if (agencySlot !== null) return !agencySlot;
  const s = await prisma.sellerProfile
    .findUnique({ where: { id: sellerId }, select: { middleAdminId: true } })
    .catch(() => null);
  return !sellerCanUseProduct(product, s?.middleAdminId ?? null);
}

/** 지난 방송 상품: 일반 상품은 셀러가 공개한 방송만, 방송 전용 상품은 종료 후 24시간 동안만 보여 준다. */
export function pastShopBroadcasts<
  T extends { status: string; showPastInShop: boolean; endedAt: Date | null; products: { product: { isLiveOnly: boolean } }[] },
>(lives: T[], now = Date.now()) {
  return lives.flatMap((live) => {
    if (live.status !== "ENDED") return [];
    const until = live.endedAt ? live.endedAt.getTime() + LIVE_ONLY_SALE_AFTER_END_MS : 0;
    const products = live.products.filter((p) => (p.product.isLiveOnly ? until > now : live.showPastInShop));
    // 상품 없이 공개한 지난 방송은 예전처럼 그대로 보여 준다
    if (!products.length && (!live.showPastInShop || live.products.length > 0)) return [];
    const buyableUntil = products.some((p) => p.product.isLiveOnly) ? new Date(until).toISOString() : null;
    return [{ ...live, products, buyableUntil }];
  });
}

/**
 * 방송 전용 상품 가운데 지금 살 수 있는 것.
 *  - 이 셀러의 진행 중 방송, 또는 끝난 지 24시간이 안 된 방송에 노출이 켜져 있는 상품
 *  - YouTube만 방송(셀러샵 "라이브 중 표시")에 올라가 있거나, 끈 지 24시간이 안 된 상품
 * 예정 방송은 포함하지 않는다(방송이 시작돼야 살 수 있다).
 */
export async function liveOnlyOpenIds(sellerId: string, productIds: string[]): Promise<Set<string>> {
  const ids = Array.from(new Set(productIds.map((x) => String(x)).filter(Boolean)));
  if (!sellerId || ids.length === 0) return new Set();
  const [rows, manual] = await Promise.all([
    prisma.liveStreamProduct.findMany({
      where: {
        productId: { in: ids },
        isVisible: true,
        liveStream: {
          sellerId,
          OR: [{ status: "LIVE" }, { status: "ENDED", endedAt: { gt: new Date(Date.now() - LIVE_ONLY_SALE_AFTER_END_MS) } }],
        },
      },
      select: { productId: true },
    }),
    manualOpenIds(sellerId, ids),
  ]);
  return new Set([...rows.map((r) => r.productId), ...manual]);
}

/** 장바구니 줄 가운데 판매 시간이 끝난 방송 전용 상품 — 화면 안내용(주문은 서버가 다시 확인한다) */
export async function closedLiveOnlyIds(lines: { productId: string; sellerId: string }[]): Promise<Set<string>> {
  if (!lines.length) return new Set();
  const only = await prisma.product.findMany({
    where: { id: { in: Array.from(new Set(lines.map((l) => l.productId))) }, isLiveOnly: true },
    select: { id: true, sellerId: true, isActive: true },
  });
  const closed = new Set<string>();
  for (const sellerId of Array.from(new Set(only.map((p) => p.sellerId ?? "")))) {
    const mine = only.filter((p) => (p.sellerId ?? "") === sellerId);
    const open = await liveOnlyOpenIds(sellerId, mine.map((p) => p.id));
    for (const p of mine) if (!p.isActive || !open.has(p.id)) closed.add(p.id);
  }
  return closed;
}

/** 주문 한 줄 확인 — 문제가 있으면 안내 문구, 없으면 null */
export async function orderProductProblem(
  sellerId: string,
  product: AccessProduct,
  opts: { shortFormItemId?: string | null } = {},
): Promise<string | null> {
  if (!product.isActive || product.saleChannel === "GROUP") return NOT_SELLABLE_MSG;
  if (product.isLiveOnly) {
    if (product.sellerId !== sellerId) return NOT_HANDLED_MSG;
    return (await liveOnlyOpenIds(sellerId, [product.id])).has(product.id) ? null : LIVE_ONLY_CLOSED_MSG;
  }
  if (product.sellerId === sellerId) return null; // 셀러 본인 등록 상품
  if (!product.isApproved) return NOT_APPROVED_MSG;
  if (await extraBlock(sellerId, product)) return NOT_HANDLED_MSG;

  const shop = await prisma.sellerShopProduct.findUnique({
    where: { sellerId_productId: { sellerId, productId: product.id } },
    select: { isApproved: true },
  });
  if (shop?.isApproved) return null;
  // 2026-12-03: 샵 신청이 승인 대기·반려·상품 주인의 판매 중지 상태면 라이브·숏폼으로도 팔지 않는다
  //  (예전에는 방송에 한 번 올린 적만 있으면 승인이 취소돼도 계속 주문됐다)
  if (shop) return NOT_HANDLED_MSG;

  // 샵 기록이 없는 옛 라이브 상품: 진행 중·예정 방송(또는 끝난 지 24시간 안)에 노출 중일 때만 인정
  const graceFrom = new Date(Date.now() - LIVE_ORDER_GRACE_MS);
  const inLive = await prisma.liveStreamProduct.findFirst({
    where: {
      productId: product.id,
      isVisible: true,
      liveStream: {
        sellerId,
        OR: [{ status: { in: ["LIVE", "SCHEDULED"] } }, { status: "ENDED", endedAt: { gte: graceFrom } }],
      },
    },
    select: { id: true },
  });
  if (inLive) return null;

  if (opts.shortFormItemId) {
    const link = await prisma.shortFormProduct
      .findUnique({
        where: { id: String(opts.shortFormItemId).slice(0, 64) },
        select: { productId: true, kind: true, shortForm: { select: { sellerId: true } } },
      })
      .catch(() => null);
    if (link && link.kind === "PRODUCT" && link.productId === product.id && link.shortForm.sellerId === sellerId) return null;
  }
  return NOT_HANDLED_MSG;
}

export type LiveProductProblem = { id: string; name: string; reason: string };

/** 라이브에 올릴 수 없는 상품과 그 이유(2026-12-03 — 이유를 상품별로 알려 준다) */
export async function liveProductProblemList(sellerId: string, productIds: unknown[]): Promise<LiveProductProblem[]> {
  const ids = Array.from(new Set(productIds.map((x) => String(x)).filter(Boolean)));
  if (ids.length === 0) return [];
  const [products, shops] = await Promise.all([
    prisma.product.findMany({
      where: { id: { in: ids } },
      select: { id: true, name: true, saleChannel: true, isActive: true, isApproved: true, sellerId: true, middleAdminId: true },
    }),
    prisma.sellerShopProduct.findMany({
      where: { sellerId, productId: { in: ids } },
      select: { productId: true, isApproved: true, rejectionReason: true },
    }),
  ]);
  const shopBy = new Map(shops.map((s) => [s.productId, s]));
  const byId = new Map(products.map((p) => [p.id, p]));
  const bad: LiveProductProblem[] = [];
  for (const id of ids) {
    const p = byId.get(id);
    if (!p) {
      bad.push({ id, name: "(찾을 수 없는 상품)", reason: "지워진 상품" });
      continue;
    }
    if (p.saleChannel !== "LIVE") { bad.push({id, name:p.name, reason:"공동구매 전용 상품"}); continue; }
    const own = p.sellerId === sellerId;
    if (!p.isActive) {
      bad.push({ id, name: p.name, reason: "판매 중지된 상품" });
      continue;
    }
    if (own) continue;
    if (!p.isApproved) {
      bad.push({ id, name: p.name, reason: "최고관리자 승인 전" });
      continue;
    }
    if (await extraBlock(sellerId, p)) {
      bad.push({ id, name: p.name, reason: "소속 파트너 상품이 아님" });
      continue;
    }
    const sp = shopBy.get(id);
    if (!sp) bad.push({ id, name: p.name, reason: "내 상품에 담지 않음(상품 관리 › 상품 담기)" });
    else if (!sp.isApproved) bad.push({ id, name: p.name, reason: sp.rejectionReason ? "판매 중지·반려된 상품" : "상품 주인 승인 대기" });
  }
  return bad;
}

/** 라이브에 올릴 수 없는 상품 이름 목록 */
export async function liveProductProblems(sellerId: string, productIds: unknown[]): Promise<string[]> {
  return (await liveProductProblemList(sellerId, productIds)).map((b) => b.name);
}

/** 라이브 만들기·상품 교체용 안내 문구(문제 없으면 null) */
export async function liveProductProblemMessage(sellerId: string, productIds: unknown[]): Promise<string | null> {
  const bad = await liveProductProblemList(sellerId, productIds);
  if (bad.length === 0) return null;
  const lines = bad.slice(0, 3).map((b) => `${b.name}(${b.reason})`).join(", ") + (bad.length > 3 ? ` 외 ${bad.length - 3}개` : "");
  return `라이브에 올릴 수 없는 상품이 있어요: ${lines}`;
}

/** WAIT = 방송 전용 상품인데 아직 방송 전 — 방송이 시작되면 살 수 있다 */
export type LiveSaleState = "ON" | "SOLD_OUT" | "ENDED" | "WAIT";

/** 시청 화면과 상품 상세는 판매 중인 옵션의 재고를 같은 기준으로 표시한다. */
export function availableProductStock(product: { totalStock: number; optionGroups?:string|null; variants: { stock: number }[] }): number {
  return product.variants.length ? product.variants.reduce((sum, v) => sum + v.stock, 0) : hasOptionGroups(product.optionGroups) ? 0 : product.totalStock;
}

/**
 * 시청 화면 표시용 판매 상태(2026-12-03)
 *  - ENDED   : 판매 중지된 상품, 이 셀러의 판매 승인이 반려·중지된 상품
 *  - SOLD_OUT: 재고 0 (옵션 상품은 판매 중인 옵션 재고 합계)
 *  - ON      : 살 수 있음
 * 확인에 실패하면 ON 으로 둔다(실제 주문은 서버가 다시 막는다).
 */
export async function liveSaleStates(sellerId: string, productIds: string[]): Promise<Map<string, LiveSaleState>> {
  const out = new Map<string, LiveSaleState>();
  const ids = Array.from(new Set(productIds.filter(Boolean)));
  for (const id of ids) out.set(id, "ON");
  if (!ids.length) return out;
  try {
    const [problems, products] = await Promise.all([
      liveProductProblemList(sellerId, ids),
      prisma.product.findMany({
        where: { id: { in: ids } },
        select: { id: true, totalStock: true, optionGroups:true, variants: { where: { isActive: true }, select: { stock: true } } },
      }),
    ]);
    // 승인 대기·담지 않음은 옛 방송 상품일 수 있어 ENDED 로 보지 않는다(주문은 서버가 판단)
    for (const b of problems) {
      if (b.reason === "공동구매 전용 상품" || b.reason === "판매 중지된 상품" || b.reason === "판매 중지·반려된 상품" || b.reason === "지워진 상품" || b.reason === "소속 파트너 상품이 아님") out.set(b.id, "ENDED");
    }
    for (const p of products) {
      if (out.get(p.id) !== "ON") continue;
      if (availableProductStock(p) <= 0) out.set(p.id, "SOLD_OUT");
    }
  } catch (e) {
    console.error("[productAccess] 판매 상태 확인 실패", (e as Error)?.message || e);
  }
  return out;
}

/**
 * 시청 화면용 판매 상태 — 방송 상태까지 반영한다.
 *  - 방송 종료 뒤에도 재고와 판매 중지 상태를 확인한다.
 *  - 방송 전용 상품: 지금 살 수 없으면 예정 방송은 WAIT, 그 밖에는 ENDED.
 * 확인에 실패하면 예전 값 그대로 둔다(실제 주문은 서버가 다시 막는다).
 */
export async function liveViewSaleStates(
  sellerId: string,
  productIds: string[],
  liveStatus: string,
): Promise<Map<string, LiveSaleState>> {
  const ids = Array.from(new Set(productIds.filter(Boolean)));
  const out = await liveSaleStates(sellerId, ids);
  if (!ids.length) return out;
  try {
    const only = await prisma.product.findMany({ where: { id: { in: ids }, isLiveOnly: true }, select: { id: true } });
    if (only.length === 0) return out;
    const open = await liveOnlyOpenIds(sellerId, only.map((p) => p.id));
    for (const p of only) {
      if (!open.has(p.id) && out.get(p.id) !== "ENDED") {
        out.set(p.id, liveStatus === "SCHEDULED" ? "WAIT" : "ENDED");
      }
    }
  } catch (e) {
    console.error("[productAccess] 방송 전용 상품 상태 확인 실패", (e as Error)?.message || e);
  }
  return out;
}
