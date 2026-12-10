// 예시 라이브 5개 — 로컬 미리보기, 또는 몰에 실제 진열 상품이 없는 오픈 준비 기간(실제 방송이 없을 때)에만 쓰인다. (live.ts liveDemoActive)
// 영상: Pexels 무료 영상(상업적 사용 가능, 출처 표기 의무 없음) — public/mall/live-demo/v2/README.md 참고.
import { DEMO_PRODUCTS } from "./demo";
import demoMedia from "./demo-media.json";
import type { MallLiveView } from "./live-types";

export const isLiveDemoEnabled = () =>
  process.env.NODE_ENV !== "production" && process.env.KLIVEBOX_LOCAL_PREVIEW === "1";

const SELLERS = demoMedia.lives;
const VIEWERS = [1284, 873, 2105, 642, 1530];

export function demoLives(): MallLiveView[] {
  return SELLERS.map((s, i) => {
    const n = i + 1;
    const products = [0, 1, 2].map((k) => DEMO_PRODUCTS[(i * 3 + k) % Math.max(1, DEMO_PRODUCTS.length)]).filter(Boolean);
    return {
      id: `demo-live-${n}`,
      code: `demo-live-${n}`,
      title: s.title,
      description: "실제 촬영한 스톡 영상으로 구성한 예시 라이브입니다. 실제 판매 방송·상품과 무관합니다.",
      thumbnail: s.coverUrl,
      startedAt: new Date(Date.now() - (n * 7 + 3) * 60000).toISOString(),
      viewerCount: VIEWERS[i],
      seller: { name: s.seller, slug: `demo-live-${n}`, logo: null, category: s.category },
      playbackUrl: s.videoUrl,
      products: products.map((p) => ({ id: p.id, name: p.name, thumbnail: p.thumbnail, price: p.listPrice })),
    };
  });
}
