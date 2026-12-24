import type { Product } from "@/generated/prisma";
import { ProductInputError } from "@/lib/productInput";
import { FREE_SHIPPING_THRESHOLD_MAX, SHIPPING_FEE_MAX } from "@/lib/quickProductShipping";

/** 무료는 0원, 유료는 금액만, 조건부 무료는 배송비와 기준액을 함께 지정한다. */
export type LiveShipping = { shippingFee: number; freeShippingThreshold: number | null };

/** 음성 확인·등록, 빠른 등록과 배송비 수정 모두 같은 기준으로 처리한다. */
export function parseLiveShipping(input: { shippingFee?: unknown; freeShippingThreshold?: unknown }): LiveShipping {
  const { shippingFee, freeShippingThreshold = null } = input;
  if (shippingFee == null || shippingFee === "") {
    throw new ProductInputError("배송비를 입력해 주세요. 무료배송이면 0원으로 지정해 주세요.");
  }
  if (typeof shippingFee !== "number" || !Number.isSafeInteger(shippingFee) || shippingFee < 0 || shippingFee > SHIPPING_FEE_MAX) {
    throw new ProductInputError(`배송비는 0원부터 ${SHIPPING_FEE_MAX.toLocaleString("ko-KR")}원까지 정수로 입력해 주세요.`);
  }
  if (freeShippingThreshold !== null) {
    if (shippingFee === 0) throw new ProductInputError("조건부 무료배송은 기본 배송비를 1원 이상 입력해 주세요.");
    if (typeof freeShippingThreshold !== "number" || !Number.isSafeInteger(freeShippingThreshold)
      || freeShippingThreshold < 1 || freeShippingThreshold > FREE_SHIPPING_THRESHOLD_MAX) {
      throw new ProductInputError(`무료배송 기준액은 1원부터 ${FREE_SHIPPING_THRESHOLD_MAX.toLocaleString("ko-KR")}원까지 정수로 입력해 주세요.`);
    }
  }
  return { shippingFee, freeShippingThreshold };
}

/** 조건부에서 일반 유료·무료로 바꿀 때는 이전 기준액도 지운다. */
export function liveShippingData({ shippingFee, freeShippingThreshold }: LiveShipping) {
  return { shippingFee, freeShipping: shippingFee === 0, freeShippingThreshold };
}

/** 기존 상품의 무료배송 표시를 우선하고 Prisma 금액을 화면용 숫자로 변환한다. */
export function productShipping(product: Pick<Product, "shippingFee" | "freeShipping" | "freeShippingThreshold">): LiveShipping {
  const shippingFee = product.freeShipping ? 0 : Number(product.shippingFee);
  const threshold = Number(product.freeShippingThreshold);
  return { shippingFee, freeShippingThreshold: shippingFee > 0 && threshold > 0 ? threshold : null };
}
