/**
 * 셀러샵 주문서(계좌 입금 / 카드 결제) 공용 유틸.
 *
 * 주문서는 상품에 묶이지 않는다. 금액은 셀러가 주문관리에서 직접 입력한다.
 *  - 계좌 입금 주문서: 셀러가 실제 입금된 금액을 확인 후 입력 → 주문 확정
 *  - 카드 결제 주문서: 셀러가 청구 금액을 입력 → 결제 링크 생성 → 구매자에게 직접 전달
 */

export const ORDER_TYPE = {
  ACCOUNT: "ACCOUNT",
  CARD: "CARD",
} as const;
export type OrderType = (typeof ORDER_TYPE)[keyof typeof ORDER_TYPE];

export function normalizeOrderType(v: unknown): OrderType {
  return String(v ?? "").toUpperCase() === ORDER_TYPE.CARD ? ORDER_TYPE.CARD : ORDER_TYPE.ACCOUNT;
}

/** 주문서 작성 폼에서 고를 수 있는 SNS 채널 */
export const SHOP_ORDER_PLATFORMS = [
  { value: "YouTube", label: "유튜브" },
  { value: "Instagram", label: "인스타그램" },
  { value: "Facebook", label: "페이스북" },
  { value: "TikTok", label: "틱톡" },
  { value: "KakaoTalk", label: "카카오톡" },
  { value: "NaverBand", label: "네이버밴드" },
  { value: "기타", label: "기타" },
] as const;

export const SHOP_ORDER_PLATFORM_VALUES: string[] = SHOP_ORDER_PLATFORMS.map((p) => p.value);

/** 주문서 작성 시 SNS 채널 기본값 — 유입의 대부분이 유튜브라 기본 선택으로 둔다. */
export const DEFAULT_ORDER_PLATFORM = "YouTube";

/** 결제 상태 */
export const PAYMENT_STATUS = { PENDING: "PENDING", PAID: "PAID" } as const;

/**
 * 주문서 유입 경로 (SocialOrder.orderChannel).
 *   SHOP : 셀러샵을 눌러 들어온 주문서 (기본)
 *   MO   : 평생번호 구매링크(문자 회신 /o/{셀러}/3)로 들어온 주문서 — 주문관리에 "문자주문" 으로 표시
 */
export const ORDER_CHANNEL = { SHOP: "SHOP", MO: "MO" } as const;
export const MO_ORDER_LABEL = "문자주문";
export function isMoOrder(o: { orderChannel?: string | null } | null | undefined): boolean {
  return o?.orderChannel === ORDER_CHANNEL.MO;
}

/**
 * 주문서 진행 상태.
 *
 * 앞의 두 단계는 셀러가 상태 버튼으로 직접 누르는 것이 아니라 결과로 정해진다.
 *  - 결제 대기: 주문서가 작성된 직후의 기본값
 *  - 결제 완료: 계좌 입금 주문서는 셀러가 금액을 넣고 [입금 확인] 을 누른 시점,
 *               카드 결제 주문서는 구매자가 카드 결제를 마친 시점
 * 그 다음(배송 대기 → 배송 준비중 → 배송중 → 배송 완료)부터 셀러가 직접 바꾼다.
 *
 * ★ '결제 완료' 를 상태 버튼으로 직접 누를 수 있게 두면 금액을 넣지 않은 채
 *   완료로 표시되어 정산 금액과 화면이 어긋난다. 정식 경로([입금 확인] / PG 콜백)
 *   하나만 남긴다.
 */
export const SHIPPING_STATUS_OPTIONS = [
  { value: "AWAITING_PAYMENT", label: "결제 대기" },
  { value: "PAID", label: "결제 완료" },
  { value: "PENDING", label: "배송 대기" },
  { value: "PREPARING", label: "배송 준비중" },
  { value: "SHIPPING", label: "배송중" },
  { value: "DELIVERED", label: "배송 완료" },
] as const;

/** 주문서가 작성된 직후의 기본 상태 */
export const SHIPPING_STATUS_AWAITING = "AWAITING_PAYMENT";

/** 결제·입금이 확인되면 자동으로 들어가는 상태 */
export const SHIPPING_STATUS_PAID = "PAID";

/** 셀러가 상태 버튼으로 직접 고를 수 없는 단계 (결과로만 정해진다) */
export const AUTO_ONLY_SHIPPING_STATUSES: string[] = [
  SHIPPING_STATUS_AWAITING,
  SHIPPING_STATUS_PAID,
];

export function isAutoOnlyShippingStatus(v?: string | null): boolean {
  return AUTO_ONLY_SHIPPING_STATUSES.includes(String(v ?? ""));
}

/**
 * 자동으로 "결제 완료" 로 바꿔도 되는 상태인가.
 *
 * 셀러가 이미 배송 준비중·배송중 등으로 손을 댄 주문서를 결제 콜백이
 * 뒤늦게 되돌리면 안 되므로, 아직 손대지 않은 상태에서만 바꾼다.
 * (PENDING 은 '결제 대기' 가 없던 시절의 옛 기본값이라 함께 허용한다)
 */
export function canAutoMarkShippingPaid(current?: string | null): boolean {
  const v = String(current ?? "").trim();
  return v === "" || v === SHIPPING_STATUS_AWAITING || v === "PENDING";
}

/**
 * 상태 라벨.
 * 계좌 입금 주문서에서는 '결제' 대신 '입금' 이라고 부른다(화면 다른 곳과 같은 말).
 */
export function shippingStatusLabel(v?: string | null, isCard: boolean = true): string {
  const base = SHIPPING_STATUS_OPTIONS.find((s) => s.value === v)?.label ?? "결제 대기";
  return isCard ? base : base.replace("결제", "입금");
}

/**
 * 주문서 제목 = "작성 날짜 + 닉네임 주문건"
 *  - 닉네임만 있으면            → "08.27 슈니 주문건"
 *  - 닉네임이 없으면 이름으로   → "08.27 김영희 주문건"
 *  - 둘 다 있으면 닉네임(이름)  → "08.27 슈니(김영희) 주문건"
 *
 * 방송 날짜는 주문서를 작성하는 날짜를 기준으로 한다 (한국 시간).
 */
export function buildOrderTitle(input: {
  date?: Date | string | null;
  nickname?: string | null;
  name?: string | null;
}): string {
  const nickname = String(input.nickname ?? "").trim();
  const name = String(input.name ?? "").trim();

  let who: string;
  if (nickname && name) who = `${nickname}(${name})`;
  else if (nickname) who = nickname;
  else if (name) who = name;
  else who = "구매자";

  return `${formatOrderDate(input.date)} ${who} 주문건`;
}

/** 한국 시간 기준 MM.DD */
export function formatOrderDate(date?: Date | string | null): string {
  const d = date ? new Date(date) : new Date();
  const safe = Number.isNaN(d.getTime()) ? new Date() : d;
  const parts = new Intl.DateTimeFormat("ko-KR", {
    timeZone: "Asia/Seoul",
    month: "2-digit",
    day: "2-digit",
  })
    .format(safe)
    .replace(/[^0-9]/g, " ")
    .trim()
    .split(/\s+/);
  const [mm, dd] = parts;
  return `${mm}.${dd}`;
}

/** 카드 결제 링크 토큰 (URL 안전, 추측 불가) */
export function generatePayToken(): string {
  const bytes = new Uint8Array(24);
  if (typeof globalThis.crypto?.getRandomValues === "function") {
    globalThis.crypto.getRandomValues(bytes);
  } else {
    for (let i = 0; i < bytes.length; i++) bytes[i] = Math.floor(Math.random() * 256);
  }
  return Array.from(bytes)
    .map((b) => b.toString(16).padStart(2, "0"))
    .join("");
}
