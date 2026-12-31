import { NextRequest, NextResponse } from "next/server";
import { isOwnUploadUrl } from "@/lib/ownUploadUrl";
import { auth } from "@/lib/auth";
import { prisma } from "@/lib/prisma";
import { transactionWithRetry } from "@/lib/txRetry";

export const dynamic = "force-dynamic";

// 2026-12-08: 구매자 리뷰 쓰기.
//   - 구매자 본인이 결제하고 배송 완료된 주문에 들어 있는 상품만 쓸 수 있다.
//   - 셀러 일반상품(DIRECT)은 상품 상세 페이지가 없어 리뷰 대상이 아니다.
//   - 상품 하나에 한 사람당 리뷰 1개.
const MIN_CONTENT = 10;
const MAX_CONTENT = 1000;
const MAX_IMAGES = 5;


function isDeliveredOrder(o: { status: string; paymentStatus: string; deliveryStatus: string | null }) {
  if (o.paymentStatus !== "COMPLETED") return false;
  if (["CANCELLED", "REFUND_REQUESTED", "REFUNDED"].includes(o.status)) return false;
  return o.deliveryStatus === "DELIVERED" || o.status === "DELIVERED";
}

export async function POST(req: NextRequest) {
  const session = await auth();
  if (!session?.user?.id) {
    return NextResponse.json({ error: "로그인이 필요합니다." }, { status: 401 });
  }
  if ((session.user as any).role !== "BUYER") {
    return NextResponse.json({ error: "구매자 계정만 리뷰를 쓸 수 있어요." }, { status: 403 });
  }
  const userId = session.user.id;

  let body: any;
  try {
    body = await req.json();
  } catch {
    return NextResponse.json({ error: "요청 형식이 올바르지 않습니다." }, { status: 400 });
  }

  const orderId = typeof body?.orderId === "string" ? body.orderId : "";
  const productId = typeof body?.productId === "string" ? body.productId : "";
  const rating = Number(body?.rating);
  const content = typeof body?.content === "string" ? body.content.trim() : "";
  const rawImages: unknown[] = Array.isArray(body?.images) ? body.images : [];

  if (!orderId || !productId) {
    return NextResponse.json({ error: "주문과 상품 정보가 필요합니다." }, { status: 400 });
  }
  if (!Number.isInteger(rating) || rating < 1 || rating > 5) {
    return NextResponse.json({ error: "별점을 1~5점 중에서 골라 주세요." }, { status: 400 });
  }
  if (content.length < MIN_CONTENT) {
    return NextResponse.json({ error: `리뷰 내용을 ${MIN_CONTENT}자 이상 적어 주세요.` }, { status: 400 });
  }
  if (content.length > MAX_CONTENT) {
    return NextResponse.json({ error: `리뷰 내용은 ${MAX_CONTENT}자까지 쓸 수 있어요.` }, { status: 400 });
  }
  // 사진은 우리 서버(/api/upload)에 올린 주소만 받는다(2026-12-08 2차) — 다른 사이트 주소는 조용히 뺀다(구매자 화면은 그대로)
  const images = rawImages
    .filter((u): u is string => typeof u === "string")
    .map((u) => u.trim())
    .filter(isOwnUploadUrl)
    .slice(0, MAX_IMAGES);

  const order = await prisma.order.findUnique({
    where: { id: orderId },
    select: {
      userId: true,
      status: true,
      paymentStatus: true,
      deliveryStatus: true,
      items: { select: { productId: true, itemType: true } },
    },
  });
  if (!order || order.userId !== userId) {
    return NextResponse.json({ error: "주문을 찾을 수 없습니다." }, { status: 404 });
  }
  const hasItem = order.items.some((it) => it.productId === productId && it.itemType !== "DIRECT");
  if (!hasItem) {
    return NextResponse.json({ error: "이 주문에서 리뷰를 쓸 수 있는 상품이 아니에요." }, { status: 400 });
  }
  if (!isDeliveredOrder(order as any)) {
    return NextResponse.json({ error: "배송이 완료된 뒤에 리뷰를 쓸 수 있어요." }, { status: 400 });
  }

  const product = await prisma.product.findUnique({ where: { id: productId }, select: { id: true } });
  if (!product) {
    return NextResponse.json({ error: "상품이 더 이상 판매되지 않아 리뷰를 쓸 수 없어요." }, { status: 404 });
  }

  // 두 번 눌러도 하나만 저장되게 회원 줄을 잠그고 확인한다
  const review = await transactionWithRetry(prisma, async (tx) => {
    await tx.$queryRaw`SELECT id FROM users WHERE id = ${userId} FOR UPDATE`;
    if (await tx.review.findFirst({ where: { userId, productId }, select: { id: true } })) return null;
    return tx.review.create({
      data: { userId, productId, rating, content, images: images.length ? JSON.stringify(images) : null },
      select: { id: true },
    });
  });
  if (!review) {
    return NextResponse.json({ error: "이미 이 상품의 리뷰를 쓰셨어요. 내 리뷰에서 확인할 수 있어요." }, { status: 409 });
  }

  return NextResponse.json({ ok: true, id: review.id });
}
