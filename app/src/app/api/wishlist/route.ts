import { NextResponse } from "next/server";
import { auth } from "@/lib/auth";
import { prisma } from "@/lib/prisma";

export const dynamic = "force-dynamic";

// 위시리스트 조회
export async function GET() {
  const session = await auth();
  if (!session) {
    return NextResponse.json({ error: "로그인이 필요합니다." }, { status: 401 });
  }

  const wishlists = await prisma.wishlist.findMany({
    where: { userId: session.user!.id },
    include: {
      product: {
        include: {
          brand: true,
          sellerProducts: {
            where: { isActive: true },
            include: { seller: true },
            take: 1,
          },
        },
      },
    },
    orderBy: { createdAt: "desc" },
  });

  return NextResponse.json({
    items: wishlists.map((w) => ({
      id: w.id,
      productId: w.productId,
      createdAt: w.createdAt,
      product: {
        id: w.product.id,
        name: w.product.name,
        thumbnail: w.product.thumbnail,
        basePrice: Number(w.product.basePrice),
        comparePrice: w.product.comparePrice ? Number(w.product.comparePrice) : null,
        brandName: w.product.brand?.brandName || null,
        sellerName: w.product.sellerProducts[0]?.seller?.shopName || null,
        badges: w.product.badges,
      },
    })),
  });
}

// 위시리스트 추가/제거 (토글)
export async function POST(request: Request) {
  const session = await auth();
  if (!session) {
    return NextResponse.json({ error: "로그인이 필요합니다." }, { status: 401 });
  }

  const { productId } = await request.json();
  if (!productId) {
    return NextResponse.json({ error: "상품 ID가 필요합니다." }, { status: 400 });
  }

  if (typeof productId !== "string") {
    return NextResponse.json({ error: "상품을 확인해 주세요." }, { status: 400 });
  }

  // 하트를 빠르게 두 번 눌러 요청이 겹쳐도 오류 없이 한 번만 저장·해제한다.
  const where = { userId: session.user!.id, productId };
  const removed = await prisma.wishlist.deleteMany({ where });
  if (removed.count) {
    return NextResponse.json({ liked: false, message: "찜 목록에서 제거되었습니다." });
  }
  try {
    await prisma.wishlist.create({ data: where });
  } catch (e) {
    const code = (e as { code?: string })?.code;
    if (code === "P2003") return NextResponse.json({ error: "상품을 찾을 수 없습니다." }, { status: 404 });
    if (code !== "P2002") throw e;
  }
  return NextResponse.json({ liked: true, message: "찜 목록에 추가되었습니다." }, { status: 201 });
}

// 특정 상품 찜 여부 확인
export async function PUT(request: Request) {
  const session = await auth();
  if (!session) {
    return NextResponse.json({ liked: false });
  }

  const { productIds } = await request.json();
  if (!productIds || !Array.isArray(productIds)) {
    return NextResponse.json({ error: "상품 ID 배열이 필요합니다." }, { status: 400 });
  }

  const wishlists = await prisma.wishlist.findMany({
    where: {
      userId: session.user!.id,
      productId: { in: productIds },
    },
    select: { productId: true },
  });

  const likedIds = wishlists.map((w) => w.productId);
  return NextResponse.json({ likedIds });
}
