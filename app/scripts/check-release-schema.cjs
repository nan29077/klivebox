// 배포 전 현재 DB의 스키마만 읽는다. 누락이 있으면 서비스 교체 전에 중단한다.
const { PrismaClient, Prisma } = require("../src/generated/prisma");
const required = {
  middle_manager_settlements: ["payoutBank"],
  order_items: ["sourceCartItemId", "liveOriginId", "appearSellerId", "appearHostType", "appearHostId", "appearRate"],
  ivs_stream_bindings: ["sellerId", "streamId", "liveStreamId", "signalAt"],
  cart_items: ["liveStreamId"],
  seller_subscriptions: ["userId", "sellerId"],
  mall_members: ["userId", "captainSellerId", "sellerCodeId", "phone", "phoneSource", "benefitRevokedAt"],
  mall_seller_tags: ["userId", "agencyId"],
  sellerda_agency_accounts: ["agencyId", "userId", "linkVisits"],
  sellerda_agency_seller_regs: ["userId"],
  sellerda_agency_partners: ["agencyId", "middleAdminId", "status", "code", "isHome", "rate"],
  sellerda_partner_agency_orders: ["channel", "orderId", "agencyId", "middleAdminId", "rate", "fixedFee"],
  "mall_rewards": [
    "recoveredAmount"
  ],
  "mall_partner_rewards": [
    "recoveredAmount"
  ],
  "orders": [
    "cardRateSnap"
  ],
  "social_orders": [
    "cardRateSnap"
  ],
  "mall_orders": [
    "agencyIdSnap",
    "agencyRateSnap",
    "cardRateSnap",
    "izbeauRateSnap",
    "partnerUserIdSnap",
    "partnerRateSnap",
    "rewardPayerSnap"
  ]
};
// LivePriceOrder(2026-12-02): 방송 특가 구매 기록 표 — 없어도 주문·결제는 되지만 기록이 남지 않으므로 배포 전에 확인한다
for (const name of [
  "FacebookConnection", "FacebookLiveSync", "LivePriceOrder",
  "ShippingCourierContract", "ShippingExportTemplate", "ShippingExportMark", "ShippingPackageTracking",
  // OrderCouponUse(2026-12-03): 주문이 쓴 쿠폰 기록 — 없어도 주문·결제는 되지만 결제 전 무효 주문의 쿠폰을 되돌리지 못한다
  "OrderCouponUse",
  "SellerdaAgencyPayoutRequest", "MallAgencyPayout", "SellerdaLiveChannelSlot", "SellerdaAppearanceOrder", "SellerdaOrderItemSplit",
]) {
  const model = Prisma.dmmf.datamodel.models.find(m => m.name === name);
  required[model.dbName] = model.fields.filter(f => f.kind !== "object").map(f => f.dbName || f.name);
}
// 2026-12-03: 셀러 노출 스위치·셀러 판매 승인 받기·폐쇄몰에도 올리기 칸 — 없으면 시청 화면·상품·폐쇄몰 조회가 실패하므로 배포 전에 멈춘다
for (const [t, c] of [["live_stream_products", "isVisible"], ["products", "requireSellerApproval"], ["mall_products", "linkedProductId"]]) {
  (required[t] ||= []).push(c);
}
const db = new PrismaClient();
async function checkSchema() {
  const rows = await db.$queryRaw`SELECT TABLE_NAME AS tbl, COLUMN_NAME AS col FROM information_schema.columns WHERE table_schema = DATABASE()`;
  const actual = new Set(rows.map(r => r.tbl + "." + r.col));
  const missing = Object.entries(required).flatMap(([t, cols]) => cols.map(c => t + "." + c)).filter(k => !actual.has(k));
  if (missing.length) throw Error("DB에 필요한 필드가 없습니다. " + missing.join(", "));
  console.log("라이브·정산·송장관리 스키마 확인 완료");
}
checkSchema().catch(e => { console.error(e.message); process.exitCode = 1; }).finally(() => db.$disconnect());
