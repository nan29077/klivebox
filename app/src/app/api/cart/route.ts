import { transactionWithRetry } from "@/lib/txRetry";
import type { Prisma } from "@/generated/prisma";
import { NextResponse } from "next/server";
import { auth } from "@/lib/auth";
import {hasOptionGroups} from "@/lib/purchaseStock";
import { prisma } from "@/lib/prisma";
import { LIVE_ONLY_CLOSED_MSG, liveOnlyOpenIds } from "@/lib/productAccess";
import { cartSessions, cartLiveOrigin, cartLineLivePrice, outsideLiveWindow } from "@/lib/cartLive";

export const dynamic = "force-dynamic";

// 장바구니 조회
export async function GET(request: Request) {
  const session = await auth();
  if (!session) {
    return NextResponse.json({ error: "로그인이 필요합니다." }, { status: 401 });
  }

  // 숫자만 필요한 대문·시청 화면에서는 상품 정보와 특가를 모두 조회하지 않는다.
  if (new URL(request.url).searchParams.get("count") === "1") {
    const totals = await prisma.cartItem.aggregate({ where: { userId: session.user!.id }, _sum: { quantity: true } });
    return NextResponse.json({ count: totals._sum.quantity ?? 0 }, { headers: { "Cache-Control": "private, no-store" } });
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
  const sessions = await cartSessions(items);
  const shops = await prisma.sellerProfile.findMany({
    where: { id: { in: [...new Set(items.map(row => row.sellerId))] } }, select: { id:true, shopName:true },
  });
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
      session: sessions.get(item.id),
      sellerName: shops.find(s => s.id === item.sellerId)?.shopName,
      livePrice: livePrices[idx],
      product: {
        id: item.product.id,
        name: item.product.name,
        thumbnail: item.product.thumbnail,
        basePrice: Number(item.product.basePrice),
        stock:item.product.isActive && !hasOptionGroups(item.product.optionGroups) ? item.product.totalStock : 0,
      },
      variant: item.variant
        ? {
            id: item.variant.id,
            name: item.variant.name,
            price: Number(item.variant.price),
            stock: item.variant.isActive && item.product.isActive && item.variant.productId===item.productId ? item.variant.stock : 0,
          }
        : null,
    })),
  });
}

// 장바구니 추가
// 회원 행을 잠근 뒤 검사한다. 판매처나 방송이 달라도 같은 상품·옵션의 재고를 공유한다.
async function stockProblem(tx: Prisma.TransactionClient, userId: string, group: { sellerId:string; liveStreamId:string|null }, productId: string, variantId: string | null, quantity: number, skipId?: string, reducing = false) {
  const product = await tx.product.findUnique({
    where: { id: productId },
    select: { isActive: true, totalStock: true, optionGroups:true, variants: { where: { isActive: true }, select: { id: true, stock: true } } },
  });
  const variant = product?.variants.find(v => v.id === variantId);
  if (!product?.isActive || (variantId && !variant)) {
    return NextResponse.json({ error: "판매 중인 상품 또는 옵션을 찾을 수 없습니다." }, { status: 400 });
  }
  if (!variant && (product.variants.length || hasOptionGroups(product.optionGroups))) {
    return NextResponse.json({ code: "OPTION_REQUIRED", error: "옵션을 선택해 주세요." }, { status: 400 });
  }
  const other = await tx.cartItem.aggregate({
    where: { userId, sellerId:group.sellerId, liveStreamId:group.liveStreamId, productId, variantId, ...(skipId ? { id: { not: skipId } } : {}) }, _sum: { quantity: true },
  });
  const available = variant?.stock ?? product.totalStock;
  // 같은 상품이 두 줄이고 재고가 합계보다 적어도, 품절이 아니면 수량을 줄이는 것은 막지 않는다.
  if (reducing && available > 0) return null;
  if ((other._sum.quantity ?? 0) + quantity > available) {
    return NextResponse.json({ code: "STOCK_LIMIT", error: `남은 재고는 ${available}개입니다. 장바구니에 담긴 수량을 확인해 주세요.` }, { status: 409 });
  }
  return null;
}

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

  // 예정 방송·끝난 지 24시간이 지난 방송의 일반 상품은 평소 상품으로 담는다
  if (liveStreamId != null && !liveOrigin && !(await outsideLiveWindow(liveStreamId, String(sellerId), [String(productId)]))) return NextResponse.json({ error:"이 방송에서는 더 이상 담을 수 없어요." }, { status:409 });
  if (!Number.isInteger(quantity) || quantity < 1 || quantity > 999) {
    return NextResponse.json({ error: "수량은 1~999개로 선택해 주세요." }, { status: 400 });
  }
  if (typeof productId !== "string" || typeof sellerId !== "string" || (variantId != null && typeof variantId !== "string")) {
    return NextResponse.json({ error: "상품 또는 옵션을 확인해 주세요." }, { status: 400 });
  }
  // 방송 전용 상품은 판매 시간(방송 중 + 종료 후 24시간)에만 담을 수 있다(2026-12-24)
  const target = await prisma.product.findUnique({ where: { id: productId }, select: { isLiveOnly: true, sellerId: true } });
  if (target?.isLiveOnly && (target.sellerId !== sellerId || !(await liveOnlyOpenIds(sellerId, [productId])).has(productId))) {
    return NextResponse.json({ error: LIVE_ONLY_CLOSED_MSG }, { status: 409 });
  }
  const userId = session.user!.id;
  const where = { userId, sellerId, productId, variantId: variantId || null, liveStreamId: liveOrigin };
  return transactionWithRetry(prisma, async tx => {
    // 옵션이 없는 줄도 포함해 같은 회원의 동시 담기를 직렬화한다.
    await tx.$queryRaw`SELECT id FROM users WHERE id = ${userId} FOR UPDATE`;
    const problem = await stockProblem(tx, userId, where, productId, where.variantId, quantity);
    if (problem) return problem;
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
  if (typeof itemId==="string" && typeof variantId === "string" && variantId) {
    const userId = session.user!.id;
    return transactionWithRetry(prisma, async tx => {
      await tx.$queryRaw`SELECT id FROM users WHERE id = ${userId} FOR UPDATE`;
      const row = await tx.cartItem.findFirst({ where: { id: itemId, userId } });
      if (!row) return NextResponse.json({ error: "항목을 찾을 수 없습니다." }, { status: 404 });
      const targetQty=quantity ?? row.quantity;
      if (!Number.isInteger(targetQty) || targetQty<1 || targetQty>999) return NextResponse.json({error:"수량을 확인해 주세요."},{status:400});
      const problem = await stockProblem(tx, userId, row, row.productId, variantId, targetQty,row.id);
      if (problem) return problem;
      const other = await tx.cartItem.findFirst({ where: { id:{not:row.id},userId, productId: row.productId, sellerId: row.sellerId, liveStreamId: row.liveStreamId, variantId } });
      if (other) {
        if (other.quantity + targetQty > 999) return NextResponse.json({ error: "최대 수량을 초과합니다." }, { status: 400 });
        await tx.cartItem.update({ where: { id: other.id }, data: { quantity: { increment: targetQty } } });
        await tx.cartItem.delete({ where: { id: row.id } });
      } else {
        await tx.cartItem.update({ where: { id: row.id }, data: { variantId,quantity:targetQty } });
      }
      return NextResponse.json({ success: true });
    });
  }

  if (!itemId || !Number.isInteger(quantity) || quantity < 1 || quantity > 999) {
    return NextResponse.json({ error: "올바르지 않은 요청입니다." }, { status: 400 });
  }

  const userId = session.user!.id;
  return transactionWithRetry(prisma, async tx => {
    await tx.$queryRaw`SELECT id FROM users WHERE id = ${userId} FOR UPDATE`;
    const row = await tx.cartItem.findFirst({ where: { id: itemId, userId } });
    if (!row) return NextResponse.json({ error: "항목을 찾을 수 없습니다." }, { status: 404 });
    const problem = await stockProblem(tx, userId, row, row.productId, row.variantId, quantity, row.id, quantity < row.quantity);
    if (problem) return problem;
    await tx.cartItem.update({ where: { id: row.id }, data: { quantity } });
    return NextResponse.json({ success: true });
  });
}

// 장바구니 삭제
export async function DELETE(request: Request) {
  const session = await auth();
  if (!session) {
    return NextResponse.json({ error: "로그인이 필요합니다." }, { status: 401 });
  }

  const { itemId } = (await request.json().catch(() => null)) ?? {};
  if (typeof itemId !== "string" || !itemId.trim()) {
    return NextResponse.json({ error: "삭제할 상품을 선택해 주세요." }, { status: 400 });
  }

  await prisma.cartItem.deleteMany({
    where: { id: itemId, userId: session.user!.id },
  });

  return NextResponse.json({ success: true });
}
