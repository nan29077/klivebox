/**
 * 주문서 알림톡 발송 규칙.
 *
 * 셀러가 주문관리에서 주문서를 구매자에게 알림톡으로 보낸다.
 * "누구에게 보낼 수 있는가" 판정을 순수 함수로 떼어 두어 단독 테스트가 가능하게 한다.
 * 화면(버튼 활성 여부)과 서버(실제 발송)가 같은 규칙을 써야 어긋나지 않는다.
 *
 * ★ 알림톡은 건당 비용이 나가고, 잘못 보내면 구매자가 스팸으로 느껴
 *   카카오 채널이 차단될 수 있다. 보낼 수 없는 건은 확실히 걸러 낸다.
 */

/** 알림톡 용도 코드 — 관리자 알림톡 관리에서 템플릿을 매핑한다 */
export const SHOP_ORDER_PURPOSE = "SHOP_ORDER_FORM";

/**
 * 계좌 입금 주문서 전용 용도 — "이 계좌로 입금해 주세요" 안내.
 *
 * 카드결제 주문서는 결제 링크만 있으면 되지만, 계좌 입금 주문서는 받는 사람이
 * 은행·계좌번호·예금주를 알아야 돈을 보낼 수 있다. 한 템플릿에 계좌를 넣으면
 * 카드 주문서에는 빈 칸이 남으므로 용도를 나눈다.
 */
export const DEPOSIT_REQUEST_PURPOSE = "DEPOSIT_REQUEST";

/**
 * 이 주문서에 쓸 알림톡 용도.
 * 계좌 입금 주문서(ACCOUNT)만 입금 요청 템플릿을 쓰고, 나머지는 기존 주문서 템플릿이다.
 */
export function purposeForOrder(orderType?: string | null): string {
  return String(orderType ?? "").toUpperCase() === "ACCOUNT"
    ? DEPOSIT_REQUEST_PURPOSE
    : SHOP_ORDER_PURPOSE;
}

/** 이 시간 안에 다시 보내려 하면 확인을 받는다 (스팸·채널 차단 방지) */
export const RESEND_WINDOW_MINUTES = 30;

export interface AlimtalkTargetOrder {
  id: string;
  title?: string | null;
  orderType?: string | null;
  amount?: number | string | null;
  paymentStatus?: string | null;
  status?: string | null;
  cancelStatus?: string | null;
  name?: string | null;
  phone?: string | null;
  buyerUserId?: string | null;
  alimtalkSentAt?: Date | string | null;
  alimtalkSentCount?: number | null;
  /** 구매자가 주문 알림 수신에 동의했는가 (BuyerProfile.notifyOrder) */
  notifyOrder?: boolean | null;
  /** 셀러가 적은 주문 내역(메모) — 입금 요청 알림톡의 #{주문내역} 에 들어간다 */
  sellerMemo?: string | null;
}

/** 셀러가 등록한 입금 계좌 (계좌 입금 주문서 알림톡에 그대로 들어간다) */
export interface SellerBankInfo {
  bankName?: string | null;
  bankAccount?: string | null;
  bankHolder?: string | null;
}

/** 계좌를 안내할 수 있는 상태인가 — 은행·계좌번호가 모두 있어야 한다 */
export function hasBankInfo(bank?: SellerBankInfo | null): boolean {
  return Boolean(String(bank?.bankName ?? "").trim() && String(bank?.bankAccount ?? "").trim());
}

/** 보낼 수 없는 이유 */
export const BLOCK = {
  CANCELLED: "취소된 주문서입니다",
  ALREADY_PAID: "이미 결제(입금 확인)가 끝났습니다",
  NO_AMOUNT: "금액이 아직 확정되지 않았습니다",
  NO_PHONE: "연락처가 없습니다",
  NO_BUYER: "주문서를 작성한 회원 정보가 없습니다",
  OPT_OUT: "구매자가 알림 수신을 거부했습니다",
  NO_BANK: "입금 계좌가 등록되지 않았습니다 (셀러 설정에서 등록해 주세요)",
} as const;

export type BlockReason = (typeof BLOCK)[keyof typeof BLOCK];

export interface SendableResult {
  ok: boolean;
  reason?: BlockReason;
}

/** 돈이 이미 들어왔는가 */
export function isSettled(o: AlimtalkTargetOrder): boolean {
  return o.paymentStatus === "PAID" || o.status === "CONFIRMED";
}

/**
 * 이 주문서에 알림톡을 보낼 수 있는가.
 *
 * 순서에 뜻이 있다 — 셀러에게 보여줄 이유가 가장 명확한 것부터 본다.
 */
export function checkSendable(o: AlimtalkTargetOrder, bank?: SellerBankInfo | null): SendableResult {
  if (o.cancelStatus === "COMPLETED") return { ok: false, reason: BLOCK.CANCELLED };
  if (isSettled(o)) return { ok: false, reason: BLOCK.ALREADY_PAID };

  // 금액이 없으면 구매자가 받아도 할 일이 없다 — 보낼 이유가 없다
  const amount = Math.round(Number(o.amount) || 0);
  if (amount <= 0) return { ok: false, reason: BLOCK.NO_AMOUNT };

  if (!String(o.phone ?? "").trim()) return { ok: false, reason: BLOCK.NO_PHONE };
  if (!String(o.buyerUserId ?? "").trim()) return { ok: false, reason: BLOCK.NO_BUYER };

  // 수신 거부는 법적 문제가 될 수 있다. 값이 없으면 동의(기본값)로 본다.
  if (o.notifyOrder === false) return { ok: false, reason: BLOCK.OPT_OUT };

  // 계좌 입금 주문서는 보낼 계좌가 있어야 안내가 성립한다.
  // (bank 를 넘기지 않은 호출은 계좌 확인을 건너뛴다 — 화면이 계좌를 아직 모를 때)
  if (
    purposeForOrder(o.orderType) === DEPOSIT_REQUEST_PURPOSE &&
    bank !== undefined &&
    !hasBankInfo(bank)
  ) {
    return { ok: false, reason: BLOCK.NO_BANK };
  }

  return { ok: true };
}

/** 최근에 이미 보냈는가 (재발송 확인용) */
export function isRecentlySent(
  sentAt?: Date | string | null,
  now: Date = new Date(),
  windowMinutes: number = RESEND_WINDOW_MINUTES,
): boolean {
  if (!sentAt) return false;
  const t = new Date(sentAt).getTime();
  if (Number.isNaN(t)) return false;
  return now.getTime() - t < windowMinutes * 60 * 1000;
}

export interface TargetSummary {
  /** 보낼 수 있는 주문서 */
  sendable: AlimtalkTargetOrder[];
  /** 보낼 수 없는 건과 이유 */
  blocked: { id: string; reason: BlockReason }[];
  /** 최근에 이미 보낸 건 (보낼 수는 있지만 확인이 필요) */
  recentlySent: string[];
}

/**
 * 여러 건을 한 번에 판정한다 (일괄 발송 화면용).
 * 보낼 수 없는 건을 미리 걸러 셀러에게 이유를 보여 준다.
 */
export function summarizeTargets(
  orders: AlimtalkTargetOrder[],
  now: Date = new Date(),
  bank?: SellerBankInfo | null,
): TargetSummary {
  const sendable: AlimtalkTargetOrder[] = [];
  const blocked: { id: string; reason: BlockReason }[] = [];
  const recentlySent: string[] = [];

  for (const o of orders) {
    const r = checkSendable(o, bank);
    if (!r.ok) {
      blocked.push({ id: o.id, reason: r.reason! });
      continue;
    }
    sendable.push(o);
    if (isRecentlySent(o.alimtalkSentAt, now)) recentlySent.push(o.id);
  }
  return { sendable, blocked, recentlySent };
}

/**
 * 템플릿에 넣을 변수.
 * ALIMTALK_PURPOSES.SHOP_ORDER_FORM.variables 와 이름이 정확히 같아야 한다.
 */
export function buildOrderVariables(
  o: AlimtalkTargetOrder,
  shopName?: string | null,
): Record<string, string> {
  const amount = Math.round(Number(o.amount) || 0);
  return {
    "고객명": String(o.name ?? "").trim() || "고객",
    "셀러샵명": String(shopName ?? "").trim() || "K 라이브 박스",
    "주문서명": String(o.title ?? "").trim() || "주문서",
    "금액": amount > 0 ? amount.toLocaleString("ko-KR") : "0",
    "주문서id": o.id,
  };
}

/**
 * 알림톡 #{주문내역} 에 넣을 셀러 메모.
 * 카카오는 변수값이 비면 거절할 수 있고, 줄바꿈이 섞이면 템플릿 대조가 어긋날 수 있어
 * 한 줄로 합치고(" / ") 없으면 "주문서 참조" 로 채운다. 길이는 메모 저장 한도(300자)와 같다.
 */
export function formatOrderMemoForAlimtalk(memo?: string | null): string {
  const oneLine = String(memo ?? "")
    .split(/\r?\n/)
    .map((s) => s.trim())
    .filter(Boolean)
    .join(" / ");
  return oneLine ? oneLine.slice(0, 300) : "주문서 참조";
}

/**
 * 입금 요청 템플릿(DEPOSIT_REQUEST)에 넣을 변수.
 * 주문서 변수에 셀러의 입금 계좌와 주문 내역(메모)을 더한 것이다.
 */
export function buildDepositVariables(
  o: AlimtalkTargetOrder,
  shopName?: string | null,
  bank?: SellerBankInfo | null,
): Record<string, string> {
  return {
    ...buildOrderVariables(o, shopName),
    "주문내역": formatOrderMemoForAlimtalk(o.sellerMemo),
    "은행": String(bank?.bankName ?? "").trim() || "-",
    "계좌번호": String(bank?.bankAccount ?? "").trim() || "-",
    // 예금주를 따로 등록하지 않았으면 셀러샵 이름으로 안내한다
    "예금주":
      String(bank?.bankHolder ?? "").trim() || String(shopName ?? "").trim() || "-",
  };
}

/** 주문서 유형에 맞는 변수 — 계좌 입금 주문서면 계좌 정보까지 채운다 */
export function buildVariablesForOrder(
  o: AlimtalkTargetOrder,
  shopName?: string | null,
  bank?: SellerBankInfo | null,
): Record<string, string> {
  return purposeForOrder(o.orderType) === DEPOSIT_REQUEST_PURPOSE
    ? buildDepositVariables(o, shopName, bank)
    : buildOrderVariables(o, shopName);
}

/** 건당 알림톡 비용(원) — AlimtalkLog.costPerMsg 기본값과 같다 */
export const COST_PER_MESSAGE = 15;

/** 일괄 발송 예상 비용 */
export function estimateCost(count: number): number {
  return Math.max(0, Math.round(count)) * COST_PER_MESSAGE;
}
