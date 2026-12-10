import { NextRequest, NextResponse } from "next/server";
import { getProductsByIds, mallErrorResponse } from "@/lib/mall/server";

export const dynamic = "force-dynamic";

// POST /api/mall/products { ids } — 장바구니 상품 최신 정보
export async function POST(req: NextRequest) {
  try {
    const body = await req.json().catch(() => ({}));
    const ids = Array.isArray(body.ids) ? body.ids.map(String) : [];
    return NextResponse.json({ products: await getProductsByIds(ids) });
  } catch (e) {
    return mallErrorResponse(e);
  }
}
