import { NextResponse } from "next/server";
import { prisma } from "@/lib/prisma";
import { CART_CHECKOUT_LIMIT } from "@/lib/cartLimits";
import { hasOptionGroups } from "@/lib/purchaseStock";

export const dynamic = "force-dynamic";

export async function GET(req: Request) {
  const ids = [...new Set(new URL(req.url).searchParams.getAll("id"))];
  if (!ids.length || ids.length > CART_CHECKOUT_LIMIT || ids.some((id) => !id || id.length > 64))
    return NextResponse.json({ error: "조회할 상품을 확인해 주세요." }, { status: 400 });
  const products = await prisma.product.findMany({
    // 상세 화면과 동일하게 셀러 본인 등록 상품도 갱신한다. 주문 시 판매자 소속을 다시 검사한다.
    where: { id: { in: ids }, isActive: true, OR: [{ isApproved: true }, { sellerId: { not: null } }] },
    select: {
      id: true,
      basePrice: true,
      totalStock: true,
      optionGroups: true,
      variants: {
        where: { isActive: true },
        orderBy: { sortOrder: "asc" },
        select: { id: true, name: true, price: true, stock: true },
      },
    },
  });
  return NextResponse.json(
    products.map((p) => ({
      id: p.id,
      basePrice: Number(p.basePrice),
      stock: p.variants.length
        ? p.variants.reduce((n, v) => n + v.stock, 0)
        : hasOptionGroups(p.optionGroups)
          ? 0
          : p.totalStock,
      variants: p.variants.map((v) => ({ ...v, price: Number(v.price) })),
    })),
    { headers: { "Cache-Control": "private, no-store" } },
  );
}
