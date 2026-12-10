import type { Prisma } from "@/generated/prisma";
// 카드 결제 수수료·K 브랜드몰 배분 기준 계산 (DB 없이 쓰는 순수 함수) — 2026-11-30
export const DEFAULT_CARD_RATE = 2.86; // 부가세 포함 실효율(2.6% + 0.26%)
export const DEFAULT_PARTNER_MALL_RATE = 2; // 파트너 K 브랜드몰 수수료 기본값 %
export type RewardPayer = "IZBEAU" | "SELLERDA";

const num = (v: unknown) => {
  const x = Number(v);
  return Number.isFinite(x) ? x : 0;
};
/** 카드 결제 수수료 — 금액 × 율, 원 단위 반올림. 율이 비어 있으면 0(옛 주문) */
export const cardFeeOf = (amount: unknown, cardRate: unknown) => (cardRate == null ? 0 : Math.round((Math.max(0, num(amount)) * num(cardRate)) / 100));
export const mallNetBase = (itemAmount: unknown, cardRate: unknown) =>
  mallCardAmounts({ itemAmount, shippingFee: 0, finalAmount: itemAmount, cardRateSnap: cardRate }).base;

/** 실결제 수수료 한 건을 상품·배송비 비율로 배분한다. 반올림 잔액은 배송비 몫이다. */
export function mallCardAmounts(order: { itemAmount: unknown; shippingFee: unknown; finalAmount: unknown; cardRateSnap: unknown }) {
  const item = Math.max(0, num(order.itemAmount));
  const gross = item + Math.max(0, num(order.shippingFee));
  const fee = cardFeeOf(Math.min(gross, num(order.finalAmount)), order.cardRateSnap);
  const itemCard = gross ? Math.round(fee * item / gross) : 0;
  return { itemCard, shipCard: fee - itemCard, base: item - itemCard };
}

export async function orderCardRate(db: Pick<Prisma.TransactionClient, "setting">) {
  const setting = await db.setting.findUnique({ where: { key: SPLIT_KEYS.cardRate }, select: { value: true } });
  return pct(setting?.value) ?? DEFAULT_CARD_RATE;
}

// 설정 키(feeSettings.FEE_KEYS 와 같은 값)
export const SPLIT_KEYS = {
  cardRate: "fee.cardRate",
  izbeauMallRate: "fee.mall.platformRate",
  rewardPayer: "fee.mall.rewardPayer",
  partnerMallRate: "fee.partner.mallRate",
} as const;
export const IZBEAU_MALL_DEFAULT_RATE = 3;
/** 설정 값 → % (0~50, 비었거나 이상하면 null) */
export const pct = (v: unknown): number | null => {
  if (v === "" || v == null) return null;
  const x = Number(v);
  return Number.isFinite(x) && x >= 0 && x <= 50 ? Math.round(x * 100) / 100 : null;
};
