// 셀러샵 '숏폼' 탭 노출 스위치 · YouTube 동시 송출 사용 (셀러 전용)
import { NextRequest, NextResponse } from "next/server";
import { prisma } from "@/lib/prisma";
import { getSellerShortformSetting, requireSellerProfile, shortformDemo, shortformErrorResponse } from "@/lib/shortform/server";
import { readOnlyGuard } from "@/lib/shortform/studio";

export const dynamic = "force-dynamic";

export async function GET() {
  try {
    const { seller } = await requireSellerProfile();
    if (await shortformDemo()) return NextResponse.json({ tabEnabled: false, ytSimulcastEnabled: false, demo: true });
    return NextResponse.json(await getSellerShortformSetting(seller.id));
  } catch (e) {
    return shortformErrorResponse(e);
  }
}

export async function PUT(req: NextRequest) {
  try {
    const { seller } = await requireSellerProfile();
    readOnlyGuard(await shortformDemo());
    const b = await req.json().catch(() => ({}));
    const data: { tabEnabled?: boolean; ytSimulcastEnabled?: boolean } = {};
    if (typeof b?.tabEnabled === "boolean") data.tabEnabled = b.tabEnabled;
    if (typeof b?.ytSimulcastEnabled === "boolean") data.ytSimulcastEnabled = b.ytSimulcastEnabled;
    await prisma.sellerShortformSetting.upsert({ where: { sellerId: seller.id }, create: { sellerId: seller.id, ...data }, update: data });
    return NextResponse.json(await getSellerShortformSetting(seller.id));
  } catch (e) {
    return shortformErrorResponse(e);
  }
}
