/**
 * 셀러샵 판매 방식 (2026-11-07)
 *
 * 셀러가 "내 셀러샵에서 구매자가 무엇을 보게 할지" 하나만 고른다.
 *   ORDER_FORM : 주문서로 받기      — 셀러샵 첫 화면이 곧 주문서. 상품 탭·장바구니를 숨긴다.
 *   PRODUCTS   : 상품 진열해서 팔기 — 주문서 버튼을 숨긴다. 평생번호 구매링크(/o/{셀러}/3)
 *                                    주문서는 셀러가 직접 만든 링크이므로 그대로 받는다.
 *   BOTH       : 둘 다             — 예전 셀러샵 그대로.
 *
 * DB 값이 비어 있으면(아직 안 고름) BOTH 로 본다. 그래서 기존 셀러는 화면이 바뀌지 않는다.
 * 이 파일은 서버·클라이언트 어디서나 import 할 수 있다(DB 접근 없음).
 * DB 에서 읽는 함수는 lib/shopSalesModeServer.ts 에 있다.
 */

export const SHOP_SALES_MODE = {
  ORDER_FORM: "ORDER_FORM",
  PRODUCTS: "PRODUCTS",
  BOTH: "BOTH",
} as const;

export type ShopSalesMode = (typeof SHOP_SALES_MODE)[keyof typeof SHOP_SALES_MODE];

export const SHOP_SALES_MODE_VALUES: string[] = Object.values(SHOP_SALES_MODE);
export const SELLER_SHOP_ORDER_FORM_VISIBILITY_PREFIX = "seller.shopOrderFormVisible.";

/** 알 수 없는 값·빈 값은 모두 BOTH(예전 화면 그대로) */
export function normalizeShopSalesMode(raw: unknown): ShopSalesMode {
  const v = String(raw ?? "").trim().toUpperCase();
  if (v === SHOP_SALES_MODE.ORDER_FORM) return SHOP_SALES_MODE.ORDER_FORM;
  if (v === SHOP_SALES_MODE.PRODUCTS) return SHOP_SALES_MODE.PRODUCTS;
  return SHOP_SALES_MODE.BOTH;
}

/** 셀러가 판매 방식을 직접 고른 적이 있는지 (null·빈 값이면 아직 안 고름) */
export function isShopSalesModeChosen(raw: unknown): boolean {
  return SHOP_SALES_MODE_VALUES.includes(String(raw ?? "").trim().toUpperCase());
}

/** 셀러샵 주문서(버튼·주문서 주소)를 보여 주는가 */
export function showsOrderForm(mode: ShopSalesMode): boolean {
  return mode !== SHOP_SALES_MODE.PRODUCTS;
}

/**
 * 구매자 화면에 실제로 그릴 방식(2026-12-21 구영 님 결정).
 * "주문서로 받기"인데 주문서 노출을 끄면 빈 화면이 되므로, 그때는 상품 진열 화면(상품·장바구니)을 대신 보여 준다.
 * 저장된 판매 방식은 그대로 두고 화면만 바꾼다(노출을 다시 켜면 주문서 화면으로 돌아감).
 */
export function shopDisplayMode(mode: ShopSalesMode, orderFormVisible: boolean): ShopSalesMode {
  return mode === SHOP_SALES_MODE.ORDER_FORM && !orderFormVisible ? SHOP_SALES_MODE.PRODUCTS : mode;
}

/** 셀러샵 상품 탭·장바구니를 보여 주는가 */
export function showsProducts(mode: ShopSalesMode): boolean {
  return mode !== SHOP_SALES_MODE.ORDER_FORM;
}

/** 셀러에게 보여 줄 이름·설명 — 카드 3장, 관리자 화면에서 같이 쓴다 */
export const SHOP_SALES_MODE_OPTIONS: {
  value: ShopSalesMode;
  label: string;
  short: string;
  desc: string;
}[] = [
  {
    value: SHOP_SALES_MODE.ORDER_FORM,
    label: "주문서로 받기",
    short: "주문서만",
    desc: "노출을 켜면 셀러샵 홈에 주문서가 펼쳐지고 상품 목록과 장바구니는 숨겨요. 노출을 끄면 상품 목록을 대신 보여줘요.",
  },
  {
    value: SHOP_SALES_MODE.PRODUCTS,
    label: "상품 진열해서 팔기",
    short: "상품만",
    desc: "등록한 상품만 진열해요. 주문서 버튼은 보이지 않아요.",
  },
  {
    value: SHOP_SALES_MODE.BOTH,
    label: "둘 다",
    short: "둘 다",
    desc: "상품을 진열하고 노출을 켰을 때 주문서 버튼도 보여줘요.",
  },
];

export function shopSalesModeLabel(mode: ShopSalesMode): string {
  return SHOP_SALES_MODE_OPTIONS.find((o) => o.value === mode)?.label ?? "둘 다";
}

/** 셀러샵 주소에 붙는 안내 — 상품 진열 셀러의 빈 주문서 주소로 들어왔을 때 */
export const SHOP_NOTICE_NO_ORDER_FORM = "no-order-form";
