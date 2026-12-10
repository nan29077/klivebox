// 최근 본 상품 (2026-11-24) — 이 기기 브라우저에만 저장한다(서버에 보내지 않음)
export type RecentItem = { id: string; name: string; image: string | null; price: number; at: number };
const KEY = "mall_recent_v1";
const MAX = 20;

export function readRecent(): RecentItem[] {
  try {
    const v = JSON.parse(window.localStorage.getItem(KEY) || "[]");
    return Array.isArray(v) ? v.filter((x) => x && typeof x.id === "string").slice(0, MAX) : [];
  } catch {
    return [];
  }
}
export function pushRecent(item: Omit<RecentItem, "at">) {
  try {
    const list = readRecent().filter((x) => x.id !== item.id);
    list.unshift({ ...item, at: Date.now() });
    window.localStorage.setItem(KEY, JSON.stringify(list.slice(0, MAX)));
  } catch {
    /* 저장소를 못 쓰는 브라우저는 건너뛴다 */
  }
}
export function clearRecent() {
  try {
    window.localStorage.removeItem(KEY);
  } catch {
    /* noop */
  }
}
