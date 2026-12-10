/**
 * 시드페이 취소 실패 응답을 관리자가 읽을 수 있는 문장으로 풀고,
 * 할부 결제의 부분취소 제한을 미리 안내하기 위한 공용 로직.
 *
 * 2026-11-04 사례: 6개월 무이자 할부 결제(743,000원)의 129,000원 부분취소 승인이
 * 시드페이 [9999] "미지정 오류" 로 4번 연속 거절됐다. 코드는 정상이었고,
 * 국내 카드사가 할부 거래의 부분취소를 막는 경우 시드페이가 사유를 특정하지
 * 못한 채 9999 로 내려보내는 것으로 보인다. 관리자 화면에는 "미지정 오류" 만
 * 떠서 원인을 알 수 없었다.
 *
 * 화면·서버 양쪽에서 쓰므로 React·Prisma 를 import 하지 않는다.
 */

/** 시드페이 승인 응답의 할부개월(quotaMon: "00"=일시불, "06"=6개월) → 숫자. 모르면 null */
export function installmentMonthsFromQuotaMon(quotaMon: unknown): number | null {
  const s = String(quotaMon ?? "").trim();
  if (!/^\d{1,2}$/.test(s)) return null;
  return Number(s);
}

/** 일반 주문(Order.pgAuthData 에 승인 응답 JSON 저장)용 */
export function installmentMonthsFromAuthData(pgAuthData: string | null | undefined): number | null {
  if (!pgAuthData) return null;
  try {
    const parsed = JSON.parse(pgAuthData);
    return installmentMonthsFromQuotaMon(parsed?.quotaMon);
  } catch {
    return null;
  }
}

/** 할부(2개월 이상) 결제인가. 0·1·null 은 일시불 또는 확인 불가로 본다. */
export function isInstallment(months: number | null | undefined): boolean {
  return typeof months === "number" && months >= 2;
}

/**
 * 부분취소 요청·승인 화면에 미리 띄우는 할부 안내.
 * 할부가 아니면 null — 호출부는 null 이면 아무것도 그리지 않는다.
 */
export function installmentPartialCancelNotice(months: number | null | undefined): string | null {
  if (!isInstallment(months)) return null;
  return (
    `이 결제는 ${months}개월 할부 건입니다. 카드사 정책상 할부 거래는 부분취소가 거절되는 경우가 많습니다. ` +
    `거절되면 전액취소 후 재결제하거나, 취소 금액을 계좌로 환불한 뒤 'PG 호출 없이 승인'으로 처리해야 합니다.`
  );
}

export interface SeedpayCancelFailureInput {
  resultCd?: string | null;
  resultMsg?: string | null;
  /** 부분취소 요청이었는가 (전액취소면 false) */
  partial: boolean;
  /** 원결제 할부개월 — 모르면 null */
  installmentMonths?: number | null;
  /** 시드페이 문의 시 알려줄 거래번호 */
  tid?: string | null;
}

/**
 * 시드페이 취소 실패 코드를 관리자가 다음 행동을 알 수 있는 문장으로 바꾼다.
 * 모르는 코드는 원문을 그대로 붙여 준다.
 */
export function explainSeedpayCancelFailure(input: SeedpayCancelFailureInput): string {
  const cd = String(input.resultCd ?? "").trim();
  const msg = String(input.resultMsg ?? "").trim();
  const head = `시드페이 ${input.partial ? "부분취소" : "취소"} 실패 [${cd || "----"}] ${msg || "알 수 없는 오류"}`;
  const tidLine = input.tid ? `\n거래번호: ${input.tid}` : "";

  if (cd === "9999") {
    const installment = isInstallment(input.installmentMonths);
    if (input.partial && installment) {
      return (
        `${head}\n\n` +
        `시드페이가 사유를 특정하지 못한 거절 코드입니다. 이 결제는 ${input.installmentMonths}개월 할부 건이라 ` +
        `카드사가 할부 거래의 부분취소를 막았을 가능성이 큽니다.\n` +
        `· 시드페이 고객센터에 거래번호로 부분취소 가능 여부를 확인해 주세요.\n` +
        `· 불가하면 전액취소 후 재결제하거나, 취소 금액을 계좌로 환불한 뒤 'PG 호출 없이 승인'으로 마감해 주세요.` +
        tidLine
      );
    }
    return (
      `${head}\n\n` +
      `시드페이가 사유를 특정하지 못한 거절 코드입니다. 대개 카드사가 취소를 거부한 경우입니다.\n` +
      `· 잠시 뒤 한 번 더 시도해 보고, 계속 실패하면 시드페이 고객센터에 거래번호와 요청 시각을 알려 원인을 확인해 주세요.\n` +
      `· 시드페이 콘솔에서 직접 취소한 뒤 'PG 호출 없이 승인'으로 마감할 수도 있습니다.` +
      tidLine
    );
  }

  if (cd === "2013") {
    return (
      `${head}\n\n` +
      `시드페이에는 이미 취소가 끝난 거래입니다. 시드페이 콘솔에서 환불 내역을 확인한 뒤 ` +
      `'PG 호출 없이 승인'으로 장부만 마감해 주세요.` +
      tidLine
    );
  }

  if (cd === "2035" || isPgSettledMessage(msg)) {
    return (
      `${head}\n\n` +
      `시드페이 정산이 끝나 채권방지 설정에 걸린 건입니다. 시드페이에 연락해 입금 후 취소를 요청하고, ` +
      `완료되면 '수동 처리 완료'로 마감해 주세요.` +
      tidLine
    );
  }

  return head + tidLine;
}

/** 시드페이 정산 확정 후 취소 불가 메시지 감지 (취소 라우트 3곳이 같은 판정을 쓴다) */
export function isPgSettledMessage(resultMsg: string | null | undefined): boolean {
  const msg = String(resultMsg ?? "").toLowerCase();
  return (
    msg.includes("정산") ||
    msg.includes("settled") ||
    msg.includes("채권방지") ||
    msg.includes("결제취소불가")
  );
}
