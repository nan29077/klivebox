/**
 * 구매자 결제창(/checkout)에 보여줄 결제수단.
 *
 * 셀러가 설정에서 켜 둔 것만 결제창에 나온다. 값은 SellerProfile.enabledPayMethods 에
 * JSON 배열로 저장한다. 비어 있거나 한 번도 저장하지 않은 셀러는 기본값(카드+간편계좌).
 *
 * ★ PG 구분(lib/pgProvider.ts)과는 다른 축이다.
 *   여기는 "구매자에게 어떤 버튼을 보여줄지", pgProvider 는 "결제가 어느 PG 를 거쳤는지".
 *
 * 화면·서버 양쪽에서 쓰므로 React·Prisma 를 import 하지 않는다.
 */

export const PAY_METHOD = {
  /** SeedPay 카드 결제창 (네이버페이 포함) */
  CARD: "CARD",
  /** ONGI 간편계좌 */
  BANK: "BANK",
  /** 알리페이 — 아론 Sunrate (lib/aron.ts) */
  ALIPAY: "ALIPAY",
  /** 유니온페이 — 아론 Sunrate (lib/aron.ts) */
  UNIONPAY: "UNIONPAY",
} as const;

export type PayMethod = (typeof PAY_METHOD)[keyof typeof PAY_METHOD];

export interface PayMethodDef {
  value: PayMethod;
  label: string;
  description: string;
  /** false 면 '준비중' — 셀러가 켤 수 없고 결제창에도 나오지 않는다. */
  available: boolean;
  /** 해외결제 — 키·SID·환율 설정이 끝나야 실제로 노출된다 (isAronReady) */
  foreign?: boolean;
}

export const PAY_METHOD_DEFS: PayMethodDef[] = [
  { value: PAY_METHOD.CARD, label: "카드결제", description: "신용/체크카드 · 네이버페이", available: true },
  { value: PAY_METHOD.BANK, label: "간편계좌", description: "계좌이체", available: true },
  { value: PAY_METHOD.ALIPAY, label: "알리페이", description: "支付宝 · 위안화·달러 결제", available: true, foreign: true },
  { value: PAY_METHOD.UNIONPAY, label: "유니온페이", description: "银联 · 위안화·달러 결제", available: true, foreign: true },
];

export const DEFAULT_PAY_METHODS: PayMethod[] = [PAY_METHOD.CARD, PAY_METHOD.BANK];

const AVAILABLE = new Set<string>(PAY_METHOD_DEFS.filter((d) => d.available).map((d) => d.value));

/**
 * 셀러가 고른 값 중 실제로 쓸 수 있는 것만 남긴다 (정의 순서 유지, 중복 제거).
 * 준비중·모르는 값은 버린다.
 */
export function cleanPayMethods(input: unknown): PayMethod[] {
  const list = Array.isArray(input) ? input.map((v) => String(v).trim().toUpperCase()) : [];
  return PAY_METHOD_DEFS.filter((d) => AVAILABLE.has(d.value) && list.includes(d.value)).map(
    (d) => d.value,
  );
}

/**
 * DB 에 저장된 JSON 문자열을 결제창에 보여줄 목록으로 바꾼다.
 * 저장값이 없거나 걸러서 하나도 안 남으면 기본값 — 결제수단이 0개인 결제창은 만들지 않는다.
 */
export function parseEnabledPayMethods(raw: string | null | undefined): PayMethod[] {
  let parsed: unknown = null;
  if (raw) {
    try {
      parsed = JSON.parse(raw);
    } catch {
      parsed = null;
    }
  }
  const cleaned = cleanPayMethods(parsed);
  return cleaned.length > 0 ? cleaned : [...DEFAULT_PAY_METHODS];
}

/**
 * 결제창에 실제로 보여줄 목록. 해외결제 설정이 안 끝났으면(foreignReady=false) 해외결제를 뺀다.
 * 다 빠져 0개가 되면 기본값으로 돌린다.
 */
export function visiblePayMethods(raw: string | null | undefined, foreignReady: boolean): PayMethod[] {
  const foreign = new Set<string>(PAY_METHOD_DEFS.filter((d) => d.foreign).map((d) => d.value));
  const list = parseEnabledPayMethods(raw).filter((m) => foreignReady || !foreign.has(m));
  return list.length > 0 ? list : [...DEFAULT_PAY_METHODS];
}

export function isPayMethodEnabled(raw: string | null | undefined, method: PayMethod): boolean {
  return parseEnabledPayMethods(raw).includes(method);
}
