// 로그인 상태 재확인 (2026-12-03)
// - 정지(isActive=false)·삭제된 계정은 이미 로그인돼 있어도 로그아웃시키고,
//   DB 에서 역할이 바뀌면 로그인 정보에도 반영한다. lib/auth.ts 의 jwt 콜백에서 쓴다.
// - 요청마다 DB 를 읽지 않도록 서버 메모리에 60초 보관한다(계정당 분당 1회 조회).
// - DB 조회가 실패하면 "모름"(null)을 돌려준다 → 로그인 상태를 그대로 둔다(장애 때 전원 로그아웃 방지).
import { prisma } from "@/lib/prisma";

export const ACCOUNT_RECHECK_MS = 60_000;
const MAX_ENTRIES = 5000;

export type AccountSnapshot = {
  role: string;
  sellerSlug: string | null;
  brandId: string | null;
  middleAdminId: string | null;
};
/** "gone" = 정지됐거나 없는 계정, null = 확인 실패(모름) */
export type AccountState = AccountSnapshot | "gone" | null;

type Entry = { at: number; state: AccountSnapshot | "gone" };
type Store = { cache: Map<string, Entry>; inflight: Map<string, Promise<AccountState>> };

const g = globalThis as unknown as { __accountGuard?: Store };
const store: Store = (g.__accountGuard ??= { cache: new Map(), inflight: new Map() });

async function load(userId: string): Promise<AccountState> {
  try {
    const u = await prisma.user.findUnique({
      where: { id: userId },
      select: {
        isActive: true,
        role: true,
        sellerProfile: { select: { slug: true } },
        brandProfile: { select: { id: true } },
        middleAdminProfile: { select: { id: true } },
      },
    });
    const state: AccountSnapshot | "gone" =
      !u || !u.isActive
        ? "gone"
        : {
            role: String(u.role),
            sellerSlug: u.sellerProfile?.slug || null,
            brandId: u.brandProfile?.id || null,
            middleAdminId: u.middleAdminProfile?.id || null,
          };
    if (store.cache.size >= MAX_ENTRIES) {
      const now = Date.now();
      for (const [k, v] of store.cache) if (now - v.at >= ACCOUNT_RECHECK_MS) store.cache.delete(k);
      if (store.cache.size >= MAX_ENTRIES) store.cache.clear();
    }
    store.cache.set(userId, { at: Date.now(), state });
    return state;
  } catch (e) {
    console.error("[sessionGuard] 계정 상태 확인 실패 — 로그인 상태 유지", e);
    return null;
  }
}

/** 계정의 현재 상태(60초 보관). 같은 계정을 동시에 여러 번 물어도 DB 는 한 번만 읽는다. */
export async function accountState(userId: string): Promise<AccountState> {
  const hit = store.cache.get(userId);
  if (hit && Date.now() - hit.at < ACCOUNT_RECHECK_MS) return hit.state;
  const running = store.inflight.get(userId);
  if (running) return running;
  const p = load(userId).finally(() => store.inflight.delete(userId));
  store.inflight.set(userId, p);
  return p;
}

/** 정지·역할 변경 직후 부르면 다음 요청에서 바로 DB 를 다시 읽는다. */
export function forgetAccountState(userId: string) {
  store.cache.delete(userId);
}
