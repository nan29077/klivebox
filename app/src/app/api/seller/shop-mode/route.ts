import { NextRequest, NextResponse } from "next/server";
import { studioAuth as auth } from "@/lib/live/hostRoom";
import { prisma } from "@/lib/prisma";
import {
  SHOP_SALES_MODE_VALUES,
  isShopSalesModeChosen,
  normalizeShopSalesMode,
} from "@/lib/shopSalesMode";
import { influencerApiBlock } from "@/lib/influencerApiGuard";

export const dynamic = "force-dynamic";

/**
 * 셀러샵 판매 방식 (주문서로 받기 / 상품 진열해서 팔기 / 둘 다)
 *   GET → { mode, chosen }   chosen=false 면 아직 안 골라서 "둘 다" 로 보이는 중
 *   PUT { mode } → 저장
 * 셀러 본인 것만 읽고 바꾼다.
 */
async function getMySeller() {
  const session = await auth();
  if (await influencerApiBlock(session)) return null;
  if (session?.user?.role !== "SELLER" || !session.user.id) return null;
  return prisma.sellerProfile.findUnique({ where: { userId: session.user.id }, select: { id: true } });
}

export async function GET() {
  const seller = await getMySeller();
  if (!seller) return NextResponse.json({ error: "권한이 없습니다." }, { status: 403 });
  try {
    const row = await prisma.sellerProfile.findUnique({
      where: { id: seller.id },
      select: { shopSalesMode: true } as any,
    });
    const raw = (row as any)?.shopSalesMode;
    return NextResponse.json({ mode: normalizeShopSalesMode(raw), chosen: isShopSalesModeChosen(raw) });
  } catch (e: any) {
    console.error("[seller/shop-mode GET]", e?.name, e?.code ?? "", e?.message || e);
    return NextResponse.json({ error: "판매 방식을 불러오지 못했습니다." }, { status: 500 });
  }
}

export async function PUT(req: NextRequest) {
  const seller = await getMySeller();
  if (!seller) return NextResponse.json({ error: "권한이 없습니다." }, { status: 403 });

  const body = await req.json().catch(() => ({}));
  const raw = String(body?.mode ?? "").trim().toUpperCase();
  if (!SHOP_SALES_MODE_VALUES.includes(raw)) {
    return NextResponse.json({ error: "알 수 없는 판매 방식입니다." }, { status: 400 });
  }

  try {
    await prisma.sellerProfile.update({
      where: { id: seller.id },
      data: { shopSalesMode: raw } as any,
    });
    return NextResponse.json({ success: true, mode: normalizeShopSalesMode(raw), chosen: true });
  } catch (e: any) {
    // DB 에 칸이 아직 없으면(prisma/manual/2026-11-07_shop_sales_mode.sql 미적용) 여기로 온다.
    console.error("[seller/shop-mode PUT]", e?.name, e?.code ?? "", e?.message || e);
    return NextResponse.json(
      { error: "판매 방식을 저장하지 못했습니다. 잠시 후 다시 시도해 주세요." },
      { status: 500 },
    );
  }
}
