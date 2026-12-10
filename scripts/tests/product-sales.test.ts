import assert from "node:assert/strict";
import { netItemAmounts, productSupplyAmount } from "../../app/src/lib/productSales";

const items = [
  { id: "a", totalPrice: 10000 },
  { id: "b", totalPrice: 10000 },
];
function amounts(finalAmount: number, partialCancelAmount: number, shippingFee = 0) {
  return [...netItemAmounts({ items, finalAmount, partialCancelAmount, shippingFee }).values()];
}

assert.deepEqual(amounts(20000, 2000), [9000, 9000]);
assert.deepEqual(amounts(18000, 0), [9000, 9000]);
assert.deepEqual(amounts(22000, 2200, 2000), [9000, 9000]);
assert.deepEqual(amounts(20000, 20000), [0, 0]);
assert.deepEqual(amounts(0, 0), [0, 0]);
assert.deepEqual(amounts(19999, 0), [10000, 9999]);
assert.equal(productSupplyAmount(2, 5000, 6000), 10000);
assert.equal(productSupplyAmount(2, null, 6000), 12000);
assert.equal(productSupplyAmount(2, 0, 6000), 0);
console.log("상품 매출의 할인·환불·배송비 배분과 주문 당시 공급가 검증 통과");
