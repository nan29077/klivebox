import { NextRequest, NextResponse } from "next/server";
import { auth } from "@/lib/auth";
import { prisma } from "@/lib/prisma";
import { editVoiceImages } from "@/lib/live/nameCardEdit";
import { influencerApiBlock } from "@/lib/influencerApiGuard";
import { ProductInputError, checkProductName, nextProductStock, parsePositivePrice, parseStock } from "@/lib/productInput";
import { transactionWithRetry } from "@/lib/txRetry";

export const dynamic = "force-dynamic";

// 셀러 본인이 직접 등록한 정식 상품(Product.sellerId === seller.id) 소유권 검증
async function getOwnedProduct(userId: string, productId: string) {
  const seller = await prisma.sellerProfile.findUnique({ where: { userId }, select: { id: true } });
  if (!seller) return { error: "셀러 프로필을 찾을 수 없습니다.", status: 404 as const };
  const product = await prisma.product.findUnique({ where: { id: productId }, select: { id: true, sellerId: true } });
  // 셀러 본인이 등록한 상품만 수정 가능 (브랜드/관리자 상품 sellerId=null 은 불가)
  if (!product || product.sellerId !== seller.id) return { error: "수정 권한이 없는 상품입니다.", status: 403 as const };
  return { sellerId: seller.id };
}

// 셀러 본인 등록 상품 조회 (수정 폼 초기값)
export async function GET(_req: NextRequest, { params }: { params: Promise<{ id: string }> | { id: string } }) {
  const session = await auth();
  { const __inf = await influencerApiBlock(session); if (__inf) return __inf; }
  if (!session) return NextResponse.json({ error: "인증 필요" }, { status: 401 });
  if (session.user?.role !== "SELLER") return NextResponse.json({ error: "셀러만 접근 가능" }, { status: 403 });

  const { id } = await Promise.resolve(params);
  const owned = await getOwnedProduct(session.user!.id, id);
  if ("error" in owned) return NextResponse.json({ error: owned.error }, { status: owned.status });

  const product = await prisma.product.findUnique({
    where: { id },
    include: { images: { orderBy: { sortOrder: "asc" } } },
  });
  if (!product) return NextResponse.json({ error: "상품을 찾을 수 없습니다." }, { status: 404 });

  return NextResponse.json({
    product: {
      id: product.id,
      name: product.name,
      basePrice: Number(product.basePrice),
      comparePrice: product.comparePrice != null ? Number(product.comparePrice) : null,
      description: product.description,
      totalStock: product.totalStock,
      shippingFee: Number(product.shippingFee),
      freeShipping: product.freeShipping,
      // 대표 썸네일이 갤러리 첫 장과 다를 수 있으므로 별도 제공
      thumbnail: product.thumbnail,
      images: product.images.map((img) => img.url),
    },
  });
}

// 셀러 본인 등록 상품 수정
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

  let stockInput: number | undefined;
  let stockBase: number | null = null;
  try {
    if (body.name !== undefined) data.name = checkProductName(body.name);
    if (body.basePrice !== undefined) data.basePrice = parsePositivePrice(body.basePrice, "판매가");
    if (body.totalStock !== undefined) stockInput = parseStock(body.totalStock);
    if (body.totalStockBase !== undefined && body.totalStockBase !== null && String(body.totalStockBase).trim() !== "") stockBase = parseStock(body.totalStockBase);
    if (body.shippingFee !== undefined) data.shippingFee = parseStock(body.shippingFee, "배송비");
  } catch (e) {
    if (e instanceof ProductInputError) return NextResponse.json({ error: e.message }, { status: 400 });
    throw e;
  }
  if (body.comparePrice !== undefined) {
    if (body.comparePrice === null || body.comparePrice === "") {
      data.comparePrice = null;
    } else {
      const cp = Number(body.comparePrice);
      if (!Number.isFinite(cp) || cp < 0) return NextResponse.json({ error: "올바른 정가를 입력해주세요." }, { status: 400 });
      data.comparePrice = cp;
    }
  }
  // 가격 역전 방지 — 정가(comparePrice)는 판매가 위에 취소선으로 붙는 비교가라
  // 판매가보다 낮을 수 없다. 부분 수정이므로 이번에 안 보낸 값은 기존 값과 비교한다.
  if (data.basePrice !== undefined || data.comparePrice !== undefined) {
    const current = await prisma.product.findUnique({
      where: { id },
      select: { basePrice: true, comparePrice: true },
    });
    const nextBase = data.basePrice !== undefined ? data.basePrice : Number(current?.basePrice ?? 0);
    const nextCompare =
      data.comparePrice !== undefined
        ? data.comparePrice
        : current?.comparePrice != null
          ? Number(current.comparePrice)
          : null;
    if (nextCompare != null && nextCompare < nextBase) {
      return NextResponse.json({ error: "정가는 판매가보다 낮을 수 없습니다." }, { status: 400 });
    }
  }

  if (body.description !== undefined) data.description = typeof body.description === "string" && body.description.trim() ? body.description.trim() : null;
  if (typeof body.freeShipping === "boolean") data.freeShipping = body.freeShipping;

  // 이미지: 배열로 전달되면 갤러리 전체 교체 + 첫 장을 썸네일로 지정
  let newImages: string[] | null = null;
  if (body.images !== undefined) {
    const arr: string[] = Array.isArray(body.images) ? body.images.filter((u: any): u is string => typeof u === "string") : [];
    newImages = arr;
    data.thumbnail = arr.length > 0 ? arr[0] : null;
  }

  if (Object.keys(data).length === 0 && newImages === null && stockInput === undefined) {
    return NextResponse.json({ error: "변경할 내용이 없습니다." }, { status: 400 });
  }

  // 상품 필드 업데이트 + 갤러리 이미지 재구성을 트랜잭션으로 처리
  await transactionWithRetry(prisma, async (tx) => {
    // 저장하는 순간에 들어온 주문이 재고에서 빠지지 않게 상품 줄을 잠그고 읽는다(2026-12-31)
    await tx.$queryRaw`SELECT id FROM products WHERE id = ${id} FOR UPDATE`;
    // 옵션 상품은 옵션 재고 합계라 여기서 바꾸지 않는다. 창을 연 뒤 팔린 수량은 덮어쓰지 않는다(바뀐 만큼만 반영).
    if (stockInput !== undefined && (await tx.productVariant.count({ where: { productId: id, isActive: true } })) === 0) {
      const cur = await tx.product.findUnique({ where: { id }, select: { totalStock: true } });
      data.totalStock = nextProductStock(cur?.totalStock ?? 0, stockInput, stockBase);
    }
    const product = await tx.product.findUniqueOrThrow({ where: { id }, select: { id: true, name: true, basePrice: true, thumbnail: true, isVoiceRegistered: true } });
    const imagesToSet = product.isVoiceRegistered ? await editVoiceImages(tx, product, data, newImages) : newImages;
    if (Object.keys(data).length > 0) {
      await tx.product.update({ where: { id }, data });
    }
    if (imagesToSet !== null) {
      await tx.productImage.deleteMany({ where: { productId: id } });
      if (imagesToSet.length > 0) {
        await tx.productImage.createMany({
          data: imagesToSet.map((url, i) => ({ productId: id, url, alt: `${data.name ?? "상품"} 이미지 ${i + 1}`, sortOrder: i })),
        });
      }
    }
  });

  return NextResponse.json({ success: true });
}
