// 조회 정책에 따라 표시하는 예시 숏폼. 실제 송출·업로드가 있으면 기존 피드 정책을 따른다.
// 라이브와 서로 다른 촬영 원본 5개를 사용한다. 출처: public/mall/short-demo/v2/README.md
import { DEMO_PRODUCTS } from "@/lib/mall/demo";
import demoMedia from "@/lib/mall/demo-media.json";
import type { ShortFormCard, ShortFormProductView } from "./server";

const ITEMS = demoMedia.shorts.map((media, i) => ({
  ...media,
  views: [3820, 2190, 5120, 1764, 2950][i],
  likes: [412, 233, 640, 198, 301][i],
}));

function demoProducts(i: number): ShortFormProductView[] {
  return [0, 1].map((k) => {
    const p = DEMO_PRODUCTS[(i * 2 + k) % Math.max(1, DEMO_PRODUCTS.length)];
    return {
      itemId: `demo-sfp-${i}-${k}`,
      kind: "MALL" as const,
      productId: p.id,
      name: p.name,
      thumbnail: p.thumbnail,
      price: p.listPrice,
      salePrice: p.listPrice,
      discountRate: 0,
      maxDiscount: 0,
      discountBlockedReason: null,
      priceModel: "MALL" as const,
      costPrice: null,
      showAtSec: k === 0 ? 1 : 4,
      soldOut: p.soldOut,
      available: true,
      hasOptions: (p.options?.length ?? 0) > 0,
    };
  });
}

export function demoShortForms(): ShortFormCard[] {
  return ITEMS.map((it, i) => ({
    id: `demo-short-${i + 1}`,
    shareCode: `demo${i + 1}`,
    title: it.title,
    description: "실제 촬영한 스톡 영상으로 구성한 예시 숏폼입니다. 실제 판매 상품·후기를 의미하지 않습니다.",
    videoUrl: it.videoUrl,
    coverUrl: it.coverUrl,
    durationSec: it.durationSec,
    viewCount: it.views,
    likeCount: it.likes,
    seller: { id: `demo-seller-${i + 1}`, name: it.seller, slug: `demo-seller-${i + 1}`, logo: null },
    products: demoProducts(i),
    demo: true,
  }));
}
