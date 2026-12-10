/**
 * 셀러샵 주문서(SocialOrder)의 정산 처리 규칙.
 *
 * 계좌이체 주문서와 카드결제 주문서는 돈이 흐르는 길이 완전히 다르다.
 *
 *   계좌이체 — 구매자가 셀러 계좌로 직접 입금한다. K 라이브 박스를 거치지 않으므로
 *              정산 대상이 아니다. 출금 가능 금액에 절대 넣지 않고,
 *              "이만큼 들어왔다" 는 것만 따로 보여준다(모니터링).
 *              여기에 넣으면 셀러가 이미 받은 돈을 또 출금하게 되어 이중 지급이 된다.
 *
 *   카드결제 — K 라이브 박스 결제망(시드페이)으로 결제되어 돈이 K 라이브 박스로 들어온다.
 *              따라서 기존 주문과 똑같이 셀러별 수수료를 떼고 정산해 준다.
 *
 * 주문서는 상품에 묶이지 않으므로 공급가·브랜드 정산·파트너 마진이 없다.
 * 결제금액 전액이 셀러 몫이고 거기서 K 라이브 박스 수수료만 차감한다.
 */

import { feeMultiplier } from "@/lib/utils";

/** 주문서 유형 */
export const SHOP_ORDER_KIND = { ACCOUNT: "ACCOUNT", CARD: "CARD" } as const;

/** 정산 계산에 필요한 최소 정보 */
export interface ShopOrderForSettlement {
  id: string;
  orderType?: string | null;
  amount?: number | string | null;
  paymentStatus?: string | null;
  cancelStatus?: string | null;
  paidAt?: Date | string | null;
  createdAt?: Date | string | null;
  title?: string | null;
  partialCancelledAmount?: number | string | null; // 부분취소 누적액
  settlementRateSnapshot?: number | string | null; // 결제 시점 수수료율 스냅샷
}

/** 카드 주문서인지 (과거 데이터는 orderType 이 비어 있으면 계좌로 본다) */
export function isCardOrder(orderType?: string | null): boolean {
  return String(orderType ?? "").toUpperCase() === SHOP_ORDER_KIND.CARD;
}

/** 계좌이체 주문서인지 */
export function isAccountOrder(orderType?: string | null): boolean {
  return !isCardOrder(orderType);
}

/**
 * 돈이 실제로 들어온 주문서인가.
 * 결제(입금)가 확인됐고, 취소가 완료되지 않은 건만 센다.
 */
export function isMoneyReceived(o: ShopOrderForSettlement): boolean {
  if (o.paymentStatus !== "PAID") return false;
  if (o.cancelStatus === "COMPLETED") return false;
  return true;
}

/**
 * 취소 요청이 처리되기를 기다리는 중인가.
 * 기존 주문과 같은 규칙 — 취소가 확정되면 정산에서 빠지므로,
 * 정산일이 지났더라도 출금 가능 금액에는 넣지 않는다.
 */
export function isCancelPendingForSettlement(cancelStatus?: string | null): boolean {
  return ["REQUESTED", "DEPOSIT_CONFIRMED", "APPROVED"].includes(String(cancelStatus ?? ""));
}

/**
 * 카드 주문서 한 건의 셀러 정산액.
 *
 *   정산액 = 결제금액 × (1 − 수수료율 × 1.1 / 100)
 *
 * 수수료율은 셀러별로 다를 수 있어 호출부에서 그 셀러의 값을 넘겨준다(기본 5%).
 * 1.1 은 수수료에 붙는 부가세다. 기존 주문 정산과 같은 식(feeMultiplier)을 쓴다.
 */
/**
 * 카드 주문서의 실결제액 = 결제액 − 부분취소 누적액 (0 미만이면 0).
 * 매출(GMV)·플랫폼 수익·세무 집계가 모두 이 값을 써야 정산 화면과 숫자가 맞는다.
 * (전액취소 확정 건은 호출부의 where 절에서 제외한다)
 */
export function cardOrderNetAmount(o: {
  // Prisma Decimal 도 그대로 받는다 (Number() 가 valueOf 로 변환)
  amount?: unknown;
  partialCancelledAmount?: unknown;
}): number {
  const raw = Math.round(Number(o.amount) || 0);
  const partialCancelled = Math.round(Number(o.partialCancelledAmount) || 0);
  return Math.max(0, raw - partialCancelled);
}

/**
 * 일반 주문(Order)의 실결제액 = finalAmount − partialCancelAmount(부분취소 누적 환불액).
 * cardOrderNetAmount 와 짝을 이루는 함수로, 대시보드·주문관리·정산관리의 총매출이
 * 정산(settlement.ts)과 같은 기준으로 부분취소를 차감하도록 한 곳에서 계산한다.
 * (전액취소 확정 건은 호출부의 where 절/상태 필터에서 제외한다)
 */
export function orderNetAmount(o: {
  finalAmount?: unknown;
  partialCancelAmount?: unknown;
}): number {
  const raw = Math.round(Number(o.finalAmount) || 0);
  const partialCancelled = Math.round(Number(o.partialCancelAmount) || 0);
  return Math.max(0, raw - partialCancelled);
}

/** 카드 주문서에 적용할 수수료율 — 결제 시점 스냅샷 우선, 없으면 셀러 현재 요율 */
export function cardOrderCommissionRate(
  o: { settlementRateSnapshot?: unknown },
  fallbackRate: number,
): number {
  if (o.settlementRateSnapshot == null) return fallbackRate;
  const n = Number(o.settlementRateSnapshot);
  return Number.isFinite(n) ? n : fallbackRate;
}

export function cardOrderSettlementAmount(amount: number, commissionRate: number): number {
  const gross = Math.round(Number(amount) || 0);
  if (gross <= 0) return 0;
  return Math.max(0, Math.round(gross * feeMultiplier(commissionRate)));
}

/** 카드 주문서 한 건의 K 라이브 박스 수수료(부가세 포함) */
export function cardOrderCommissionAmount(amount: number, commissionRate: number): number {
  const gross = Math.round(Number(amount) || 0);
  if (gross <= 0) return 0;
  return Math.max(0, gross - cardOrderSettlementAmount(gross, commissionRate));
}

/**
 * 판매(정산 기준) 시각 — 결제완료 시각이 있으면 그것, 없으면 작성일.
 *
 * 날짜 두 개만 보므로 인자 타입을 좁게 잡는다. 그래야 select 로 일부 컬럼만
 * 가져온 곳(매출 집계 등)에서도 같은 규칙을 그대로 쓸 수 있다.
 */
export function shopOrderSaleDate(o: {
  paidAt?: Date | string | null;
  createdAt?: Date | string | null;
}): Date {
  const paid = o.paidAt ? new Date(o.paidAt) : null;
  if (paid && !Number.isNaN(paid.getTime())) return paid;
  const created = o.createdAt ? new Date(o.createdAt) : null;
  if (created && !Number.isNaN(created.getTime())) return created;
  return new Date();
}

export interface AccountDepositSummary {
  /** 입금 확인된 계좌이체 주문서 건수 */
  count: number;
  /** 입금 확인된 금액 합계 — 셀러가 자기 계좌로 직접 받은 돈 */
  total: number;
}

/**
 * 계좌이체 주문서 집계 — 모니터링 전용.
 *
 * ★ 이 값은 어떤 경우에도 정산액·출금 가능 금액에 더하면 안 된다.
 *   셀러가 이미 자기 계좌로 받은 돈이라, 여기에 더하면 같은 돈을 두 번 주게 된다.
 */
export function summarizeAccountDeposits(
  orders: ShopOrderForSettlement[],
): AccountDepositSummary {
  let count = 0;
  let total = 0;
  for (const o of orders) {
    if (!isAccountOrder(o.orderType)) continue;
    if (!isMoneyReceived(o)) continue;
    const amount = Math.round(Number(o.amount) || 0);
    if (amount <= 0) continue;
    count += 1;
    total += amount;
  }
  return { count, total };
}

/**
 * 한국 시간 기준 오늘 0시.
 *
 * 셀러는 방송을 밤늦게 하기도 해서 브라우저·서버의 표준시가 달라지면
 * "오늘 매출" 이 어제 것으로 보일 수 있다. 항상 서울 기준으로 자른다.
 */
export function startOfTodaySeoul(now: Date = new Date()): Date {
  const ymd = new Intl.DateTimeFormat("en-CA", {
    timeZone: "Asia/Seoul",
    year: "numeric",
    month: "2-digit",
    day: "2-digit",
  }).format(now); // 2026-08-29
  return new Date(`${ymd}T00:00:00+09:00`);
}

/**
 * 오늘(한국시간) 입금이 확인된 계좌이체 주문서 합계.
 *
 * 기준 시각은 입금 확인 시각(paidAt) 이다. 주문서를 어제 받았어도
 * 오늘 입금을 확인했다면 오늘 들어온 돈이기 때문이다.
 *
 * ★ 이 값도 정산·출금과 무관하다. 화면 안내용 숫자일 뿐이다.
 */
export function accountDepositToday(
  orders: ShopOrderForSettlement[],
  now: Date = new Date(),
): number {
  const start = startOfTodaySeoul(now).getTime();
  let total = 0;
  for (const o of orders) {
    if (!isAccountOrder(o.orderType)) continue;
    if (!isMoneyReceived(o)) continue;
    const amount = Math.round(Number(o.amount) || 0);
    if (amount <= 0) continue;
    const at = o.paidAt ? new Date(o.paidAt) : o.createdAt ? new Date(o.createdAt) : null;
    if (!at || Number.isNaN(at.getTime())) continue;
    if (at.getTime() >= start) total += amount;
  }
  return total;
}

export interface CardOrderSettlementLine {
  id: string;
  title: string;
  saleDate: Date;
  /** 결제금액 */
  grossAmount: number;
  /** K 라이브 박스 수수료(부가세 포함) */
  commissionAmount: number;
  /** 셀러 정산액 */
  settlementAmount: number;
  /** 취소 처리를 기다리는 중이면 정산일이 지나도 출금 가능에 넣지 않는다 */
  cancelPending: boolean;
}

/**
 * 정산 대상 카드 주문서만 걸러 정산액을 계산한다.
 * 정산일(영업일 +N) 판단은 날짜 계산이 필요해 호출부에서 처리한다.
 */
export function buildCardOrderLines(
  orders: ShopOrderForSettlement[],
  commissionRate: number,
): CardOrderSettlementLine[] {
  const lines: CardOrderSettlementLine[] = [];
  for (const o of orders) {
    if (!isCardOrder(o.orderType)) continue;
    if (!isMoneyReceived(o)) continue;
    // 부분취소 누적액 차감 후 실 정산 기준액
    const gross = cardOrderNetAmount(o);
    if (gross <= 0) continue;
    // 스냅샷 요율 우선(결제 시점 고정), 없으면 셀러 현재 수수료율
    const rate = cardOrderCommissionRate(o, commissionRate);
    lines.push({
      id: o.id,
      title: o.title || "주문서",
      saleDate: shopOrderSaleDate(o),
      grossAmount: gross,
      commissionAmount: cardOrderCommissionAmount(gross, rate),
      settlementAmount: cardOrderSettlementAmount(gross, rate),
      cancelPending: isCancelPendingForSettlement(o.cancelStatus),
    });
  }
  return lines;
}
