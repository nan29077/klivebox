import { NextRequest, NextResponse } from "next/server";
import { publicProductScope } from "@/lib/partnerProducts";
import { auth } from "@/lib/auth";
import { prisma } from "@/lib/prisma";

export const dynamic = "force-dynamic";
const ID = /^[A-Za-z0-9_-]{6,40}$/;

// GET ?q=검색어  또는  ?ids=a,b,c — 사이트 관리 '브랜드 상품' 탭의 상품 고르기용 (최고관리자 전용)
// 승인·판매중인 브랜드·관리자 상품만 고를 수 있다(셀러 자체 상품 제외). 가격은 내려보내지 않는다.
export async function GET(request: NextRequest) {
  const session = await auth();
  if (session?.user?.role !== "SUPER_ADMIN") return NextResponse.json({ error: "권한이 없습니다." }, { status: 403 });
  const params = new URL(request.url).searchParams;
  const ids = (params.get("ids") ?? "").split(",").map((s) => s.trim()).filter((s) => ID.test(s)).slice(0, 200);
  const q = (params.get("q") ?? "").trim().slice(0, 80);
  const select = {
    id: true,
    name: true,
    thumbnail: true,
    isActive: true,
    isApproved: true,
    brand: { select: { brandName: true } },
  } as const;
  try {
    const products = ids.length
      ? await prisma.product.findMany({ where: { id: { in: ids } }, select })
      : q
        ? await prisma.product.findMany({
            where: publicProductScope({ isActive: true, isApproved: true, sellerId: null, name: { contains: q } } as Record<string, any>), // 2026-11-26 파트너 상품 제외
            select,
            orderBy: [{ createdAt: "desc" }, { id: "asc" }],
            take: 30,
          })
        : [];
    return NextResponse.json(
      {
        products: products.map((p) => ({
          id: p.id,
          name: p.name,
          thumbnail: p.thumbnail,
          brandName: p.brand?.brandName ?? null,
          available: p.isActive && p.isApproved,
        })),
      },
      { headers: { "Cache-Control": "no-store" } },
    );
  } catch {
    return NextResponse.json({ error: "상품을 불러오지 못했습니다." }, { status: 500 });
  }
}
