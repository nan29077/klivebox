import { studioAuth } from "@/lib/live/hostRoom";
import { NextRequest, NextResponse } from "next/server";
import { auth } from "@/lib/auth";
import { prisma } from "@/lib/prisma";
import { parseQuickProductOptions, validateQuickProductOptionsInput } from "@/lib/quickProduct";
import { influencerApiBlock } from "@/lib/influencerApiGuard";
import { DIRECT_PRICE_MAX, ProductInputError, checkProductName, parsePositivePrice, parseStock } from "@/lib/productInput";

export const dynamic = "force-dynamic";

// 로그인 셀러의 직접 등록 일반상품 목록 조회
export async function GET() {
  const session = await studioAuth();
  { const __inf = await influencerApiBlock(session); if (__inf) return __inf; }
  if (!session) return NextResponse.json({ error: "인증 필요" }, { status: 401 });
  if (session.user?.role !== "SELLER") return NextResponse.json({ error: "셀러만 접근 가능" }, { status: 403 });

  const seller = await prisma.sellerProfile.findUnique({ where: { userId: session.user!.id }, select: { id: true } });
  if (!seller) return NextResponse.json({ error: "셀러 프로필을 찾을 수 없습니다." }, { status: 404 });

  const products = await prisma.directProduct.findMany({
    where: { sellerId: seller.id },
    orderBy: { createdAt: "desc" },
  });

  return NextResponse.json({
    products: products.map((p) => ({
      id: p.id,
      name: p.name,
      price: Number(p.price),
      shippingFee: Number(p.shippingFee),
      description: p.description,
      images: (() => { try { return JSON.parse(p.images || "[]"); } catch { return []; } })(),
      stock: p.stock,
      options: parseQuickProductOptions(p.options),
      isActive: p.isActive,
      createdAt: p.createdAt.toISOString(),
    })),
  });
}

// 새 일반상품 등록
export async function POST(req: NextRequest) {
  const session = await auth();
  { const __inf = await influencerApiBlock(session); if (__inf) return __inf; }
  if (!session) return NextResponse.json({ error: "인증 필요" }, { status: 401 });
  if (session.user?.role !== "SELLER") return NextResponse.json({ error: "셀러만 접근 가능" }, { status: 403 });

  const seller = await prisma.sellerProfile.findUnique({ where: { userId: session.user!.id }, select: { id: true } });
  if (!seller) return NextResponse.json({ error: "셀러 프로필을 찾을 수 없습니다." }, { status: 404 });

  const body = await req.json().catch(() => ({}));
  let name: string, price: number, stock: number, shippingFee: number;
  try {
    name = checkProductName(body.name);
    price = parsePositivePrice(body.price, "판매가", DIRECT_PRICE_MAX);
    stock = parseStock(body.stock);
    shippingFee = parseStock(body.shippingFee, "배송비");
  } catch (e) {
    if (e instanceof ProductInputError) return NextResponse.json({ error: e.message }, { status: 400 });
    throw e;
  }

  const images = Array.isArray(body.images) ? body.images.filter((u: any) => typeof u === "string") : [];
  // 옵션 — 간편 상품(주문서 상품)과 같은 형식. 비어 있으면 옵션 없는 상품
  const optionsError = validateQuickProductOptionsInput(body.options);
  if (optionsError) return NextResponse.json({ error: optionsError }, { status: 400 });
  const options = parseQuickProductOptions(body.options);

  const created = await prisma.directProduct.create({
    data: {
      sellerId: seller.id,
      name,
      price,
      shippingFee,
      description: typeof body.description === "string" ? body.description : null,
      images: images.length > 0 ? JSON.stringify(images) : null,
      stock,
      options: options.length > 0 ? JSON.stringify(options) : null,
      isActive: typeof body.isActive === "boolean" ? body.isActive : true,
    },
  });

  return NextResponse.json({ success: true, id: created.id });
}
