import { NextRequest, NextResponse } from "next/server";
import { studioAuth as auth } from "@/lib/live/hostRoom";
import { influencerApiBlock } from "@/lib/influencerApiGuard";
import { prisma } from "@/lib/prisma";
import { normalizeShopSalesMode, showsOrderForm } from "@/lib/shopSalesMode";
import { setShopOrderFormExposure } from "@/lib/shopSalesModeServer";

export async function PUT(request: NextRequest) {
  const session = await auth();
  const user = session?.user;
  if (user?.role !== "SELLER" || !user.id || user.channelSlotNo) {
    return NextResponse.json({ error: "권한이 없습니다." }, { status: 403 });
  }
  const blocked = await influencerApiBlock(session);
  if (blocked) return blocked;

  const body = await request.json().catch(() => null);
  if (typeof body?.enabled !== "boolean") {
    return NextResponse.json({ error: "노출 여부를 선택해 주세요." }, { status: 400 });
  }

  try {
    const seller = await prisma.sellerProfile.findUnique({
      where: { userId: user.id },
      select: { id: true, shopSalesMode: true },
    });
    if (!seller) {
      return NextResponse.json({ error: "셀러 정보를 찾을 수 없습니다." }, { status: 404 });
    }
    if (!showsOrderForm(normalizeShopSalesMode(seller.shopSalesMode))) {
      return NextResponse.json({ error: "샵 관리에서 주문서를 사용하는 판매 방식을 선택해 주세요." }, { status: 409 });
    }

    await setShopOrderFormExposure(seller.id, body.enabled);
    return NextResponse.json({ enabled: body.enabled });
  } catch (error) {
    console.error("[seller/shop-orders/visibility PUT]", error);
    return NextResponse.json({ error: "주문서 노출 설정을 저장하지 못했습니다." }, { status: 500 });
  }
}
