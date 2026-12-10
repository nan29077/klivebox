import { NextResponse } from "next/server";
import { auth } from "@/lib/auth";
import { prisma } from "@/lib/prisma";
import { cartLiveOrigin, cartLineLivePrice } from "@/lib/cartLive";

export const dynamic = "force-dynamic";

// 장바구니 조회
export async function GET() {
  const session = await auth();
  if (!session) {
    return NextResponse.json({ error: "로그인이 필요합니다." }, { status: 401 });
  }

  const items = await prisma.cartItem.findMany({
    where: { userId: session.user!.id },
    include: {
      product: true,
      variant: true,
    },
    orderBy: { createdAt: "desc" },
  });

  // 2026-12-09 방송에서 담은 상품은 지금 결제하면 적용되는 방송 특가도 함께 내려준다(표시용, 확정은 주문 API)
  const livePrices = await Promise.all(
    items.map((item) =>
      cartLineLivePrice({
        liveStreamId: item.liveStreamId,
        sellerId: item.sellerId,
        productId: item.productId,
        unitPrice: item.variant ? Number(item.variant.price) : Number(item.product.basePrice),
      }),
    ),
  );

  return NextResponse.json({
    items: items.map((item, idx) => ({
      id: item.id,
      productId: item.productId,
      variantId: item.variantId,
      sellerId: item.sellerId,
      quantity: item.quantity,
      liveStreamId: item.liveStreamId ?? null,
      livePrice: livePrices[idx],
      product: {
        id: item.product.id,
        name: item.product.name,
        thumbnail: item.product.thumbnail,
        basePrice: Number(item.product.basePrice),
      },
      variant: item.variant
        ? {
            id: item.variant.id,
            name: item.variant.name,
            price: Number(item.variant.price),
            stock: item.variant.stock,
          }
        : null,
    })),
  });
}

// 장바구니 추가
export async function POST(request: Request) {
  const session = await auth();
  if (!session) {
    return NextResponse.json({ error: "로그인이 필요합니다." }, { status: 401 });
  }

  const { productId, variantId, sellerId, quantity = 1, liveStreamId } = await request.json();

  if (!productId || !sellerId) {
    return NextResponse.json({ error: "필수 정보가 누락되었습니다." }, { status: 400 });
  }
  // 2026-12-09 방송 화면에서 담으면 그 방송을 기억한다(그 셀러의 방송에 올린 상품일 때만)
  const liveOrigin = await cartLiveOrigin(liveStreamId, String(sellerId), String(productId));

  if (!Number.isInteger(quantity) || quantity < 1 || quantity > 999) {
    return NextResponse.json({ error: "수량은 1~999개로 선택해 주세요." }, { status: 400 });
  }
  const product = await prisma.product.findUnique({
    where: { id: productId }, select: { variants: { where: { isActive: true }, select: { id: true } } },
  });
  if (!product || (variantId && !product.variants.some(v => v.id === variantId))) {
    return NextResponse.json({ error: "상품 또는 옵션을 찾을 수 없습니다." }, { status: 400 });
  }
  if (product.variants.length && !variantId) {
    return NextResponse.json({ code: "OPTION_REQUIRED", error: "옵션을 선택해 주세요." }, { status: 400 });
  }
  const userId = session.user!.id;
  const where = { userId, sellerId, productId, variantId: variantId || null, liveStreamId: liveOrigin };
  return prisma.$transaction(async tx => {
    // 옵션이 없는 줄도 포함해 같은 회원의 동시 담기를 직렬화한다.
    await tx.$queryRaw`SELECT id FROM users WHERE id = ${userId} FOR UPDATE`;
    const existing = await tx.cartItem.findFirst({ where, orderBy: { createdAt: "asc" } });
    if (existing && existing.quantity + quantity > 999) {
      return NextResponse.json({ error: "한 상품은 최대 999개까지 담을 수 있어요." }, { status: 400 });
    }
    const item = existing
      ? await tx.cartItem.update({ where: { id: existing.id }, data: { quantity: { increment: quantity } } })
      : await tx.cartItem.create({ data: { ...where, quantity } });
    return NextResponse.json({ item }, { status: existing ? 200 : 201 });
  });
}

// 장바구니 수량 변경
export async function PATCH(request: Request) {
  const session = await auth();
  if (!session) {
    return NextResponse.json({ error: "로그인이 필요합니다." }, { status: 401 });
  }

  const { itemId, quantity, variantId } = await request.json();
  if (itemId && typeof variantId === "string") {
    const userId = session.user!.id;
    return prisma.$transaction(async tx => {
      await tx.$queryRaw`SELECT id FROM users WHERE id = ${userId} FOR UPDATE`;
      const row = await tx.cartItem.findFirst({ where: { id: itemId, userId, variantId: null } });
      if (!row || !await tx.productVariant.findFirst({ where: { id: variantId, productId: row.productId, isActive: true, stock: { gt: 0 } } })) {
        return NextResponse.json({ error: "선택할 수 없는 옵션입니다." }, { status: 409 });
      }
      const other = await tx.cartItem.findFirst({ where: { userId, productId: row.productId, sellerId: row.sellerId, liveStreamId: row.liveStreamId, variantId } });
      if (other) {
        if (other.quantity + row.quantity > 999) return NextResponse.json({ error: "최대 수량을 초과합니다." }, { status: 400 });
        await tx.cartItem.update({ where: { id: other.id }, data: { quantity: { increment: row.quantity } } });
        await tx.cartItem.delete({ where: { id: row.id } });
      } else {
        await tx.cartItem.update({ where: { id: row.id }, data: { variantId } });
      }
      return NextResponse.json({ success: true });
    });
  }

  if (!itemId || !Number.isInteger(quantity) || quantity < 1 || quantity > 999) {
    return NextResponse.json({ error: "올바르지 않은 요청입니다." }, { status: 400 });
  }

  const updated = await prisma.cartItem.updateMany({
    where: { id: itemId, userId: session.user!.id },
    data: { quantity },
  });

  if (updated.count === 0) {
    return NextResponse.json({ error: "항목을 찾을 수 없습니다." }, { status: 404 });
  }

  return NextResponse.json({ success: true });
}

// 장바구니 삭제
export async function DELETE(request: Request) {
  const session = await auth();
  if (!session) {
    return NextResponse.json({ error: "로그인이 필요합니다." }, { status: 401 });
  }

  const { itemId } = await request.json();

  await prisma.cartItem.deleteMany({
    where: { id: itemId, userId: session.user!.id },
  });

  return NextResponse.json({ success: true });
}
