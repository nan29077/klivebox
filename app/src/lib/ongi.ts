// ONGI(온기) 간편 계좌결제 연동.
// 결제창 URL은 해시 라우터(/#/qr/{QR}) + ?checkout=pg 형식.
// 결제 완료 후 서버 통지(callback_url)는 JSON POST 로 전달되고,
// HMAC 서명이 없으므로 payment_code 기준 멱등 처리 + 금액 교차 검증을 사용한다.
//
// ★ 2026-11-26 위조 차단: 결제 완료 통지는 누구나 보낼 수 있는 주소라서
//   ① 보낸 곳 주소 검사(ONGI_CALLBACK_IPS 에 ONGI 서버 주소를 넣으면 그 주소만 받음)
//   ② 주문별 서명 값(t) — 결제창을 열 때 서버가 만든 값과 맞아야 함(남의 주문 위조 차단)
//   ③ 결제창을 연 구매자와 같은 접속 주소에서 온 통지는 거부
//   를 함께 쓴다. ①이 설정되기 전까지는 ②·③만 동작하므로, 실제 결제 통지 기록의 '보낸 곳'
//   주소를 확인해 ONGI_CALLBACK_IPS 에 넣어야 완전히 막힌다.
import crypto from "crypto";

const MID = process.env.ONGI_MID || "";
const API_KEY = process.env.ONGI_API_KEY || "";
const QR_CODE = process.env.ONGI_QR_CODE || "";
const PAY_URL = (process.env.ONGI_PAY_URL || "https://pay.ongi.site").replace(/\/$/, "");
const API_BASE = (process.env.ONGI_API_BASE || "https://www.ongi.site/api").replace(/\/$/, "");

export const ongiConfig = {
  mid: MID,
  apiKey: API_KEY,
  qrCode: QR_CODE,
  payUrl: PAY_URL,
  apiBase: API_BASE,
};

export function ensureOngiConfigured() {
  if (!QR_CODE) {
    throw new Error("ONGI 환경변수가 설정되지 않았습니다. (ONGI_QR_CODE)");
  }
  if (!ongiCallbackGuardReady()) {
    throw new Error("ONGI 통지 주소 제한(ONGI_CALLBACK_IPS)이 설정되지 않았습니다.");
  }
}

/**
 * 결제 완료 통지 위조 방지 준비 상태 (2026-12-07 점검 보완)
 * 통지 주소(callback_url)와 그 안의 서명 값은 결제창 주소에 실려 구매자 브라우저에 보인다.
 * 그래서 서명만으로는 위조를 막을 수 없고, 온기 서버 주소 제한(ONGI_CALLBACK_IPS)이 꼭 있어야 한다.
 *  - 실서버(production): ONGI_CALLBACK_IPS 가 있어야 간편계좌 결제를 연다.
 *    온기 서버 주소를 알아내려고 첫 실결제를 해 볼 때만 ONGI_ALLOW_UNVERIFIED_CALLBACK=1 을 잠깐 켠다(통지 기록의 '보낸 곳' 확인 후 끄기).
 *  - 개발 서버: 검사하지 않는다.
 */
export function ongiCallbackGuardReady(): boolean {
  if (process.env.NODE_ENV !== "production") return true;
  if ((process.env.ONGI_CALLBACK_IPS || "").split(",").some((x) => x.trim())) return true;
  return process.env.ONGI_ALLOW_UNVERIFIED_CALLBACK === "1";
}

export interface OngiCheckoutParams {
  amount: number;
  name: string;
  phone: string;
  callbackUrl: string;
  returnUrl?: string;
}

// pay.ongi.site 는 해시 라우터를 쓰므로 # 뒤에 path/query 를 붙인다.
// 예: https://pay.ongi.site/#/qr/{QR}?checkout=pg&name=...&phone=...&amount=...
export function buildOngiCheckoutUrl(params: OngiCheckoutParams): string {
  ensureOngiConfigured();
  const phone = params.phone.replace(/[^0-9]/g, "");
  const query = new URLSearchParams({
    checkout: "pg",
    name: params.name,
    phone,
    amount: String(Math.round(params.amount)),
    callback_url: params.callbackUrl,
  });
  if (params.returnUrl) query.set("return_url", params.returnUrl);
  return `${PAY_URL}/#/qr/${encodeURIComponent(QR_CODE)}?${query.toString()}`;
}

// 콜백 본문 — 이메일 가이드의 JSON 예시.
// 결제수단·주문 여부에 따라 일부 필드는 null 일 수 있음.
export interface OngiCallbackPayload {
  event: string;          // "payment.completed"
  payment_code: string;   // "ONGI_…" — 외부 식별자 (멱등 키)
  order_code: string | null;
  organization_pk: number;
  state: string;          // "완료"
  division: string;       // "one_time" 등
  payment_amt: number;
  pay_price: number;
  discnt_price: number;
  payment_method: string; // "계좌결제"
  payment_type: string;   // "일반송금" 등
  auth_no?: string;
  tr_no?: string;
  tr_day?: string;        // "YYYYMMDD"
  tr_time?: string;       // "HHmmss"
  result_cd: string;      // "0" 이 성공
  result_msg?: string;
  member_name?: string;
  phone?: string;
  [k: string]: unknown;
}

export function isOngiCallbackSuccess(payload: OngiCallbackPayload): boolean {
  return (
    payload.event === "payment.completed" &&
    payload.state === "완료" &&
    payload.result_cd === "0"
  );
}

// ─── 통지 위조 차단 (2026-11-26) ───────────────────────────────

const CB_SECRET =
  process.env.ONGI_CALLBACK_SECRET || process.env.AUTH_SECRET || process.env.NEXTAUTH_SECRET || "";

/** 결제창을 열 때 callback_url 에 붙이는 주문별 서명 값 */
export function ongiCallbackToken(orderId: string): string {
  if (!CB_SECRET) return "";
  return crypto.createHmac("sha256", CB_SECRET).update(`ongi-cb:${orderId}`).digest("hex").slice(0, 40);
}

export function verifyOngiCallbackToken(orderId: string, token: string | null | undefined): boolean {
  const expected = ongiCallbackToken(orderId);
  if (!expected || !token) return false;
  const a = Buffer.from(String(token));
  const b = Buffer.from(expected);
  return a.length === b.length && crypto.timingSafeEqual(a, b);
}

/**
 * 서버 앞단(nginx)이 붙인 접속 주소 후보 — x-real-ip 와 x-forwarded-for 의 맨 오른쪽 값.
 * (맨 왼쪽 값은 보내는 쪽이 마음대로 꾸밀 수 있어 쓰지 않는다)
 */
export function proxyClientIps(request: Request): string[] {
  const out: string[] = [];
  const real = (request.headers.get("x-real-ip") || "").trim();
  if (real) out.push(real);
  const xff = (request.headers.get("x-forwarded-for") || "").split(",").map((x) => x.trim()).filter(Boolean);
  const last = xff[xff.length - 1];
  if (last && !out.includes(last)) out.push(last);
  return out;
}

/**
 * 통지를 보낸 곳 확인. ONGI_CALLBACK_IPS="1.2.3.4,5.6.7.8" 이 있으면 주소 후보가 모두 그 안에 있어야 한다.
 * 설정이 없으면 검사하지 않는다(configured=false).
 */
export function ongiCallbackSource(request: Request): { ips: string[]; configured: boolean; allowed: boolean } {
  const ips = proxyClientIps(request);
  const allow = (process.env.ONGI_CALLBACK_IPS || "").split(",").map((x) => x.trim()).filter(Boolean);
  if (allow.length === 0) return { ips, configured: false, allowed: true };
  const allowed = ips.length > 0 && ips.every((ip) => allow.includes(ip.replace(/^::ffff:/, "")) || allow.includes(ip));
  return { ips, configured: true, allowed };
}

/** 결제창을 열 때 주문에 남기는 표시 — 이 표시가 있는 주문은 서명 값(t)이 맞는 통지만 받는다 */
export type OngiPrepareMarker = { ongiCb: "v1"; buyerIps: string[]; at: string };

export function buildOngiMarker(buyerIps: string[]): string {
  const m: OngiPrepareMarker = { ongiCb: "v1", buyerIps: buyerIps.slice(0, 4), at: new Date().toISOString() };
  return JSON.stringify(m);
}

export function readOngiMarker(pgAuthData: string | null | undefined): OngiPrepareMarker | null {
  if (!pgAuthData) return null;
  try {
    const v = JSON.parse(pgAuthData);
    return v && v.ongiCb === "v1" ? { ongiCb: "v1", buyerIps: Array.isArray(v.buyerIps) ? v.buyerIps.map(String) : [], at: String(v.at ?? "") } : null;
  } catch {
    return null;
  }
}
