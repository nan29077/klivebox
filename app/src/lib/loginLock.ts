// 로그인 실패 잠금 (2026-11-26 대표 결정: 5회 실패 시 10분)
//  - 같은 아이디(이메일)로 5번 틀리면 10분 동안 로그인 시도를 받지 않는다.
//  - 한 접속 주소에서 여러 아이디로 계속 틀리는 경우도 막는다(20번 실패 시 10분).
//  - 서버 메모리에 기록한다(서버 1대·프로그램 1개 기준). 서버를 다시 켜면 초기화된다.
import { clientIp } from "@/lib/simpleRateLimit";

export const LOGIN_MAX_FAILS = 5;
export const LOGIN_IP_MAX_FAILS = 20;
export const LOGIN_LOCK_MS = 10 * 60_000;
export const LOGIN_LOCKED_MSG = "로그인에 5번 실패해 10분 동안 로그인할 수 없어요. 잠시 후 다시 시도해 주세요.";

type Entry = { count: number; last: number; lockedUntil: number };
const fails = new Map<string, Entry>();

export type LoginLockKeys = { account: string; ip: string | null };

export function loginLockKeys(email: string, request?: Request | null): LoginLockKeys {
  let ip: string | null = null;
  try {
    ip = request ? clientIp(request) : null;
  } catch {
    ip = null;
  }
  return { account: `acc:${String(email || "").trim().toLowerCase()}`, ip: ip ? `ip:${ip}` : null };
}

function remaining(key: string | null, now: number): number {
  if (!key) return 0;
  const e = fails.get(key);
  if (!e) return 0;
  if (e.lockedUntil > now) return e.lockedUntil - now;
  if (e.lockedUntil && e.lockedUntil <= now) fails.delete(key); // 잠금이 끝나면 처음부터 다시 센다
  else if (now - e.last > LOGIN_LOCK_MS) fails.delete(key); // 마지막 실패 후 10분이 지나면 초기화
  return 0;
}

/** 잠겨 있으면 남은 시간(ms), 아니면 0 */
export function loginLockRemaining(keys: LoginLockKeys, now = Date.now()): number {
  return Math.max(remaining(keys.account, now), remaining(keys.ip, now));
}

export function loginLocked(keys: LoginLockKeys, now = Date.now()): boolean {
  return loginLockRemaining(keys, now) > 0;
}

function bump(key: string | null, max: number, now: number) {
  if (!key) return;
  const prev = fails.get(key);
  const e: Entry = prev && now - prev.last <= LOGIN_LOCK_MS && !(prev.lockedUntil && prev.lockedUntil <= now)
    ? prev
    : { count: 0, last: now, lockedUntil: 0 };
  e.count += 1;
  e.last = now;
  if (e.count >= max) e.lockedUntil = now + LOGIN_LOCK_MS;
  fails.set(key, e);
  if (fails.size > 20000) {
    for (const [k, v] of fails) if (v.lockedUntil < now && now - v.last > LOGIN_LOCK_MS) fails.delete(k);
  }
}

export function recordLoginFail(keys: LoginLockKeys, now = Date.now()) {
  bump(keys.account, LOGIN_MAX_FAILS, now);
  bump(keys.ip, LOGIN_IP_MAX_FAILS, now);
}

/** 로그인 성공 — 그 아이디의 실패 기록을 지운다(접속 주소 기록은 유지) */
export function clearLoginFails(keys: LoginLockKeys) {
  fails.delete(keys.account);
}
