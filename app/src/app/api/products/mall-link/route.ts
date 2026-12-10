import { NextRequest, NextResponse } from "next/server";
import { auth } from "@/lib/auth";
import { prisma } from "@/lib/prisma";
import { MALL_NAME } from "@/lib/accountLabels";
import { canLinkMall, linkedMallView } from "@/lib/mall/linkedProduct";

export const dynamic = "force-dynamic";

/**
 * 상품 등록·수정 화면의 "폐쇄몰에도 올리기" 칸 정보 (2026-12-03)
 * GET ?productId= — 쓸 수 있는지, 폐쇄몰 카테고리, (수정이면) 지금 연결된 폐쇄몰 상품
 */
export async function GET(req: NextRequest) {
  const session = await auth();
  if (!session?.user) return NextResponse.json({ error: "로그인이 필요합니다" }, { status: 401 });
  const role = (session.user as any).role as string;
  if (!canLinkMall(role)) return NextResponse.json({ allowed: false, mallName: MALL_NAME });

  const productId = req.nextUrl.searchParams.get("productId");
  let linked = null;
  if (productId) {
    const product = await prisma.product.findUnique({ where: { id: productId }, select: { id: true, brandId: true, sellerId: true } });
    if (!product) return NextResponse.json({ error: "상품을 찾을 수 없습니다" }, { status: 404 });
    if (role === "BRAND_ADMIN") {
      const brand = await prisma.brandProfile.findUnique({ where: { userId: session.user.id! }, select: { id: true } });
      if (!brand || product.brandId !== brand.id) return NextResponse.json({ error: "이 상품에 대한 권한이 없습니다" }, { status: 403 });
    }
    // 셀러 직접 등록 상품은 폐쇄몰에 올리지 않음
    if (product.sellerId) return NextResponse.json({ allowed: false, mallName: MALL_NAME });
    linked = await linkedMallView(productId);
  }

  const categories = await prisma.mallCategory.findMany({
    where: { isActive: true } as any,
    orderBy: [{ sortOrder: "asc" }, { name: "asc" }],
    select: { id: true, name: true, parentId: true },
  });
  return NextResponse.json({ allowed: true, mallName: MALL_NAME, categories, linked });
}
