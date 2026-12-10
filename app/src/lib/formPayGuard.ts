/**
 * 카드 결제 주문서 — 결제 가능 여부 판정.
 *
 * 화면(FormPayClient)과 서버(form-launch, form-result)가 같은 규칙을 쓰도록
 * 순수 함수로 분리한다. 결제와 직결된 판단이라 단독 테스트가 가능해야 한다.
 *
 * ★ 실제 차단은 항상 서버에서 한다. 화면 쪽 판정은 안내를 위한 것이다.
 */

export const PAY_BLOCK = {
  /** 로그인하지 않음 */
  NEED_LOGIN: "NEED_LOGIN",
  /** 주문서를 작성한 계정이 아님 */
  WRONG_ACCOUNT: "WRONG_ACCOUNT",
  /** 이미 결제 완료 */
  ALREADY_PAID: "ALREADY_PAID",
  /** 금액이 아직 설정되지 않음 */
  NO_AMOUNT: "NO_AMOUNT",
  /** 취소된 주문서 */
  CANCELLED: "CANCELLED",
} as const;

export type PayBlockReason = (typeof PAY_BLOCK)[keyof typeof PAY_BLOCK];

export const PAY_BLOCK_MESSAGE: Record<PayBlockReason, string> = {
  NEED_LOGIN: "로그인 후 결제하실 수 있습니다.",
  WRONG_ACCOUNT: "주문서를 작성하신 계정으로만 결제하실 수 있습니다.",
  ALREADY_PAID: "이미 결제가 완료되었습니다.",
  NO_AMOUNT: "결제 금액이 아직 설정되지 않았습니다.",
  CANCELLED: "취소된 주문서입니다.",
};

export interface PayGateInput {
  /** 지금 보고 있는 로그인 계정 (비로그인이면 null) */
  viewerId: string | null | undefined;
  /** 주문서를 작성한 계정 (기록이 없는 옛 주문서는 null) */
  ownerId: string | null | undefined;
  paymentStatus?: string | null;
  amount?: number | null;
  cancelStatus?: string | null;
}

export interface PayGateResult {
  ok: boolean;
  reason?: PayBlockReason;
  message?: string;
  /**
   * 작성자 기록이 없는 옛 주문서를 지금 로그인한 사람으로 확정해야 하는지.
   * 이후에는 그 계정만 결제할 수 있다.
   */
  claim: boolean;
}

/**
 * 결제해도 되는 상태인지 판정한다.
 *
 * 순서가 중요하다 — 이미 결제됐거나 취소된 건은 로그인 여부와 무관하게 먼저 막는다.
 */
export function checkPayGate(input: PayGateInput): PayGateResult {
  const viewerId = input.viewerId || null;
  const ownerId = input.ownerId || null;

  if (input.cancelStatus === "COMPLETED") {
    return { ok: false, reason: PAY_BLOCK.CANCELLED, message: PAY_BLOCK_MESSAGE.CANCELLED, claim: false };
  }
  if (input.paymentStatus === "PAID") {
    return { ok: false, reason: PAY_BLOCK.ALREADY_PAID, message: PAY_BLOCK_MESSAGE.ALREADY_PAID, claim: false };
  }
  if (!viewerId) {
    return { ok: false, reason: PAY_BLOCK.NEED_LOGIN, message: PAY_BLOCK_MESSAGE.NEED_LOGIN, claim: false };
  }
  if (ownerId && ownerId !== viewerId) {
    return { ok: false, reason: PAY_BLOCK.WRONG_ACCOUNT, message: PAY_BLOCK_MESSAGE.WRONG_ACCOUNT, claim: false };
  }
  if (!input.amount || Number(input.amount) <= 0) {
    // 금액 미설정은 "본인 확인은 통과했으나 결제할 수 없는" 상태다.
    // 이때도 작성자 확정은 하지 않는다 — 실제 결제 시도 시점에만 확정한다.
    return { ok: false, reason: PAY_BLOCK.NO_AMOUNT, message: PAY_BLOCK_MESSAGE.NO_AMOUNT, claim: false };
  }

  return { ok: true, claim: !ownerId };
}

/**
 * 결제 결과 콜백을 무시해야 하는지.
 *
 * 2026-06 사고: 시드페이가 결과 콜백을 두 번 보내면서 두 번째 호출이
 * 이미 결제완료된 주문을 실패로 덮어썼다. 이미 PAID 면 무조건 무시한다.
 */
export function shouldIgnorePaymentCallback(paymentStatus: string | null | undefined): boolean {
  return paymentStatus === "PAID";
}

/**
 * 통보받은 결제 금액이 주문서 금액과 같은지.
 * 문자열로 오는 값(goodsAmt)을 그대로 비교하면 안 되므로 숫자로 맞춘다.
 */
export function isPaidAmountMatched(
  expected: number | string | null | undefined,
  received: number | string | null | undefined,
): boolean {
  const e = Math.round(Number(expected ?? NaN));
  const r = Math.round(Number(received ?? NaN));
  if (!Number.isFinite(e) || !Number.isFinite(r)) return false;
  return e === r;
}
