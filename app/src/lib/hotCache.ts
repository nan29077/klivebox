// 짧은 서버 메모리 캐시 — 서버 전용.
//
// 라이브 시청 페이지처럼 수백~수천 명이 같은 데이터를 몇 초마다 다시 묻는 공개 조회용.
//  - ttlMs 동안은 DB 를 다시 읽지 않고 같은 결과를 돌려준다.
//  - 캐시가 비어 있을 때 동시에 들어온 요청은 하나의 DB 조회 결과를 함께 기다린다(중복 조회 방지).
//  - 앱은 pm2 단일 프로세스라 메모리 캐시로 충분하다. 프로세스를 여러 개로 늘리면 프로세스마다 따로 캐시된다
//    (TTL 이 짧아 데이터가 어긋나는 시간은 최대 ttlMs).
// 사용자별로 달라지는 데이터(로그인 정보 등)는 절대 여기 넣지 않는다.

type Entry = { value?: unknown; expiresAt: number; pending?: Promise<unknown> };

const g = globalThis as unknown as { __hotCache?: Map<string, Entry> };
const store: Map<string, Entry> = g.__hotCache ?? (g.__hotCache = new Map());

const MAX_ENTRIES = 2000;

export async function hotCached<T>(key: string, ttlMs: number, load: () => Promise<T>): Promise<T> {
  const now = Date.now();
  const hit = store.get(key);
  if (hit) {
    if (hit.pending) return hit.pending as Promise<T>;
    if (hit.expiresAt > now) return hit.value as T;
  }
  if (store.size >= MAX_ENTRIES) sweep(now);
  const pending = load().then(
    (value) => {
      // 그 사이 무효화됐으면(쓰기 발생) 이 결과는 저장하지 않는다
      if (store.get(key)?.pending === pending) store.set(key, { value, expiresAt: Date.now() + ttlMs });
      return value;
    },
    (err) => {
      if (store.get(key)?.pending === pending) store.delete(key);
      throw err;
    },
  );
  store.set(key, { expiresAt: 0, pending });
  return pending;
}

// 키가 prefix 로 시작하는 캐시를 모두 지운다 (쓰기 직후 호출 → 바로 다음 조회는 최신값)
export function invalidateHotCache(prefix: string): void {
  for (const key of Array.from(store.keys())) if (key.startsWith(prefix)) store.delete(key);
}

function sweep(now: number) {
  for (const [key, e] of Array.from(store)) if (!e.pending && e.expiresAt <= now) store.delete(key);
  // 그래도 넘치면 오래된 것부터 정리 (Map 은 삽입 순서 유지)
  for (const key of Array.from(store.keys())) {
    if (store.size < MAX_ENTRIES) break;
    store.delete(key);
  }
}
