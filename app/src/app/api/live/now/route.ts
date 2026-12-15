import { NextResponse } from "next/server";
import { getMallLiveFeed } from "@/lib/mall/live";

export const dynamic = "force-dynamic";

// K 라이브 박스 하단 "라이브" 화면용 — 지금 방송 중인 라이브 목록.
// K 브랜드몰 라이브 탭과 같은 목록(getMallLiveFeed)을 쓰되, 카드에 필요한 값만 내려준다.
// 로그인 없이도 조회 가능(공개 정보만 포함). 미리보기에서는 예시 라이브가 함께 온다.
export async function GET() {
  const feed = await getMallLiveFeed({ includeUnplayable: true });
  return NextResponse.json(
    {
      lives: feed.lives.map((l) => ({
        code: l.code,
        title: l.title,
        thumbnail: l.thumbnail,
        startedAt: l.startedAt,
        viewerCount: l.viewerCount,
        seller: {
          name: l.seller.name,
          slug: l.seller.slug,
          logo: l.seller.logo,
          category: l.seller.category,
        },
        appear: l.appear ?? null,
        productCount: l.productCount ?? l.products.length,
        demo: l.id.startsWith("demo-live-"),
      })),
      updatedAt: feed.updatedAt,
      unavailable: feed.unavailable,
    },
    { headers: { "Cache-Control": "no-store" } },
  );
}
