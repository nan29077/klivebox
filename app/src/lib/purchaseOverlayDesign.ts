const DIRECTORY = "/hq/purchase-overlay";
const KEY_PREFIX = "purchaseOverlay.sticker.klivebox.";

function sticker(id: string, label: string) {
  return { id, label, src: `${DIRECTORY}/${id}.webp?v=3` };
}

const SHOPPING_BAG = sticker("happy-shopping-bag", "윙크 쇼핑백");
export const GIFT_STICKER = sticker("heart-ribbon-gift", "두근두근 선물");

export const PURCHASE_STICKERS = [
  SHOPPING_BAG,
  GIFT_STICKER,
  sticker("bunny-bag", "토끼 쇼핑백"),
  sticker("cotton-star", "헤드폰 별"),
  sticker("pink-kitten", "리본 고양이"),
  sticker("blue-penguin", "펭귄의 편지"),
  sticker("pearl-cloud", "구름 리본"),
  sticker("ribbon-tulip", "핑크 튤립"),
  sticker("blue-whale", "아기 고래"),
  sticker("pastel-seal", "모자 쓴 물개"),
];

// 기본 연출은 쇼핑백과 선물을 구매 순서대로 번갈아 보여 준다.
export const DEFAULT_STICKER = { id: "", label: "기본 연출", src: SHOPPING_BAG.src };

export function findPurchaseSticker(id: unknown) {
  if (typeof id === "string" && /^photo:(?:https:\/\/[a-z0-9.-]+)?(?:\/[a-zA-Z0-9_-]+)*\/\d{13}-[a-z0-9]{1,6}\.(?:webp|png)$/.test(id)) {
    return { id, label: "내 사진 스티커", src: id.slice(6) };
  }
  return PURCHASE_STICKERS.find((sticker) => sticker.id === id);
}

export function getPurchaseSticker(id: unknown) {
  return findPurchaseSticker(id) ?? DEFAULT_STICKER;
}

export function purchaseStickerKey(sellerId: string) {
  return KEY_PREFIX + sellerId;
}
