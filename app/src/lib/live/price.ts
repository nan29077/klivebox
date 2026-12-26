// 방송 특가(livePrice) 규칙 — 화면과 서버가 같이 쓰는 계산만 둔다(DB 접근 없음).
//
// 결정(2026-12-02)
//  · 특가는 "방송 중"에만 보이고 적용된다. 방송 전(예정)에는 정가로 팔고 "방송 중 특가 예정"으로만 알린다.
//  · 결제 화면에 들어와 있던 구매자를 위해, 결제·주문 단계만 방송 종료 후 24시간까지 특가를 인정한다.
//  · 옵션마다 가격이 다른 상품은 특가를 넣을 수 없다(모든 옵션가 = 판매가인 상품만).
//  · 하한선은 숏폼 할인과 같은 정산 기준(lib/shortform/pricing.ts, lib/settlement.ts)
//      - 셀러 본인 상품: 판매가보다 낮으면 된다
//      - 공급가 상품(SUPPLY): 특가 × 수수료 차감 ≥ 공급가
//      - 수수료 상품(COMMISSION): 판매가가 줄면 공급자 몫도 줄어 특가를 넣을 수 없다
//  · 쿠폰·장바구니 할인과는 함께 쓸 수 있다(조건 금액은 특가 기준 — 주문 API 가 실제 단가로 계산).
import { feeMultiplier } from "@/lib/shortform/pricing";

/**
 * 방송 화면의 "장바구니 담기" — 2026-12-09 장바구니가 담은 방송을 기억하고(cart_items.liveStreamId)
 * 결제 화면(/checkout?cart=…)으로 이어져 방송 특가·출연 수수료·쿠폰이 그대로 적용되므로 켠다.
 */
export const LIVE_CART_ENABLED = true;

/** 방송 종료 후에도 결제·주문 단계에서 특가를 인정하는 시간(분) */
export const LIVE_PRICE_GRACE_MINUTES = 24 * 60;

/** display: 화면에 특가를 보여 줄 때 / order: 결제 화면·주문 생성 */
export type LivePricePhase = "display" | "order";

export type LivePriceBasis =
  | { model: "SELLER_OWN" }
  | { model: "SUPPLY"; supplyPrice: number; feeRate: number }
  | { model: "COMMISSION" };

export type LivePriceCheck = { ok: true; price: number } | { ok: false; reason: string };

const won = (n: number) => `${Math.round(n).toLocaleString("ko-KR")}원`;

/** 지금 이 방송의 특가를 쓸 수 있는 때인가 */
export function livePriceWindowOpen(
  live: { status: string; endedAt?: Date | string | null },
  phase: LivePricePhase = "display",
  now: Date = new Date(),
): boolean {
  if (live.status === "LIVE") return true;
  if (phase !== "order" || live.status !== "ENDED" || !live.endedAt) return false;
  const ended = new Date(live.endedAt).getTime();
  if (!Number.isFinite(ended)) return false;
  const passed = now.getTime() - ended;
  return passed >= 0 && passed < LIVE_PRICE_GRACE_MINUTES * 60_000;
}

/** 이 상품에 넣을 수 있는 가장 낮은 특가(원). reason 이 있으면 특가를 아예 넣을 수 없다. */
export function livePriceMin(basis: LivePriceBasis, basePrice: number): { min: number; reason: string | null } {
  switch (basis.model) {
    case "SELLER_OWN":
      return { min: 1, reason: null };
    case "COMMISSION":
      return { min: 0, reason: "수수료 방식 상품은 판매가가 정해져 있어 방송 특가를 넣을 수 없어요." };
    case "SUPPLY": {
      const mul = feeMultiplier(basis.feeRate);
      if (!(mul > 0)) return { min: 0, reason: "수수료 설정 때문에 방송 특가를 넣을 수 없어요." };
      const min = Math.ceil(basis.supplyPrice / mul - 1e-9);
      if (!(min < basePrice)) return { min, reason: "공급가와 수수료를 빼면 남는 금액이 없어 방송 특가를 넣을 수 없어요." };
      return { min: Math.max(1, min), reason: null };
    }
  }
}

/**
 * 특가 값 확인 — 저장할 때와 결제·주문 때 같은 규칙을 쓴다.
 * variantPrices: 판매 중인 옵션들의 가격(옵션이 없으면 빈 배열)
 */
export function checkLivePrice(input: {
  livePrice: unknown;
  basePrice: number;
  variantPrices: number[];
  basis: LivePriceBasis;
}): LivePriceCheck {
  const base = Number(input.basePrice);
  const n = typeof input.livePrice === "string" ? Number(input.livePrice.trim()) : Number(input.livePrice);
  if (!Number.isFinite(n) || n <= 0) return { ok: false, reason: "특가는 0보다 큰 숫자로 넣어 주세요." };
  if (!Number.isInteger(n)) return { ok: false, reason: "특가는 원 단위 숫자로 넣어 주세요." };
  if (!Number.isFinite(base) || base <= 0) return { ok: false, reason: "판매가가 없는 상품은 방송 특가를 넣을 수 없어요." };
  if (n >= base) return { ok: false, reason: `특가는 판매가(${won(base)})보다 낮아야 해요.` };
  if (input.variantPrices.some((v) => Math.round(Number(v)) !== Math.round(base))) {
    return { ok: false, reason: "옵션마다 가격이 다른 상품은 방송 특가를 넣을 수 없어요." };
  }
  const floor = livePriceMin(input.basis, base);
  if (floor.reason) return { ok: false, reason: floor.reason };
  if (n < floor.min) return { ok: false, reason: `공급가와 수수료를 빼면 손해가 나서 ${won(floor.min)} 아래로는 내릴 수 없어요.` };
  return { ok: true, price: n };
}

/** 화면 표시용(가벼운 확인) — 방송 중이고 판매가보다 낮은 특가만 보여 준다. 그 밖에는 null(정가 표시). */
export function shownLivePrice(status: string, livePrice: unknown, basePrice: unknown): number | null {
  if (status !== "LIVE") return null;
  const n = Number(livePrice);
  const base = Number(basePrice);
  return livePrice != null && Number.isFinite(n) && n > 0 && n < base ? n : null;
}

/** 예정 방송 안내용 — "방송 중 특가 ○○원 예정". 가격 계산에는 쓰지 않는다. */
export function upcomingLivePrice(status: string, livePrice: unknown, basePrice: unknown): number | null {
  if (status !== "SCHEDULED") return null;
  const n = Number(livePrice);
  const base = Number(basePrice);
  return livePrice != null && Number.isFinite(n) && n > 0 && n < base ? n : null;
}
