/**
 * 배송비 계산 (단일 출처)
 *
 * 상품별 배송 설정을 기준으로 계산한다.
 * - 무료배송(freeShipping)이면 0
 * - 무료배송 기준금액(freeShippingThreshold)이 있고 주문 소계가 그 이상이면 0
 * - 그 외에는 상품 배송료(shippingFee)
 *
 * 도서산간 추가배송비(remoteAreaFee)는 주소가 도서산간일 때만 별도로 더한다(여기서는 포함하지 않음).
 */
import type { ShippingItem } from "@/lib/quickProductShipping";

export interface ProductShipping {
  shippingFee: number;
  freeShipping: boolean;
  freeShippingThreshold: number | null;
}

/** 묶음 배송비 계산(lib/quickProductShipping planBundleShipping)에 넣을 모양으로 바꾼다 */
export function toShippingItem(product: ProductShipping & { price: number; quantity: number }): ShippingItem {
  return {
    price: product.price,
    quantity: product.quantity,
    shippingFee: product.freeShipping ? 0 : product.shippingFee,
    freeShippingThreshold: product.freeShippingThreshold,
  };
}

/** 주문에 저장된 배송비 표시. 음수는 앞서 낸 배송비를 이번 결제에서 뺀 금액이다(2026-12-26) */
export function orderShippingText(fee: number, zero = "무료"): string {
  if (fee < 0) return `앞서 낸 배송비 빼기 -${Math.abs(fee).toLocaleString("ko-KR")}원`;
  return fee > 0 ? `${fee.toLocaleString("ko-KR")}원` : zero;
}

// 단일 상품의 배송비
export function computeProductShipping(
  product: ProductShipping,
  subtotal: number
): number {
  if (product.freeShipping) return 0;
  if (
    product.freeShippingThreshold != null &&
    subtotal >= product.freeShippingThreshold
  ) {
    return 0;
  }
  const fee = Number(product.shippingFee);
  return isNaN(fee) || fee < 0 ? 0 : fee;
}

// 여러 상품(묶음배송): 상품별 배송비 중 최댓값을 한 번만 부과. 앞 주문까지 묶는 결제 계산은 planBundleShipping 을 쓴다.
export function computeOrderShipping(
  products: ProductShipping[],
  subtotal: number
): number {
  let fee = 0;
  for (const p of products) {
    fee = Math.max(fee, computeProductShipping(p, subtotal));
  }
  return fee;
}

/** 방송 상품 카드와 구매창에 표시할 현재 수량 기준 배송비 */
export function shippingLabel(product: ProductShipping, subtotal: number): string {
  const fee = computeProductShipping(product, subtotal);
  return fee ? "배송비 " + fee.toLocaleString("ko-KR") + "원" : "무료배송";
}
