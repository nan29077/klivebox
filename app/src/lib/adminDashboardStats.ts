// 최고관리자 대시보드 — 카드결제 주문서(SocialOrder CARD) 매출·건수 집계.
//
// 기준 (정산·정산관리 총매출과 같다):
//  - 결제 완료(PAID) 이고 전체 취소(COMPLETED)가 아닌 주문서만
//  - 금액 = 청구금액 − 부분취소 누적액 (cardOrderNetAmount). 0원 이하가 되면 뺀다.
//  - 날짜 = 결제 시각(paidAt), 없으면 작성 시각
// 계좌입금 주문서(ACCOUNT)는 셀러 통장으로 바로 입금되는 돈이라 여기에 넣지 않는다.
//
// prisma 를 쓰지 않는 순수 함수라 테스트에서 그대로 검사할 수 있다.

import { cardOrderNetAmount } from "@/lib/shopOrderSettlement";

export interface CardOrderRow {
  amount: unknown;
  partialCancelledAmount: unknown;
  paidAt: Date | null;
  createdAt: Date | null;
}

export interface PeriodStat {
  count: number;
  amount: number;
}

export interface CardOrderStats {
  total: PeriodStat;
  today: PeriodStat;
  week: PeriodStat;
}

export function summarizeCardOrders(
  rows: CardOrderRow[],
  range: { todayStart: Date; weekStart: Date },
): CardOrderStats {
  const out: CardOrderStats = {
    total: { count: 0, amount: 0 },
    today: { count: 0, amount: 0 },
    week: { count: 0, amount: 0 },
  };
  for (const so of rows) {
    const amt = cardOrderNetAmount(so);
    if (amt <= 0) continue;
    const sale = so.paidAt ?? so.createdAt ?? new Date(0);
    out.total.count++;
    out.total.amount += amt;
    if (sale >= range.todayStart) { out.today.count++; out.today.amount += amt; }
    if (sale >= range.weekStart) { out.week.count++; out.week.amount += amt; }
  }
  return out;
}

// 대시보드 카드 아래 작은 글씨: "상품 0 · 카드 주문서 39"
export function orderBreakdownText(productCount: number, cardCount: number): string {
  return `상품 ${productCount.toLocaleString("ko-KR")} · 카드 주문서 ${cardCount.toLocaleString("ko-KR")}`;
}
