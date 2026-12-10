import { createHash, randomBytes, timingSafeEqual } from "crypto";
import { getSettingsMap } from "@/lib/settings";
import { ARON_CURRENCIES, ARON_RATE_KEYS, type AronCurrency, type AronRates } from "@/lib/aronCurrency";

export * from "@/lib/aronCurrency";

/**
 * 아론그룹 Sunrate(중국결제) — 알리페이·유니온페이.
 * 매뉴얼: https://man-g.aronhub.com/apis/aron-cn-api/ (openapi.json)
 *
 * 흐름
 *  1) POST /create-order → payUrl 수신 → 구매자를 payUrl 로 이동
 *  2) 결제 끝나면 PG 가 backUrl 로 결과 통지(POST JSON, 서명 있음) — 주문 확정은 여기서만 한다
 *  3) 구매자는 frontUrl 로 돌아온다(GET 쿼리, 서명 없음) — 화면 안내용으로만 쓴다
 *  4) 환불은 POST /refund → 결과는 환불 backUrl 로 비동기 통지. 금액 지정이 없어 전액 환불만 된다.
 *
 * 서명: sha256(원문 JSON 본문 + nonce + secretKey) 를 hex 로, X-Signature / X-Nonce 헤더에 담는다.
 *       통지를 받을 때도 같은 규칙으로 검증한다.
 *
 * 통화: CNY·USD 중 구매자가 고른다. 상품가는 원화라 관리자 설정 고정환율(1 단위 당 원)로 나눠 청구한다.
 *       통화마다 SID 가 따로 있고, 환율·SID 가 모두 있는 통화만 결제창에 노출한다.
 *       청구한 금액·통화·환율은 주문 pgAuthData 에 남겨 통지 금액 검증과 사후 확인에 쓴다.
 */

export const ARON_PROVIDER = "aron";

export type AronMethod = "ALIPAY" | "UNIONPAY";

const PG_METHOD: Record<AronMethod, { paymentMethod: string; consumerArea: string }> = {
  // 알리페이는 중국 본토 지갑 기준, 유니온페이는 전 세계 카드
  ALIPAY: { paymentMethod: "alipay", consumerArea: "CN" },
  UNIONPAY: { paymentMethod: "unionpay", consumerArea: "WW" },
};

export const aronConfig = {
  get isProduction() {
    return process.env.ARON_IS_PRODUCTION === "true";
  },
  get apiBase() {
    return this.isProduction
      ? "https://ap-api.aronhub.com/aron-cn"
      : "https://testapi2.aronhub.com/aron-cn";
  },
  get secretKey() {
    return process.env.ARON_SECRET_KEY || "";
  },
  /** CNY 는 ARON_SID_ALIPAY / ARON_SID_UNIONPAY, USD 는 뒤에 _USD 가 붙은 변수 */
  sid(method: AronMethod, currency: AronCurrency): string {
    const base = method === "ALIPAY" ? "ARON_SID_ALIPAY" : "ARON_SID_UNIONPAY";
    return process.env[currency === "CNY" ? base : `${base}_${currency}`] || "";
  },
  /** 두 결제수단 SID 가 모두 있는 통화 */
  get currenciesWithSid(): AronCurrency[] {
    return ARON_CURRENCIES.filter((c) => !!this.sid("ALIPAY", c) && !!this.sid("UNIONPAY", c));
  },
};

/** 관리자가 저장한 통화별 환율 (없으면 키 없음) */
export async function getAronRates(): Promise<AronRates> {
  const map = await getSettingsMap();
  const rates: AronRates = {};
  for (const c of ARON_CURRENCIES) {
    const n = parseFloat(map[ARON_RATE_KEYS[c]] ?? "");
    if (Number.isFinite(n) && n > 0) rates[c] = n;
  }
  return rates;
}

/** 지금 결제 가능한 통화별 환율 — 키·SID·환율이 모두 있는 통화만 담는다. */
export async function getAronUsableRates(): Promise<AronRates> {
  if (!aronConfig.secretKey) return {};
  const rates = await getAronRates();
  const usable: AronRates = {};
  for (const c of aronConfig.currenciesWithSid) {
    if (rates[c]) usable[c] = rates[c];
  }
  return usable;
}

/** 결제 가능한 통화가 하나라도 있어야 결제창에 노출한다. */
export async function isAronReady(): Promise<boolean> {
  return Object.keys(await getAronUsableRates()).length > 0;
}


export function signAronBody(rawBody: string, nonce: string): string {
  return createHash("sha256").update(rawBody + nonce + aronConfig.secretKey, "utf8").digest("hex");
}

export function verifyAronSignature(rawBody: string, nonce: string | null, signature: string | null): boolean {
  if (!nonce || !signature || !aronConfig.secretKey) return false;
  const expected = Buffer.from(signAronBody(rawBody, nonce), "utf8");
  const given = Buffer.from(signature.trim().toLowerCase(), "utf8");
  return expected.length === given.length && timingSafeEqual(expected, given);
}

export interface AronResponse {
  respCode: string;
  respMsg: string;
  payUrl?: string;
  [k: string]: unknown;
}

async function post(path: string, body: Record<string, unknown>): Promise<AronResponse> {
  const raw = JSON.stringify(body);
  const nonce = randomBytes(8).toString("hex");
  const res = await fetch(`${aronConfig.apiBase}${path}`, {
    method: "POST",
    headers: {
      "Content-Type": "application/json",
      "X-Nonce": nonce,
      "X-Signature": signAronBody(raw, nonce),
    },
    body: raw,
    cache: "no-store",
    ...(path === "/refund" ? { signal: AbortSignal.timeout(15_000) } : {}),
  });
  const text = await res.text();
  try {
    return JSON.parse(text) as AronResponse;
  } catch {
    return { respCode: `HTTP${res.status}`, respMsg: text.slice(0, 200) || "응답 파싱 실패" };
  }
}

/** PG 가 금지한 특수문자(#, &, +) 제거 후 길이 제한 */
export function cleanAronText(s: string, max: number): string {
  const v = s.replace(/[#&+]/g, " ").replace(/\s+/g, " ").trim();
  return (v || "상품").slice(0, max);
}

export interface AronCreateOrderInput {
  method: AronMethod;
  currency: AronCurrency;
  orderNum: string;
  amount: string;
  isMobile: boolean;
  osType: "IOS" | "ANDROID" | "WINDOWS" | "MAC" | "OTHER";
  userIP: string;
  userID: string;
  goodsInfo: string;
  items: { name: string; quantity: number }[];
  frontUrl: string;
  backUrl: string;
  name?: string;
}

export async function aronCreateOrder(input: AronCreateOrderInput): Promise<AronResponse> {
  const m = PG_METHOD[input.method];

  // detailInfo 는 400자 제한 — 넘치면 뒤 품목부터 덜어낸다.
  const details = input.items.map((i) => ({
    goods_name: cleanAronText(i.name, 60),
    quantity: String(i.quantity),
  }));
  let detailInfo = JSON.stringify(details);
  while (detailInfo.length > 400 && details.length > 1) {
    details.pop();
    detailInfo = JSON.stringify(details);
  }
  if (detailInfo.length > 400) {
    detailInfo = JSON.stringify([{ goods_name: cleanAronText(input.goodsInfo, 60), quantity: "1" }]);
  }

  return post("/create-order", {
    sId: aronConfig.sid(input.method, input.currency),
    tradeFrom: input.isMobile ? "H5" : "WEB",
    paymentMethod: m.paymentMethod,
    consumerArea: m.consumerArea,
    orderNum: input.orderNum,
    orderAmount: input.amount,
    orderCurrency: input.currency,
    frontUrl: input.frontUrl,
    backUrl: input.backUrl,
    goodsInfo: cleanAronText(input.goodsInfo, 60),
    detailInfo,
    osType: input.osType,
    userIP: input.userIP,
    userID: input.userID.slice(0, 64),
    ...(input.name ? { name: input.name } : {}),
  });
}

/** 전액 환불 요청. respCode 00(완료)·04(처리중) 이면 접수된 것으로 본다. */
export async function aronRefund(params: {
  sid: string;
  origOrderNum: string;
  backUrl: string;
  refundOrderNum: string;
}): Promise<AronResponse & { refundOrderNum: string }> {
  const refundOrderNum = params.refundOrderNum;
  const res = await post("/refund", {
    sId: params.sid,
    orderNum: refundOrderNum,
    origOrderNum: params.origOrderNum,
    backUrl: params.backUrl,
  });
  return { ...res, refundOrderNum };
}

export function isAronRefundAccepted(respCode: string): boolean {
  return respCode === "00" || respCode === "04";
}

const RESP_MESSAGES: Record<string, string> = {
  "61": "해외결제 한도를 초과했습니다.",
  R0: "결제사 위험 심사로 거절되었습니다.",
  Z4: "결제사에 서버 IP 가 등록되지 않았습니다.",
  Z5: "이미 환불된 결제입니다.",
};

export function aronErrorMessage(r: { respCode?: string; respMsg?: string }): string {
  const code = r.respCode ?? "?";
  return RESP_MESSAGES[code] ?? `해외결제 오류 [${code}] ${r.respMsg ?? ""}`.trim();
}

export function detectOsType(ua: string): AronCreateOrderInput["osType"] {
  if (/iPhone|iPad|iPod/i.test(ua)) return "IOS";
  if (/Android/i.test(ua)) return "ANDROID";
  if (/Windows/i.test(ua)) return "WINDOWS";
  if (/Macintosh|Mac OS X/i.test(ua)) return "MAC";
  return "OTHER";
}

/** 주문 pgAuthData 에 남겨 두는 청구 정보 */
export interface AronChargeInfo {
  method: AronMethod;
  sid: string;
  currency: AronCurrency;
  amount: string;
  krw: number;
  /** 1 currency 당 원 */
  krwPerUnit: number;
}

export function readAronCharge(pgAuthData: string | null | undefined): AronChargeInfo | null {
  if (!pgAuthData) return null;
  try {
    const v = JSON.parse(pgAuthData)?.aron;
    return v && v.method && v.amount ? (v as AronChargeInfo) : null;
  } catch {
    return null;
  }
}

/**
 * 결제 완료된 아론 주문을 전액 환불 요청한다 (취소 승인·결제취소 라우트 공용).
 * 아론 환불 API 는 금액을 받지 않아 부분취소가 불가능하다 — 호출 측에서 막는다.
 */
export async function refundAronOrder(order: {
  orderNumber: string;
  pgAuthData: string | null;
  refundOrderNum: string;
}): Promise<{ ok: true; entry: Record<string, unknown> } | { ok: false; error: string; response?: unknown }> {
  const charge = readAronCharge(order.pgAuthData);
  if (!charge) return { ok: false, error: "해외결제 청구 정보를 찾을 수 없습니다." };

  const baseUrl = process.env.NEXT_PUBLIC_APP_URL || process.env.AUTH_URL || "";
  const res = await aronRefund({
    // 결제 때 쓴 SID 로 환불해야 한다(통화마다 SID 가 다르다).
    sid: charge.sid,
    origOrderNum: order.orderNumber,
    refundOrderNum: order.refundOrderNum,
    backUrl: `${baseUrl}/api/payments/aron/refund-callback`,
  });
  if (!isAronRefundAccepted(res.respCode)) {
    return { ok: false, error: aronErrorMessage(res), response: res };
  }
  return {
    ok: true,
    entry: {
      at: new Date().toISOString(),
      provider: ARON_PROVIDER,
      refundOrderNum: res.refundOrderNum,
      amount: charge.amount,
      currency: charge.currency,
      krw: charge.krw,
      respCode: res.respCode,
      respMsg: res.respMsg,
    },
  };
}
