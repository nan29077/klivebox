// 최고관리자 Google OTP(TOTP, RFC 6238) 서버 전용 유틸.
// - 외부 TOTP 라이브러리 없이 node:crypto 로 HMAC-SHA1 기반 6자리·30초 코드를 생성/검증한다.
// - 시크릿은 AUTH_SECRET 로 파생한 키로 AES-256-GCM 암호화하여 User.totpSecret 에 저장한다.
// - 등록 전 임시 시크릿, 재사용 방지 카운터, 실패 횟수는 VerificationToken 테이블을 재사용해 보관한다.

import crypto from "crypto";
import QRCode from "qrcode";
import { prisma } from "@/lib/prisma";

import { isReadonlyPreview } from "@/lib/izbeau/readonly";
const local = globalThis as typeof globalThis & {
  izbeauTotp?: {
    records: Map<string, { token: string; expires: Date }>;
    secrets: Map<string, string>;
  };
};
const localState = () =>
  (local.izbeauTotp ??= { records: new Map(), secrets: new Map() });
export const resolveTotpSecret = (id: string, stored: string | null) =>
  isReadonlyPreview() ? (localState().secrets.get(id) ?? stored) : stored;
export const TOTP_ISSUER = "K LIVE BOX";
const TOTP_DIGITS = 6;
const TOTP_PERIOD = 30;
const TOTP_WINDOW = 1; // 앞뒤 1스텝(±30초) 허용
const PENDING_TTL_MS = 10 * 60 * 1000; // QR 등록 유효시간 10분
const FAIL_LIMIT = 10; // 잠금 전 허용 실패 횟수
const FAIL_LOCK_MS = 10 * 60 * 1000; // 실패 초과 시 잠금 시간

// ── Base32 (RFC 4648, 패딩 없음) ─────────────────────────────────────────────
const B32 = "ABCDEFGHIJKLMNOPQRSTUVWXYZ234567";

function base32Encode(buf: Buffer): string {
  let bits = 0;
  let value = 0;
  let out = "";
  for (const byte of buf) {
    value = (value << 8) | byte;
    bits += 8;
    while (bits >= 5) {
      out += B32[(value >>> (bits - 5)) & 31];
      bits -= 5;
    }
  }
  if (bits > 0) out += B32[(value << (5 - bits)) & 31];
  return out;
}

function base32Decode(str: string): Buffer {
  const clean = str.toUpperCase().replace(/[^A-Z2-7]/g, "");
  let bits = 0;
  let value = 0;
  const bytes: number[] = [];
  for (const ch of clean) {
    value = (value << 5) | B32.indexOf(ch);
    bits += 5;
    if (bits >= 8) {
      bytes.push((value >>> (bits - 8)) & 255);
      bits -= 8;
    }
  }
  return Buffer.from(bytes);
}

// ── TOTP 코어 ────────────────────────────────────────────────────────────────
function hotp(secretB32: string, counter: number): string {
  const key = base32Decode(secretB32);
  const msg = Buffer.alloc(8);
  msg.writeUInt32BE(Math.floor(counter / 0x100000000), 0);
  msg.writeUInt32BE(counter >>> 0, 4);
  const hmac = crypto.createHmac("sha1", key).update(msg).digest();
  const offset = hmac[hmac.length - 1] & 0x0f;
  const code =
    ((hmac[offset] & 0x7f) << 24) |
    ((hmac[offset + 1] & 0xff) << 16) |
    ((hmac[offset + 2] & 0xff) << 8) |
    (hmac[offset + 3] & 0xff);
  return String(code % 10 ** TOTP_DIGITS).padStart(TOTP_DIGITS, "0");
}

function currentCounter(now = Date.now()): number {
  return Math.floor(now / 1000 / TOTP_PERIOD);
}

export function generateTotpSecret(): string {
  return base32Encode(crypto.randomBytes(20));
}

/** 코드가 현재 ±window 스텝 안에서 일치하면 해당 카운터를, 아니면 null 을 반환 */
function matchTotp(secretB32: string, code: string): number | null {
  const clean = String(code || "").replace(/\D/g, "");
  if (clean.length !== TOTP_DIGITS) return null;
  const base = currentCounter();
  for (let i = -TOTP_WINDOW; i <= TOTP_WINDOW; i++) {
    const counter = base + i;
    const expected = Buffer.from(hotp(secretB32, counter));
    const actual = Buffer.from(clean);
    if (
      expected.length === actual.length &&
      crypto.timingSafeEqual(expected, actual)
    )
      return counter;
  }
  return null;
}

export function buildOtpauthUrl(
  secretB32: string,
  accountLabel: string,
): string {
  const label = encodeURIComponent(`${TOTP_ISSUER}:${accountLabel}`);
  const params = new URLSearchParams({
    secret: secretB32,
    issuer: TOTP_ISSUER,
    algorithm: "SHA1",
    digits: String(TOTP_DIGITS),
    period: String(TOTP_PERIOD),
  });
  return `otpauth://totp/${label}?${params.toString()}`;
}

export async function buildQrDataUrl(otpauthUrl: string): Promise<string> {
  return QRCode.toDataURL(otpauthUrl, {
    errorCorrectionLevel: "M",
    margin: 1,
    width: 220,
  });
}

// 수동 입력용 4자리 그룹 표기
export function formatManualKey(secretB32: string): string {
  return secretB32.replace(/(.{4})/g, "$1 ").trim();
}

// ── 시크릿 암호화 (AES-256-GCM, 키 = sha256(AUTH_SECRET)) ───────────────────
function encKey(): Buffer {
  const secret = isReadonlyPreview()
    ? process.env.IZBEAU_READONLY_TOTP_KEY
    : process.env.AUTH_SECRET || process.env.NEXTAUTH_SECRET;
  if (!secret)
    throw new Error(
      "AUTH_SECRET 이 설정되지 않아 OTP 시크릿을 보호할 수 없습니다.",
    );
  return crypto.createHash("sha256").update(secret, "utf8").digest();
}

export function encryptSecret(secretB32: string): string {
  const iv = crypto.randomBytes(12);
  const cipher = crypto.createCipheriv("aes-256-gcm", encKey(), iv);
  const ct = Buffer.concat([cipher.update(secretB32, "utf8"), cipher.final()]);
  const tag = cipher.getAuthTag();
  return `v1:${iv.toString("base64")}:${tag.toString("base64")}:${ct.toString("base64")}`;
}

export function decryptSecret(stored: string): string | null {
  try {
    const [v, ivB64, tagB64, ctB64] = stored.split(":");
    if (v !== "v1" || !ivB64 || !tagB64 || !ctB64) return null;
    const decipher = crypto.createDecipheriv(
      "aes-256-gcm",
      encKey(),
      Buffer.from(ivB64, "base64"),
    );
    decipher.setAuthTag(Buffer.from(tagB64, "base64"));
    const pt = Buffer.concat([
      decipher.update(Buffer.from(ctB64, "base64")),
      decipher.final(),
    ]);
    return pt.toString("utf8");
  } catch {
    return null;
  }
}

// ── VerificationToken 재사용 헬퍼 ────────────────────────────────────────────
const vt = () => (prisma as any).verificationToken;

async function getRecord(
  identifier: string,
): Promise<{ token: string; expires: Date } | null> {
  const r = isReadonlyPreview()
    ? localState().records.get(identifier)
    : await vt().findFirst({ where: { identifier } });
  if (!r) return null;
  if (r.expires.getTime() < Date.now()) {
    await deleteRecord(identifier);
    return null;
  }
  return r;
}

async function deleteRecord(identifier: string) {
  if (isReadonlyPreview()) {
    localState().records.delete(identifier);
    return;
  }
  await vt().deleteMany({ where: { identifier } });
}
async function setRecord(identifier: string, token: string, ttlMs: number) {
  if (isReadonlyPreview()) {
    localState().records.set(identifier, {
      token,
      expires: new Date(Date.now() + ttlMs),
    });
    return;
  }
  await deleteRecord(identifier);
  await vt().create({
    data: { identifier, token, expires: new Date(Date.now() + ttlMs) },
  });
}

const pendingId = (userId: string) => `totp-pending:${userId}`;
const lastCounterId = (userId: string, purpose?: string) =>
  purpose ? `totp-last:${userId}:${purpose}` : `totp-last:${userId}`;
const failId = (userId: string) => `totp-fail:${userId}`;

/** QR 등록용 임시 시크릿을 발급(또는 유효한 기존 것을 재사용)한다. */
export async function issuePendingSecret(userId: string): Promise<string> {
  const existing = await getRecord(pendingId(userId));
  if (existing) return existing.token.split(":")[1];
  const secret = generateTotpSecret();
  // token 컬럼은 @unique 이므로 userId 를 접두어로 붙여 충돌을 피한다
  await setRecord(pendingId(userId), `${userId}:${secret}`, PENDING_TTL_MS);
  return secret;
}

async function getPendingSecret(userId: string): Promise<string | null> {
  const r = await getRecord(pendingId(userId));
  return r ? r.token.split(":")[1] : null;
}

async function isLocked(userId: string): Promise<boolean> {
  const r = await getRecord(failId(userId));
  return Boolean(r && Number(r.token.split(":")[1]) >= FAIL_LIMIT);
}

async function recordFail(userId: string) {
  const r = await getRecord(failId(userId));
  const n = r ? Number(r.token.split(":")[1]) + 1 : 1;
  await setRecord(failId(userId), `${userId}:${n}`, FAIL_LOCK_MS);
}

async function clearFail(userId: string) {
  await deleteRecord(failId(userId));
}

export type TotpCheck =
  | { ok: true }
  | { ok: false; reason: "LOCKED" | "INVALID" | "NOT_ENROLLED" | "NO_PENDING" };

/**
 * 등록 완료된 최고관리자의 OTP 코드를 검증한다.
 * 같은 코드(카운터) 재사용을 막고, 10회 실패 시 10분간 잠근다.
 */
export async function verifyEnrolledTotp(
  userId: string,
  encryptedSecret: string,
  code: string,
  purpose?: string,
): Promise<TotpCheck> {
  if (await isLocked(userId)) return { ok: false, reason: "LOCKED" };
  const secret = decryptSecret(encryptedSecret);
  if (!secret) return { ok: false, reason: "NOT_ENROLLED" };

  const counter = matchTotp(secret, code);
  if (counter === null) {
    await recordFail(userId);
    return { ok: false, reason: "INVALID" };
  }
  const last = await getRecord(lastCounterId(userId, purpose));
  if (last && Number(last.token.split(":")[1]) >= counter) {
    await recordFail(userId);
    return { ok: false, reason: "INVALID" };
  }
  await setRecord(
    lastCounterId(userId, purpose),
    `${userId}:${counter}`,
    (TOTP_WINDOW + 2) * TOTP_PERIOD * 1000,
  );
  await clearFail(userId);
  return { ok: true };
}

/**
 * QR 등록 단계: 임시 시크릿으로 코드를 검증하고 성공 시 암호화하여 User 에 저장한다.
 */
export async function completeEnrollment(
  userId: string,
  code: string,
): Promise<TotpCheck> {
  if (await isLocked(userId)) return { ok: false, reason: "LOCKED" };
  const secret = await getPendingSecret(userId);
  if (!secret) return { ok: false, reason: "NO_PENDING" };

  const counter = matchTotp(secret, code);
  if (counter === null) {
    await recordFail(userId);
    return { ok: false, reason: "INVALID" };
  }
  if (isReadonlyPreview())
    localState().secrets.set(userId, encryptSecret(secret));
  else
    await prisma.user.update({
      where: { id: userId },
      data: { totpSecret: encryptSecret(secret) } as any,
    });
  await deleteRecord(pendingId(userId));
  await setRecord(
    lastCounterId(userId),
    `${userId}:${counter}`,
    (TOTP_WINDOW + 2) * TOTP_PERIOD * 1000,
  );
  await clearFail(userId);
  return { ok: true };
}
