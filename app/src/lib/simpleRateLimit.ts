// 가입 요청 횟수 제한 (2026-11-22) — 자동 프로그램이 계정을 대량으로 만드는 것을 막는다.
// 서버 메모리에 접속 주소(IP)별 기록을 잠깐 둔다. 서버를 다시 켜면 초기화된다(정상 사용자에게는 영향 없음).
// 접속 주소를 알 수 없으면(프록시 정보 없음) 제한하지 않는다 → 운영(nginx 뒤)에서만 동작.
const buckets = new Map<string, number[]>();

// 2026-11-26: 서버 앞단(nginx)이 직접 붙인 주소를 쓴다 — x-real-ip, 없으면 x-forwarded-for 의 맨 오른쪽 값.
//   (맨 왼쪽 값은 보내는 쪽이 마음대로 꾸밀 수 있어 횟수 제한을 피해 갈 수 있었다)
export function clientIp(req: Request): string | null {
  const real = req.headers.get("x-real-ip")?.trim() || "";
  if (real) return real;
  const xff = (req.headers.get("x-forwarded-for") || "").split(",").map((x) => x.trim()).filter(Boolean);
  return xff[xff.length - 1] || null;
}

/** 찾기·조회 API 공통 횟수 제한(IP 기준). 막아야 하면 안내 문구 */
export const LOOKUP_LIMIT_MSG = "짧은 시간에 요청이 많았어요. 10분 뒤에 다시 시도해 주세요.";
export function lookupBlocked(req: Request, scope: string, max = 5, windowMs = 10 * 60_000): string | null {
  const ip = clientIp(req);
  if (!ip) return null;
  return overLimit(`${scope}:${ip}`, max, windowMs) ? LOOKUP_LIMIT_MSG : null;
}

/** key 의 최근 windowMs 안 기록이 max 이상이면 true(막아야 함). record=true 면 이번 요청도 기록한다. */
export function overLimit(key: string, max: number, windowMs: number, record = true): boolean {
  const now = Date.now();
  const recent = (buckets.get(key) || []).filter((t) => now - t < windowMs);
  if (recent.length >= max) {
    buckets.set(key, recent);
    return true;
  }
  if (record) recent.push(now);
  buckets.set(key, recent);
  if (buckets.size > 5000) {
    for (const [k, v] of buckets) if (!v.some((t) => now - t < 24 * 60 * 60 * 1000)) buckets.delete(k);
  }
  return false;
}

/** 실제로 계정을 만든 뒤 기록(성공 횟수 제한용) */
export function recordHit(key: string) {
  const arr = buckets.get(key) || [];
  arr.push(Date.now());
  buckets.set(key, arr);
}

export const SIGNUP_LIMIT_MSG = "짧은 시간에 가입 요청이 많았어요. 잠시 후 다시 시도해 주세요.";

/** 가입 API 공통: 시도 30회/10분, 실제 가입 5건/10분·20건/하루 (IP 기준) */
export function signupBlocked(req: Request, scope: string): string | null {
  const ip = clientIp(req);
  if (!ip) return null;
  if (overLimit(`${scope}:try:${ip}`, 30, 10 * 60_000)) return SIGNUP_LIMIT_MSG;
  if (overLimit(`${scope}:ok10m:${ip}`, 5, 10 * 60_000, false)) return SIGNUP_LIMIT_MSG;
  if (overLimit(`${scope}:okday:${ip}`, 20, 24 * 60 * 60_000, false)) return SIGNUP_LIMIT_MSG;
  return null;
}
export function signupSucceeded(req: Request, scope: string) {
  const ip = clientIp(req);
  if (!ip) return;
  recordHit(`${scope}:ok10m:${ip}`);
  recordHit(`${scope}:okday:${ip}`);
}
