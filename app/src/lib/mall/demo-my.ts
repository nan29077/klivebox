// 미리보기 전용 예시 데이터(마이페이지·주문·포인트·문의·셀러 코드)
// 폐쇄몰 테이블이 없는 읽기 전용 미리보기에서만 쓰인다. DB에 저장하지 않으며, 실제 DB가 연결되면 쓰이지 않는다.
import { DEMO_PRODUCTS } from "./demo";
import { MALL_ORDER_STATUS_LABEL, type MallOrderView } from "./orderView";
import { memberPrice } from "./format";

const RATE = 10;
const day = (d: number) => new Date(Date.now() - d * 86400000).toISOString();

function order(id: string, num: string, status: string, ago: number, picks: { i: number; q: number; opt?: string }[], pointUsed = 0): MallOrderView {
  const items = picks.map(({ i, q, opt }, k) => {
    const p = DEMO_PRODUCTS[i % DEMO_PRODUCTS.length];
    const unit = memberPrice(p.listPrice, RATE);
    return { id: `${id}-i${k}`, productId: p.id, productName: p.name, optionLabel: opt ?? null, quantity: q, unitListPrice: p.listPrice, unitPrice: unit, lineAmount: unit * q };
  });
  const listAmount = items.reduce((s, x) => s + x.unitListPrice * x.quantity, 0);
  const itemAmount = items.reduce((s, x) => s + x.lineAmount, 0);
  const shippingFee = itemAmount >= 50000 ? 0 : 3000;
  const shipped = ["SHIPPING", "DELIVERED", "CONFIRMED"].includes(status);
  return {
    id, orderNumber: num, status, statusLabel: MALL_ORDER_STATUS_LABEL[status] ?? status,
    listAmount, discountRate: RATE, discountAmount: listAmount - itemAmount, itemAmount, pointUsed, shippingFee,
    finalAmount: itemAmount + shippingFee - pointUsed, entryType: "SELLER", isGroup: false, payMethod: "CARD", paidAt: day(ago),
    receiverName: "김크루", receiverPhone: "010-0000-0000", zipCode: "06000", address1: "서울시 강남구 테헤란로 000 (예시)", address2: "101호", memo: null,
    externalOrderNo: status === "PAID" ? null : "KB-DEMO-" + num.slice(-4), courier: shipped ? "CJ대한통운" : null, trackingNo: shipped ? "0000-0000-0000" : null,
    createdAt: day(ago), confirmedAt: status === "CONFIRMED" ? day(ago - 3) : null, cancelledAt: null, deliveredAt: status === "DELIVERED" || status === "CONFIRMED" ? day(ago - 2) : null,
    items,
  };
}

export const DEMO_ORDERS: MallOrderView[] = [
  order("demo-o1", "M2611200001DEMO", "SHIPPING", 1, [{ i: 0, q: 1 }, { i: 2, q: 1 }]),
  order("demo-o2", "M2611150002DEMO", "CONFIRMED", 6, [{ i: 4, q: 2 }], 1200),
  order("demo-o3", "M2611080003DEMO", "PAID", 0, [{ i: 1, q: 1 }]),
];

export function demoMe() {
  return {
    demo: true,
    member: { userId: "demo", entryType: "SELLER", captainShopName: "예시 셀러샵", inviteCode: "DEMO2026", pointBalance: 3450, discountRate: RATE, joinedAt: day(30) },
    invited: 3,
    pendingPoints: 820,
    cs: [
      { id: "demo-cs1", type: "INQUIRY", title: "배송 일정 문의", content: "언제쯤 받을 수 있을까요? (예시)", status: "DONE", adminMemo: "본사에서 오늘 출고했어요. 내일 도착 예정이에요. (예시 답변)", orderNumber: "M2611200001DEMO", createdAt: day(1) },
      { id: "demo-cs2", type: "EXCHANGE", title: "색상 교환 요청", content: "다른 색상으로 바꾸고 싶어요. (예시)", status: "REQUESTED", adminMemo: null, orderNumber: "M2611150002DEMO", createdAt: day(3) },
    ],
    ledger: [
      { id: "demo-l1", delta: 1350, balanceAfter: 3450, reason: "EARN", memo: "초대한 회원 구매 확정 (예시)", createdAt: day(2) },
      { id: "demo-l2", delta: -1200, balanceAfter: 2100, reason: "USE", memo: "M2611150002DEMO", createdAt: day(6) },
      { id: "demo-l3", delta: 3300, balanceAfter: 3300, reason: "EARN", memo: "초대한 회원 구매 확정 (예시)", createdAt: day(10) },
    ],
  };
}

export function demoSellerCodes() {
  return {
    demo: true,
    rates: { discountRate: 10, min: 10, max: 10, captainCommissionRate: 10, selfDiscountRate: 10 },
    codes: [
      { id: "demo-c1", code: "MYSHOP", name: "상시 코드 (예시)", isCoupon: false, discountRate: 10, maxUses: null, usedCount: 42, startAt: null, endAt: null, isActive: true },
      { id: "demo-c2", code: "LIVE1121", name: "라이브 선착순 쿠폰 (예시)", isCoupon: true, discountRate: 10, maxUses: 100, usedCount: 37, startAt: day(1), endAt: day(-6), isActive: true },
    ],
    crewCount: 79,
    summary: { pending: 18400, payable: 52300, clawback: 0, net: 52300, settledTotal: 214000 },
    recent: DEMO_ORDERS.map((o, k) => ({ id: "demo-r" + k, orderNumber: o.orderNumber, orderStatus: o.status, createdAt: o.createdAt, baseAmount: o.itemAmount, rate: 10, amount: Math.floor(o.itemAmount / 10), status: o.status === "CONFIRMED" ? "CONFIRMED" : "PENDING", settledAt: null })),
  };
}
