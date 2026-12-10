/**
 * 부분취소 금액 표시 규칙 — 관리자·셀러·구매자 화면이 모두 이것을 쓴다.
 *
 * 예전에는 부분취소가 끝나면 흔적이 사라져서, 목록에 원래 결제금액이 그대로 보였다.
 *   (425,000원 결제 → 175,000원 부분취소 → 화면에는 계속 425,000원)
 * 그래서 누가 봐도 "얼마 결제했고, 얼마 취소됐고, 지금 얼마 남았는지" 가 보이게 한다.
 *
 * 화면마다 따로 계산하면 숫자가 어긋나므로 반드시 이 함수를 거친다.
 */

export interface PartialCancelSource {
  /** 원래 결제금액 */
  amount?: number | string | null;
  /** 이미 승인된 부분취소 누적액 */
  partialCancelledAmount?: number | string | null;
  /** 지금 승인을 기다리는 부분취소 요청액 (없으면 null) */
  pendingAmount?: number | string | null;
}

export interface PartialCancelSummary {
  /** 원래 결제금액 */
  gross: number;
  /** 이미 취소된 금액 */
  cancelled: number;
  /** 승인 대기 중인 금액 */
  pending: number;
  /** 지금 실제로 결제된 상태로 남은 금액 (결제 − 취소완료) */
  net: number;
  /** 요청이 모두 승인되면 남을 금액 */
  netAfterPending: number;
  /** 부분취소가 끝난 적이 있는가 */
  hasCancelled: boolean;
  /** 승인 대기 중인 요청이 있는가 */
  hasPending: boolean;
  /** 둘 중 하나라도 있으면 true — 화면에 요약을 그릴지 판단 */
  hasAny: boolean;
  /** 취소완료가 결제금액을 넘는 이상한 기록인가 (장부 점검용) */
  overCancelled: boolean;
}

function toWon(v: unknown): number {
  const n = Math.round(Number(v));
  return Number.isFinite(n) && n > 0 ? n : 0;
}

export function summarizePartialCancel(src: PartialCancelSource): PartialCancelSummary {
  const gross = toWon(src.amount);
  const cancelledRaw = toWon(src.partialCancelledAmount);
  const pendingRaw = toWon(src.pendingAmount);

  // 장부가 이상하더라도 화면에 음수 금액이 나오면 안 된다.
  const cancelled = Math.min(cancelledRaw, gross);
  const net = gross - cancelled;
  const pending = Math.min(pendingRaw, net);

  return {
    gross,
    cancelled,
    pending,
    net,
    netAfterPending: net - pending,
    hasCancelled: cancelled > 0,
    hasPending: pending > 0,
    hasAny: cancelled > 0 || pending > 0,
    overCancelled: cancelledRaw > gross,
  };
}

const won = (n: number) => `${n.toLocaleString("ko-KR")}원`;

/** 한 줄 요약 — 목록·알림·엑셀에 공통으로 쓴다. 부분취소가 없으면 빈 문자열 */
export function partialCancelLine(s: PartialCancelSummary): string {
  if (!s.hasAny) return "";
  const parts: string[] = [`결제 ${won(s.gross)}`];
  if (s.hasCancelled) parts.push(`부분취소 −${won(s.cancelled)}`);
  if (s.hasPending) parts.push(`${won(s.pending)} 취소 요청 중`);
  parts.push(`실결제 ${won(s.net)}`);
  return parts.join(" · ");
}

/** 요청 중일 때의 안내 — "결제 425,000원 중 175,000원 부분취소 요청 중" */
export function pendingLine(s: PartialCancelSummary): string {
  if (!s.hasPending) return "";
  const already = s.hasCancelled ? ` (이미 ${won(s.cancelled)} 취소됨)` : "";
  return `결제 ${won(s.gross)} 중 ${won(s.pending)} 부분취소 요청 중${already}`;
}

/** 완료 안내 — "결제 425,000원 중 175,000원 부분취소 완료" */
export function completedLine(s: PartialCancelSummary): string {
  if (!s.hasCancelled) return "";
  return `결제 ${won(s.gross)} 중 ${won(s.cancelled)} 부분취소 완료`;
}
