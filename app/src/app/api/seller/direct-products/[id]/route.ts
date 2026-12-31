import { NextRequest, NextResponse } from "next/server";
import { auth } from "@/lib/auth";
import { prisma } from "@/lib/prisma";
import { parseQuickProductOptions, validateQuickProductOptionsInput } from "@/lib/quickProduct";
import { influencerApiBlock } from "@/lib/influencerApiGuard";
import { DIRECT_PRICE_MAX, ProductInputError, checkProductName, parsePositivePrice, parseStock } from "@/lib/productInput";

export const dynamic = "force-dynamic";

// 일반상품 소유권 검증 후 셀러 프로필 id 반환
async function getOwnedProduct(userId: string, productId: string) {
  const seller = await prisma.sellerProfile.findUnique({ where: { userId }, select: { id: true } });
  if (!seller) return { error: "셀러 프로필을 찾을 수 없습니다.", status: 404 as const };
  const product = await prisma.directProduct.findUnique({ where: { id: productId }, select: { id: true, sellerId: true } });
  if (!product || product.sellerId !== seller.id) return { error: "상품을 찾을 수 없습니다.", status: 404 as const };
  return { sellerId: seller.id };
}

// 일반상품 수정
export async function PUT(req: NextRequest, { params }: { params: Promise<{ id: string }> | { id: string } }) {
  const session = await auth();
  { const __inf = await influencerApiBlock(session); if (__inf) return __inf; }
  if (!session) return NextResponse.json({ error: "인증 필요" }, { status: 401 });
  if (session.user?.role !== "SELLER") return NextResponse.json({ error: "셀러만 접근 가능" }, { status: 403 });

  const { id } = await Promise.resolve(params);
  const owned = await getOwnedProduct(session.user!.id, id);
  if ("error" in owned) return NextResponse.json({ error: owned.error }, { status: owned.status });

  const body = await req.json().catch(() => ({}));
  const data: any = {};

  try {
    if (body.name !== undefined) data.name = checkProductName(body.name);
    if (body.price !== undefined) data.price = parsePositivePrice(body.price, "판매가", DIRECT_PRICE_MAX);
    if (body.stock !== undefined) data.stock = parseStock(body.stock);
    if (body.shippingFee !== undefined) data.shippingFee = parseStock(body.shippingFee, "배송비");
  } catch (e) {
    if (e instanceof ProductInputError) return NextResponse.json({ error: e.message }, { status: 400 });
    throw e;
  }
  if (body.description !== undefined) data.description = typeof body.description === "string" ? body.description : null;
  if (body.images !== undefined) {
    const images = Array.isArray(body.images) ? body.images.filter((u: any) => typeof u === "string") : [];
    data.images = images.length > 0 ? JSON.stringify(images) : null;
  }
  if (typeof body.isActive === "boolean") data.isActive = body.isActive;
  if (body.options !== undefined) {
    const optionsError = validateQuickProductOptionsInput(body.options);
    if (optionsError) return NextResponse.json({ error: optionsError }, { status: 400 });
    const options = parseQuickProductOptions(body.options);
    data.options = options.length > 0 ? JSON.stringify(options) : null;
  }

  if (Object.keys(data).length === 0) return NextResponse.json({ error: "변경할 내용이 없습니다." }, { status: 400 });

  await prisma.directProduct.update({ where: { id }, data });
  return NextResponse.json({ success: true });
}

// 일반상품 삭제
export async function DELETE(req: NextRequest, { params }: { params: Promise<{ id: string }> | { id: string } }) {
  const session = await auth();
  { const __inf = await influencerApiBlock(session); if (__inf) return __inf; }
  if (!session) return NextResponse.json({ error: "인증 필요" }, { status: 401 });
  if (session.user?.role !== "SELLER") return NextResponse.json({ error: "셀러만 접근 가능" }, { status: 403 });

  const { id } = await Promise.resolve(params);
  const owned = await getOwnedProduct(session.user!.id, id);
  if ("error" in owned) return NextResponse.json({ error: owned.error }, { status: owned.status });

  await prisma.directProduct.deleteMany({ where: { id } });
  return NextResponse.json({ success: true });
}
