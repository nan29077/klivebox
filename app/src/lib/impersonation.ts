import crypto from "crypto";

// 최고관리자 "임시 로그인" 용 단기 서명 토큰.
// - 관리자 전용 API(/api/admin/impersonate)에서만 발급되며,
//   NextAuth 의 "impersonate" credentials provider 가 서명/만료를 검증해 해당 유저로 로그인시킨다.
// 2026-11-26: 운영(production)에서는 서버 비밀 값이 없으면 임시 로그인을 쓰지 않는다(코드에 적힌 값으로 서명 금지)
const SECRET =
  process.env.AUTH_SECRET ||
  process.env.NEXTAUTH_SECRET ||
  (process.env.NODE_ENV === "production" ? "" : "klb-impersonation-secret-dev");
const DEFAULT_TTL_MS = 120_000; // 120초 (새 탭에서 로그인 완료까지 여유)

export function signImpersonationToken(userId: string, adminId: string, ttlMs: number = DEFAULT_TTL_MS): string {
  if (!SECRET) throw new Error("AUTH_SECRET 이 설정되지 않아 임시 로그인을 만들 수 없습니다.");
  const exp = Date.now() + ttlMs;
  const payload = `imp|${userId}|${adminId}|${exp}`;
  const sig = crypto.createHmac("sha256", SECRET).update(payload).digest("hex");
  return Buffer.from(`${payload}|${sig}`).toString("base64url");
}

export function verifyImpersonationToken(token: string): { userId: string; adminId: string } | null {
  if (!SECRET) return null;
  try {
    const decoded = Buffer.from(token, "base64url").toString("utf8");
    const parts = decoded.split("|");
    if (parts.length !== 5 || parts[0] !== "imp") return null;
    const [, userId, adminId, expStr, sig] = parts;
    const exp = Number(expStr);
    if (!userId || !adminId || userId === adminId || !Number.isSafeInteger(exp) || exp <= Date.now()) return null;
    const payload = `imp|${userId}|${adminId}|${expStr}`;
    const expected = crypto.createHmac("sha256", SECRET).update(payload).digest("hex");
    const a = Buffer.from(sig);
    const b = Buffer.from(expected);
    if (a.length !== b.length || !crypto.timingSafeEqual(a, b)) return null;
    return { userId, adminId };
  } catch {
    return null;
  }
}

// ── 파트너·에이전시 채널 방송실 들어가기/돌아오기 (2026-12-08, K 라이브 박스) ──
// 임시 로그인 토큰과 섞이지 않게 앞 글자(ch|)를 붙여 서명한다. back 이 있으면 '채널 방송실' 세션(돌아갈 계정 = back).
const CHANNEL_TTL_MS = 60_000;

export function signChannelToken(targetUserId: string, backUserId: string | null): string {
  if (!SECRET) throw new Error("AUTH_SECRET 이 설정되지 않아 채널 방송실에 들어갈 수 없어요.");
  const exp = Date.now() + CHANNEL_TTL_MS;
  const payload = `ch|${targetUserId}|${backUserId ?? "-"}|${exp}`;
  const sig = crypto.createHmac("sha256", SECRET).update(payload).digest("hex");
  return Buffer.from(`${payload}|${sig}`).toString("base64url");
}

export function verifyChannelToken(token: string): { userId: string; back: string | null } | null {
  if (!SECRET) return null;
  try {
    const parts = Buffer.from(token, "base64url").toString("utf8").split("|");
    if (parts.length !== 5 || parts[0] !== "ch") return null;
    const [, userId, back, expStr, sig] = parts;
    const expected = crypto.createHmac("sha256", SECRET).update(`ch|${userId}|${back}|${expStr}`).digest("hex");
    const a = Buffer.from(sig);
    const b = Buffer.from(expected);
    if (a.length !== b.length || !crypto.timingSafeEqual(a, b)) return null;
    if (Date.now() > Number(expStr)) return null;
    return { userId, back: back === "-" ? null : back };
  } catch {
    return null;
  }
}
