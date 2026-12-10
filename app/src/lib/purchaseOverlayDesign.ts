const DIRECTORY = "/izbeau/purchase-overlay";
const KEY_PREFIX = "purchaseOverlay.sticker.sellerda.";

export const PURCHASE_STICKERS = [
  { id: "happy-shopping-bag", label: "방긋 쇼핑백" },
  { id: "heart-ribbon-gift", label: "두근두근 선물" },
  { id: "bunny-bag", label: "토끼 쇼핑백" },
  { id: "cotton-star", label: "솜사탕 별" },
  { id: "pink-kitten", label: "리본 고양이" },
  { id: "blue-penguin", label: "펭귄의 편지" },
  { id: "pearl-cloud", label: "구름 리본" },
  { id: "ribbon-tulip", label: "핑크 튤립" },
  { id: "blue-whale", label: "파란 아기 고래" },
  { id: "pastel-seal", label: "포근한 아기 물개" },
].map((sticker) => ({ ...sticker, src: `${DIRECTORY}/${sticker.id}.webp` }));

const DEFAULT_STICKER = { id: "", label: "기본 연출", src: "/izbeau/purchase-overlay/happy-shopping-bag.webp" };

export function findPurchaseSticker(id: unknown) {
  return PURCHASE_STICKERS.find((sticker) => sticker.id === id);
}

export function getPurchaseSticker(id: unknown) {
  return findPurchaseSticker(id) ?? DEFAULT_STICKER;
}

export function purchaseStickerKey(sellerId: string) {
  return KEY_PREFIX + sellerId;
}
