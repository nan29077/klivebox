// 수기 정산 지급 전 휴대폰 문자 인증(OTP) 서버 전용 유틸.
// - 허용된 휴대폰 번호(ALLOWED_PHONES)로만 인증번호를 발송한다.
// - 인증번호는 발송 후 2분간만 유효하며, 검증 성공 시 즉시 소모(1회용)된다.
// - 저장소는 별도 테이블 추가 없이 기존 VerificationToken(verification_tokens) 테이블을 재사용한다.
//   identifier: "manual-settlement-otp:<adminId>", token: "<phone>:<sha256(code)>:<attempts>"

import crypto from "crypto";
import { prisma } from "@/lib/prisma";
import { normalizePhone, sendSms } from "@/lib/aligo";
import { logAligoSend } from "@/lib/aligoLog";

// 인증번호를 받을 수 있는 휴대폰 번호 (정규화된 숫자열)
export const ALLOWED_PHONES: readonly string[] = ["01032113179", "01092799058"];

export const OTP_TTL_MS = 2 * 60 * 1000; // 인증번호 유효시간 2분
const OTP_RESEND_COOLDOWN_MS = 30 * 1000; // 재발송 최소 간격 30초
const OTP_MAX_ATTEMPTS = 5; // 인증번호 오입력 허용 횟수
const OTP_PURPOSE = "MANUAL_SETTLEMENT_OTP";

function identifierFor(adminId: string) {
  return `manual-settlement-otp:${adminId}`;
}

function hashCode(adminId: string, phone: string, code: string) {
  return crypto
    .createHash("sha256")
    .update(`${adminId}|${phone}|${code}`, "utf8")
    .digest("hex");
}

function generateCode(): string {
  return String(crypto.randomInt(0, 1_000_000)).padStart(6, "0");
}

export function isAllowedPhone(raw: string | null | undefined): boolean {
  const phone = normalizePhone(raw);
  return Boolean(phone && ALLOWED_PHONES.includes(phone));
}

export function maskPhone(phone: string): string {
  return phone.replace(/^(\d{3})(\d+)(\d{4})$/, "$1****$3");
}

type OtpRecord = { identifier: string; token: string; expires: Date };

function parseToken(token: string): { phone: string; hash: string; attempts: number } | null {
  const [phone, hash, attempts] = token.split(":");
  if (!phone || !hash) return null;
  return { phone, hash, attempts: Number(attempts) || 0 };
}

async function findOtp(adminId: string): Promise<OtpRecord | null> {
  return (prisma as any).verificationToken.findFirst({
    where: { identifier: identifierFor(adminId) },
  });
}

async function deleteOtp(adminId: string) {
  await (prisma as any).verificationToken.deleteMany({
    where: { identifier: identifierFor(adminId) },
  });
}

export type SendOtpResult =
  | { ok: true; phone: string; maskedPhone: string; expiresAt: string }
  | { ok: false; error: string; status: number };

/**
 * 허용된 번호인지 확인 후 6자리 인증번호를 문자로 발송하고 2분 만료로 저장한다.
 */
export async function sendManualSettlementOtp(adminId: string, rawPhone: string): Promise<SendOtpResult> {
  const phone = normalizePhone(rawPhone);
  if (!phone) return { ok: false, error: "휴대폰 번호 형식이 올바르지 않습니다.", status: 400 };
  if (!ALLOWED_PHONES.includes(phone)) {
    return { ok: false, error: "인증이 허용되지 않은 휴대폰 번호입니다.", status: 403 };
  }

  // 재발송 쿨다운: 직전 발송 후 30초가 지나지 않았으면 거절
  const existing = await findOtp(adminId);
  if (existing) {
    const issuedAt = existing.expires.getTime() - OTP_TTL_MS;
    const elapsed = Date.now() - issuedAt;
    if (elapsed >= 0 && elapsed < OTP_RESEND_COOLDOWN_MS) {
      const wait = Math.ceil((OTP_RESEND_COOLDOWN_MS - elapsed) / 1000);
      return { ok: false, error: `${wait}초 후에 다시 발송할 수 있습니다.`, status: 429 };
    }
  }

  const code = generateCode();
  const expires = new Date(Date.now() + OTP_TTL_MS);

  const sms = await sendSms({
    receiver: phone,
    message: `[K 라이브 박스] 수기정산 인증번호는 [${code}] 입니다. 2분 이내에 입력해주세요.`,
    title: "K 라이브 박스 수기정산 인증",
  });

  await logAligoSend({
    kind: "SMS",
    purpose: OTP_PURPOSE,
    recipientCount: 1,
    acceptedCount: sms.ok ? 1 : 0,
    failCount: sms.ok ? 0 : 1,
    mids: sms.mid ? [sms.mid] : undefined,
    errorMessage: sms.ok ? null : sms.error,
  });

  if (!sms.ok) {
    console.error("[manual-settlement-otp] SMS 발송 실패", sms.error);
    return { ok: false, error: "인증번호 문자 발송에 실패했습니다. 잠시 후 다시 시도해주세요.", status: 502 };
  }

  // 문자 발송 성공 후에만 저장 (기존 인증번호는 폐기)
  await deleteOtp(adminId);
  await (prisma as any).verificationToken.create({
    data: {
      identifier: identifierFor(adminId),
      token: `${phone}:${hashCode(adminId, phone, code)}:0`,
      expires,
    },
  });

  return { ok: true, phone, maskedPhone: maskPhone(phone), expiresAt: expires.toISOString() };
}

export type VerifyOtpResult = { ok: true } | { ok: false; error: string; status: number };

/**
 * 인증번호를 검증한다. 성공 시 인증번호를 즉시 삭제(1회용)하고,
 * 만료·시도 횟수 초과 시에도 삭제하여 재발송을 유도한다.
 */
export async function verifyManualSettlementOtp(
  adminId: string,
  rawPhone: string,
  rawCode: string,
): Promise<VerifyOtpResult> {
  const phone = normalizePhone(rawPhone);
  const code = String(rawCode || "").replace(/\D/g, "");
  if (!phone || !ALLOWED_PHONES.includes(phone)) {
    return { ok: false, error: "인증이 허용되지 않은 휴대폰 번호입니다.", status: 403 };
  }
  if (code.length !== 6) return { ok: false, error: "인증번호 6자리를 입력해주세요.", status: 400 };

  const record = await findOtp(adminId);
  const parsed = record ? parseToken(record.token) : null;
  if (!record || !parsed) {
    return { ok: false, error: "발송된 인증번호가 없습니다. 인증번호를 먼저 발송해주세요.", status: 400 };
  }

  if (record.expires.getTime() < Date.now()) {
    await deleteOtp(adminId);
    return { ok: false, error: "인증번호가 만료되었습니다. 다시 발송해주세요.", status: 410 };
  }

  if (parsed.phone !== phone) {
    return { ok: false, error: "인증번호를 발송한 휴대폰 번호와 다릅니다.", status: 400 };
  }

  const expected = Buffer.from(parsed.hash, "hex");
  const actual = Buffer.from(hashCode(adminId, phone, code), "hex");
  const matched = expected.length === actual.length && crypto.timingSafeEqual(expected, actual);

  if (!matched) {
    const attempts = parsed.attempts + 1;
    if (attempts >= OTP_MAX_ATTEMPTS) {
      await deleteOtp(adminId);
      return {
        ok: false,
        error: "인증번호를 5회 이상 잘못 입력하여 폐기되었습니다. 다시 발송해주세요.",
        status: 410,
      };
    }
    await (prisma as any).verificationToken.update({
      where: { token: record.token },
      data: { token: `${parsed.phone}:${parsed.hash}:${attempts}` },
    });
    return {
      ok: false,
      error: `인증번호가 일치하지 않습니다. (${OTP_MAX_ATTEMPTS - attempts}회 남음)`,
      status: 400,
    };
  }

  // 1회용: 검증 성공 즉시 폐기
  await deleteOtp(adminId);
  return { ok: true };
}
