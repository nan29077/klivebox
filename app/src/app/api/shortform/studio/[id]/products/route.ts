// 숏폼 연결 상품 저장 — 할인율은 셀러 마진 범위 안으로 서버가 다시 맞춘다
import { NextRequest, NextResponse } from "next/server";
import { prisma } from "@/lib/prisma";
import { setShortFormProducts } from "@/lib/shortform/service";
import { resolveLinkedProducts, shortformDemo, shortformErrorResponse } from "@/lib/shortform/server";
import { readOnlyGuard, studioOwner } from "@/lib/shortform/studio";

export const dynamic = "force-dynamic";

export async function PUT(req: NextRequest, { params }: { params: { id: string } }) {
  try {
    const owner = await studioOwner(req);
    readOnlyGuard(await shortformDemo());
    const b = await req.json().catch(() => ({}));
    const rows = await setShortFormProducts(params.id, owner, Array.isArray(b?.products) ? b.products : []);
    const sf = await prisma.shortForm.findUnique({ where: { id: params.id }, select: { sellerId: true } });
    return NextResponse.json({ products: await resolveLinkedProducts(sf?.sellerId ?? null, rows) });
  } catch (e) {
    return shortformErrorResponse(e);
  }
}
