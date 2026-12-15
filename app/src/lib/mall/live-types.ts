export type MallLiveProduct = {
  id: string;
  name: string;
  thumbnail: string | null;
  price: number;
};
export type MallLiveView = {
  id: string;
  code: string;
  title: string;
  description: string | null;
  thumbnail: string | null;
  startedAt: string | null;
  viewerCount: number;
  seller: { name: string; slug: string; logo: string | null; category: string };
  /** 채널 방송의 진행 셀러(2026-12-08 2차) */
  appear?: { name: string; image: string | null; slug: string } | null;
  playbackUrl: string;
  productCount?: number;
  products: MallLiveProduct[];
};
export type MallLiveFeed = {
  lives: MallLiveView[];
  updatedAt: string;
  unavailable: boolean;
  readonlyPreview: boolean;
};
export function nextLiveIndex(
  current: number,
  direction: number,
  total: number,
) {
  return total > 0 ? (((current + direction) % total) + total) % total : 0;
}

/** 수평 드래그와 짧은 터치는 제외하고 세로 스와이프 방향만 판정한다. */
export function swipeLiveDirection(
  start: { x: number; y: number },
  end: { x: number; y: number },
) {
  const dx = end.x - start.x,
    dy = end.y - start.y;
  return Math.abs(dy) >= 80 && Math.abs(dy) > Math.abs(dx) * 1.3
    ? dy < 0
      ? 1
      : -1
    : 0;
}
