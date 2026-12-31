/** 주문 관리 목록이 지금 어디까지 불러왔는지와 서버에 걸린 조건(주소의 n·q·from·to·seller) */
export interface OrderListInfo {
  limit: number;
  step: number;
  max: number;
  more: boolean;
  q: string;
  from: string;
  to: string;
  seller: string;
}

/** 불러온 개수와 상관없는 전체 주문 매출 */
export interface OrderSalesSummary {
  count: number;
  totalAll: number;
  today: number;
  week1: number;
  month1: number;
  month3: number;
}
