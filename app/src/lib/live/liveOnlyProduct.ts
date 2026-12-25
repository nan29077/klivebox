import "server-only";
import { prisma } from "@/lib/prisma";
import { LIVE_ONLY_SALE_AFTER_END_MS, parseManualIds, readManualState } from "@/lib/live/manualLive";
import { parseLiveShipping, productShipping, type LiveShipping } from "@/lib/live/liveShipping";

// 방송에서 만든 상품(빠른 등록·말로 등록, products.isLiveOnly) — [방송 상품 관리] 목록.
// 판매 시간 확인은 lib/productAccess.ts(liveOnlyOpenIds)가 맡는다.

const shippingKey = (sellerId: string) => `live.assistant.shipping.${sellerId}`;

/** 설정값이 없을 때만 이 셀러가 최근에 등록한 일반 상품의 배송비를 제안한다. */
export async function sellerShippingDefaults(sellerId: string): Promise<LiveShipping> {
  return (await sellerShippingSettings(sellerId)).shippingDefaults;
}

/** 음성 대화에서 질문을 생략할 때는 직접 저장하고 검증을 통과한 조건만 사용한다. */
export async function sellerShippingSettings(sellerId: string) {
  const row = await prisma.setting.findUnique({ where: { key: shippingKey(sellerId) }, select: { value: true } });
  if (row?.value) {
    try {
      return { shippingDefaults: parseLiveShipping(JSON.parse(row.value)), shippingSaved: true };
    } catch {
      // 손상된 설정은 최근 일반 상품으로 대체한다.
    }
  }
  const product = await prisma.product.findFirst({
    where: { sellerId, isLiveOnly: false },
    orderBy: [{ createdAt: "desc" }, { id: "desc" }],
    select: { shippingFee: true, freeShipping: true, freeShippingThreshold: true },
  });
  const shippingDefaults = product ? productShipping(product) : { shippingFee: 0, freeShippingThreshold: null };
  return { shippingDefaults, shippingSaved: false };
}

export async function saveSellerShippingDefaults(sellerId: string, shipping: LiveShipping) {
  const key = shippingKey(sellerId);
  const value = JSON.stringify(shipping);
  await prisma.setting.upsert({ where: { key }, create: { key, value }, update: { value } });
}

export type LiveOnlyItem = LiveShipping & {
  id: string; name: string; thumbnail: string | null; price: number; stock: number; voice: boolean; isActive: boolean;
  /** live 방송 중 · open 방송은 끝났지만 구매 가능(until 까지) · scheduled 예정 방송에 담김 · closed 판매 종료 */
  state: "live" | "open" | "scheduled" | "closed";
  until: string | null;
};

const LIST_MAX = 300;

/** 방송에서 만든 상품과 지금 판매 상태(최근 것부터) */
export async function listLiveOnlyProducts(sellerId: string, now = Date.now()): Promise<LiveOnlyItem[]> {
  const [products, seller, manual] = await Promise.all([
    prisma.product.findMany({
      where: { sellerId, isLiveOnly: true },
      orderBy: { createdAt: "desc" },
      take: LIST_MAX,
      select: {
        id: true, name: true, thumbnail: true, basePrice: true, totalStock: true, isVoiceRegistered: true, isActive: true,
        shippingFee: true, freeShipping: true, freeShippingThreshold: true,
        liveStreamProducts: {
          where: { liveStream: { sellerId } },
          select: { isVisible: true, liveStream: { select: { status: true, endedAt: true } } },
        },
      },
    }),
    prisma.sellerProfile.findUnique({ where: { id: sellerId }, select: { isManualLive: true, manualLiveProductIds: true } }),
    readManualState(sellerId, prisma, now),
  ]);
  const onShop = new Set(seller?.isManualLive ? parseManualIds(seller.manualLiveProductIds) : []);
  return products.map((p) => {
    const links = p.liveStreamProducts;
    const until = Math.max(
      manual.past[p.id] ?? 0,
      ...links.filter((l) => l.isVisible && l.liveStream.status === "ENDED" && l.liveStream.endedAt)
        .map((l) => l.liveStream.endedAt!.getTime() + LIVE_ONLY_SALE_AFTER_END_MS),
    );
    const state = !p.isActive ? "closed"
      : onShop.has(p.id) || links.some((l) => l.isVisible && l.liveStream.status === "LIVE") ? "live"
      : until > now ? "open"
      : links.some((l) => l.liveStream.status === "SCHEDULED") ? "scheduled" : "closed";
    return {
      id: p.id, name: p.name, thumbnail: p.thumbnail, price: Number(p.basePrice), stock: p.totalStock,
      ...productShipping(p),
      voice: p.isVoiceRegistered, isActive: p.isActive, state,
      until: state === "open" ? new Date(until).toISOString() : null,
    };
  });
}
