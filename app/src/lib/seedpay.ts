import crypto from "crypto";

const MID = process.env.SEEDPAY_MID || "";
const GID = process.env.SEEDPAY_GID || "";
const MERCHANT_KEY = process.env.SEEDPAY_MERCHANT_KEY || "";
const IS_PRODUCTION = process.env.SEEDPAY_IS_PRODUCTION === "true";

const PROD_BASE = "https://pay.seedpayments.co.kr";
const DEV_BASE = "https://devpay.seedpayments.co.kr";

export const seedpayConfig = {
  mid: MID,
  gid: GID,
  merchantKey: MERCHANT_KEY,
  isProduction: IS_PRODUCTION,
  baseUrl: IS_PRODUCTION ? PROD_BASE : DEV_BASE,
  // SeedPay 공식 샘플: PG JS는 운영/테스트 무관 항상 운영 서버 URL 사용
  pgJsUrl: `${PROD_BASE}/js/pgAsistant.js`,
};

export function ensureSeedpayConfigured() {
  if (!MID || !MERCHANT_KEY) {
    throw new Error("SeedPay 환경변수가 설정되지 않았습니다. (SEEDPAY_MID, SEEDPAY_MERCHANT_KEY)");
  }
}

export function sha256(...args: (string | number)[]) {
  return crypto.createHash("sha256").update(args.map(String).join(""), "utf8").digest("hex");
}

export function getEdiDate(date: Date = new Date()): string {
  const pad = (n: number) => String(n).padStart(2, "0");
  return (
    date.getFullYear().toString() +
    pad(date.getMonth() + 1) +
    pad(date.getDate()) +
    pad(date.getHours()) +
    pad(date.getMinutes()) +
    pad(date.getSeconds())
  );
}

// 결제창 요청용 해시: SHA256(mid + ediDate + goodsAmt + merchantKey)
export function buildPayRequestHash(ediDate: string, goodsAmt: number | string) {
  return sha256(seedpayConfig.mid, ediDate, goodsAmt, seedpayConfig.merchantKey);
}

// 인증 결과 signData 검증용: SHA256(tid + mid + ediDate + goodsAmt + ordNo + merchantKey)
export function buildSignVerifyHash(
  tid: string,
  mid: string,
  ediDate: string,
  goodsAmt: string,
  ordNo: string,
) {
  return sha256(tid, mid, ediDate, goodsAmt, ordNo, seedpayConfig.merchantKey);
}

/** 인증 성공 응답은 발급한 주문번호·가맹점·서명이 모두 일치해야 승인 요청으로 넘긴다. */
export function verifiedSeedpayResult(tid: string, mid: string, date: string, amount: string, ordNo: string, signature: string, issued: string[]) {
  if (!seedpayConfig.merchantKey || !mid || mid !== seedpayConfig.mid || !tid || !date || !/^\d+$/.test(amount) || !issued.includes(ordNo) || !/^[a-f\d]{64}$/i.test(signature)) return false;
  const expected = buildSignVerifyHash(tid, mid, date, amount, ordNo);
  return crypto.timingSafeEqual(Buffer.from(signature, "hex"), Buffer.from(expected, "hex"));
}

// 취소 요청용 해시: SHA256(mid + ediDate + tid + merchantKey)
export function buildCancelHash(mid: string, ediDate: string, tid: string) {
  return sha256(mid, ediDate, tid, seedpayConfig.merchantKey);
}

export interface SeedpayApprovalResult {
  resultCd: string;
  resultMsg: string;
  tid?: string;
  ordNo?: string;
  goodsAmt?: string;
  goodsNm?: string;
  appNo?: string;
  fnNm?: string;
  cardNo?: string;
  quotaMon?: string;
  trDt?: string;
  trTm?: string;
  // 결제 수단 코드 — 01: 신용카드, 02: 계좌이체, 03: 가상계좌
  method?: string;
  // 간편 결제사 코드 (간편결제가 아니면 공백). 코드표는 resolvePaymentMethod 참조.
  ezpAuthCd?: string;
  [k: string]: any;
}

/**
 * 결제 결과로 받은 승인·망취소 주소가 시드페이 주소인지 확인 (2026-11-24 결제 위조 차단).
 * 결제 결과 폼은 누구나 우리 서버로 보낼 수 있으므로, 받은 주소를 그대로 호출하면
 * 가짜 승인 서버가 "성공"을 돌려줘 결제 없이 결제 완료가 될 수 있다.
 * - https 이고 seedpayments.co.kr 도메인일 때만 호출한다
 * - 운영 설정(SEEDPAY_IS_PRODUCTION=true)에서는 테스트 서버(dev...) 주소를 거부한다
 */
export function isSeedpayUrl(raw: string): boolean {
  try {
    const u = new URL(String(raw || ""));
    if (u.protocol !== "https:") return false;
    const host = u.hostname.toLowerCase();
    if (host !== "seedpayments.co.kr" && !host.endsWith(".seedpayments.co.kr")) return false;
    if (IS_PRODUCTION && host.startsWith("dev")) return false;
    return true;
  } catch {
    return false;
  }
}

export async function requestApproval(
  approvalUrl: string,
  params: Record<string, string>,
  expectedOrdNo?: string,
): Promise<SeedpayApprovalResult> {
  if (!isSeedpayUrl(approvalUrl)) throw new Error("승인 주소가 시드페이 주소가 아닙니다(위조 의심)");
  const body = new URLSearchParams(params).toString();
  const res = await fetch(approvalUrl, {
    redirect: "error",
    signal: AbortSignal.timeout(20_000),
    method: "POST",
    headers: { "Content-Type": "application/x-www-form-urlencoded" },
    body,
  });
  if (!res.ok) {
    throw new Error(`승인 요청 HTTP 오류: ${res.status}`);
  }
  const approval = (await res.json()) as SeedpayApprovalResult;
  if (approval.resultCd === "0000") {
    const order = approval.ordNo ?? approval.orderId;
    const amount = approval.goodsAmt ?? approval.amount;
    if ((approval.tid && approval.tid !== params.tid) || (order && expectedOrdNo && order !== expectedOrdNo) ||
        (amount != null && Number(amount) !== Number(params.goodsAmt)) || (approval.mid && approval.mid !== params.mid))
      throw new Error("승인 응답의 거래 정보가 인증 결과와 다릅니다.");
  }
  return approval;
}

// 망취소 결과. 결제 본 플로우를 막지 않기 위해 예외를 던지지 않고 결과만 돌려준다.
// 호출부에서 logPayment 로 남겨 실패 건을 수기 처리 대상으로 추적한다.
export interface SeedpayNetCancelOutcome {
  ok: boolean;
  resultCd?: string;
  resultMsg?: string;
  error?: string;
}

// 망취소 요청. 가맹점 연동 가이드 v0.9.8 §3.2 기준 필수값:
// tid, mid, ccMsg, ediDate, hashString(SHA256(mid + ediDate + tid + 가맹점키)).
// 예전에는 tid/mid 만 보내서 1604(필수입력값 미입력)로 전량 실패하고 있었다.
export async function requestNetCancel(
  netCancelUrl: string,
  tid: string,
  mid: string,
  ccMsg = "승인 요청 오류 망취소",
): Promise<SeedpayNetCancelOutcome> {
  // 인증 응답의 mid 가 비어 오는 경우를 대비해 설정값으로 보정한다.
  // hashString 은 여기서 확정한 mid 로 만들어야 검증(3174)을 통과한다.
  const effectiveMid = mid || seedpayConfig.mid;
  const ediDate = getEdiDate();
  if (!isSeedpayUrl(netCancelUrl)) return { ok: false, error: "망취소 주소가 시드페이 주소가 아님" };

  try {
    const body = new URLSearchParams({
      tid,
      mid: effectiveMid,
      ccMsg: ccMsg.slice(0, 100), // 취소 사유 최대 100자
      ediDate,
      hashString: buildCancelHash(effectiveMid, ediDate, tid),
    }).toString();

    const res = await fetch(netCancelUrl, {
      redirect: "error",
      signal: AbortSignal.timeout(20_000),
      method: "POST",
      headers: { "Content-Type": "application/x-www-form-urlencoded" },
      body,
    });
    if (!res.ok) {
      return { ok: false, error: `망취소 HTTP 오류: ${res.status}` };
    }

    const data = (await res.json()) as SeedpayCancelResult;
    return {
      ok: data.resultCd === "0000",
      resultCd: data.resultCd,
      resultMsg: data.resultMsg,
    };
  } catch (e: any) {
    // 망취소 실패는 결제 흐름을 막지 않는다 (수기처리 대상).
    return { ok: false, error: e?.message ?? "unknown" };
  }
}

// 승인 응답의 method(01/02/03) 코드 → Order.paymentMethod 저장값 (lib/payment.ts 라벨 키)
const SEEDPAY_METHOD_CODES: Record<string, string> = {
  "01": "CARD",
  "02": "BANK",
  "03": "VBANK",
};

// 간편 결제사 코드표 (가맹점 연동 가이드 v0.9.8 §8)
const SEEDPAY_EASYPAY_CODES: Record<string, string> = {
  "01": "SAMSUNGPAY",
  "02": "KAKAOPAY",
  "03": "PAYCO",
  "05": "NAVERPAY",
  "06": "SSGPAY",
  "07": "LPAY",
  "10": "KPAY",
  "11": "TOSS",
  "12": "CHAIPAY",
  "13": "APPLEPAY",
};

// 승인 응답에서 실제 결제수단을 뽑아낸다.
// ezpAuthCd 는 간편결제로 승인된 경우에만 채워지고 일반 카드결제면 공백이다.
// method 를 못 읽은 경우에만 CARD 로 떨어뜨린다 (SeedPay 결제창은 카드가 기본).
export function resolvePaymentMethod(approval: {
  method?: string | null;
  ezpAuthCd?: string | null;
}): string {
  const ezp = (approval.ezpAuthCd ?? "").trim();
  if (ezp) return SEEDPAY_EASYPAY_CODES[ezp] ?? "EASYPAY";
  const method = (approval.method ?? "").trim();
  return SEEDPAY_METHOD_CODES[method] ?? "CARD";
}

export interface SeedpayCancelResult {
  resultCd: string;
  resultMsg: string;
  tid?: string;
  otid?: string;
  ordNo?: string;
  ccAmt?: string;
  trxStCd?: string;
  partCanFlg?: string;
  trDt?: string;
  trTm?: string;
  appNo?: string;
  [k: string]: any;
}

export async function requestCancel(input: {
  tid: string;
  ccAmt: number | string;
  ccMsg: string;
  partCanFlg?: "0" | "1";
}): Promise<SeedpayCancelResult> {
  ensureSeedpayConfigured();
  const ediDate = getEdiDate();
  const mid = seedpayConfig.mid;
  const hashString = buildCancelHash(mid, ediDate, input.tid);

  const body = new URLSearchParams({
    tid: input.tid,
    mid,
    ccAmt: String(input.ccAmt),
    ccMsg: input.ccMsg,
    partCanFlg: input.partCanFlg ?? "0",
    ediDate,
    hashString,
  }).toString();

  const res = await fetch(`${seedpayConfig.baseUrl}/payment/v1/cancel`, {
    redirect: "error",
    signal: AbortSignal.timeout(20_000),
    method: "POST",
    headers: { "Content-Type": "application/x-www-form-urlencoded" },
    body,
  });
  if (!res.ok) throw new Error(`취소 요청 HTTP 오류: ${res.status}`);
  const data: SeedpayCancelResult = await res.json();
  return data;
}

/**
 * 시드페이에 넘기는 표시용 문자열(goodsNm·ordNm) 정제.
 *
 * 2026-10-26 사고: 주문자명 "솔잎💕💖" 처럼 이모지(4바이트 문자)가 섞인 상품명·주문자명을
 * 넘기면 시드페이가 결제 요청을 거부하고 존재하지 않는 경로로 보내 Whitelabel 404 가 떴다.
 * 결제창이 열리지도 않으므로 구매자는 원인을 알 수 없다.
 *
 *   · 기본 다국어 평면 밖의 문자(이모지 등 서로게이트 쌍) 제거
 *   · 이모지 변형 선택자·결합 기호·제로폭 문자·제어 문자 제거
 *   · 공백 정리 후 길이 제한. 다 지워져 비면 대체 문구를 쓴다.
 */
export function sanitizePgText(value: unknown, max: number, fallback: string): string {
  const cleaned = String(value ?? "")
    // 서로게이트 쌍(이모지 등 U+10000 이상) — 짝이 깨진 서로게이트도 함께 지운다
    .replace(/[\uD800-\uDFFF]/g, "")
    // 이모지 변형 선택자·결합 문자·제로폭·BOM·제어 문자
    .replace(/[︀-️​-‍⁠﻿⃐-⃿\u0000-\u001F\u007F]/g, "")
    // BMP 안의 기호 이모지(☀ ♥ ✔ 등)도 안전하게 걷어낸다
    .replace(/[☀-➿⬀-⯿]/g, "")
    .replace(/\s+/g, " ")
    .trim();
  return (cleaned || fallback).slice(0, max);
}
