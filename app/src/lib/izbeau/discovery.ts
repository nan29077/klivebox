export type DirectoryView = "card" | "list";
export type DirectorySeller = {
  slug: string;
  shopName: string;
  shopLogo: string | null;
  shopBanner: string | null;
  shopDescription?: string | null;
  category: string | null;
  mood: string | null;
  totalFans: number;
  _count: { shopProducts: number; fans: number };
  displayImages?: string[];
  products?: {
    id: string;
    name: string;
    thumbnail: string | null;
    basePrice: number;
    slug: string;
  }[];
  tags?: string[];
  isNew?: boolean;
  isLive?: boolean;
  liveInfo?: { shareCode: string; title: string; viewerCount: number } | null;
  /** 라이브 스튜디오(라이브 송출 입구) 코드 — 방송 중·예약·최근 방송 순. 없으면 "방송 준비 중" */
  studioCode?: string | null;
};
export type DirectoryLive = {
  code: string;
  title: string;
  thumbnail: string | null;
  startedAt: string | null;
  viewerCount: number;
  seller: { name: string; slug: string; logo: string | null; category: string };
  /** 채널 방송의 진행 셀러(2026-12-08 2차) */
  appear?: { name: string; image: string | null; slug: string } | null;
  productCount: number;
  demo: boolean;
};
export type LiveSellerResult = {
  id: string;
  slug: string;
  shopName: string;
  profileImage: string | null;
  mood: string | null;
  isLive: boolean;
  liveShareCode: string | null;
  liveLink: string | null;
  studioCode?: string | null;
};
export function isDiscoveryPath(path: string) {
  return path === "/live" || path === "/sellers";
}
export function filterDirectorySellers(
  sellers: DirectorySeller[],
  query: string,
  category: string,
  liveOnly: boolean,
) {
  const q = query.trim().toLocaleLowerCase("ko-KR");
  return sellers.filter(
    (s) =>
      (!liveOnly || s.isLive) &&
      (!category || s.category === category) &&
      (!q ||
        [
          s.shopName,
          s.shopDescription,
          s.category,
          s.mood,
          ...(s.tags ?? []),
        ].some((t) => t?.toLocaleLowerCase("ko-KR").includes(q))),
  );
}
export function liveWatchHref(live: DirectoryLive, loggedIn: boolean) {
  return live.demo
    ? "/live"
    : "/live/" + encodeURIComponent(live.code) + (loggedIn ? "/watch" : "");
}
// 라이브 카드의 셀러 프로필 (2026-11-24): 방송 중이면 시청 화면(로그인 전에는 송출 입구),
// 예시 방송은 실제 셀러가 없어 셀러샵 목록으로 보낸다.
export function liveSellerHome(live: DirectoryLive, loggedIn: boolean) {
  return live.demo ? "/sellers" : liveWatchHref(live, loggedIn);
}
/** 라이브 송출 입구 주소. 코드가 없으면 null("방송 준비 중") */
export function liveStudioHref(code: string | null | undefined) {
  return code ? "/live/" + encodeURIComponent(code) : null;
}
export function safeExternalLive(value: string | null): string | null {
  try {
    const u = new URL(value ?? "");
    return /^(https?:)$/.test(u.protocol) ? u.href : null;
  } catch {
    return null;
  }
}
export function directoryCount(n: number) {
  return n >= 10000
    ? (n / 10000).toFixed(1).replace(/\.0$/, "") + "만"
    : n.toLocaleString("ko-KR");
}
