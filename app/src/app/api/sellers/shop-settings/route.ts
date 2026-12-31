import { NextRequest, NextResponse } from "next/server";
import { studioAuth as auth } from "@/lib/live/hostRoom";
import { prisma } from "@/lib/prisma";
import { influencerApiBlock } from "@/lib/influencerApiGuard";
import { parseSocialLinks } from "@/lib/webLink";

// POST: Update seller shop settings (theme color, etc.)
export async function POST(req: NextRequest) {
  try {
    const session = await auth();
    if (!session || session.user.role !== "SELLER") {
      return NextResponse.json({ error: "권한이 없습니다" }, { status: 401 });
    }
    { const __inf = await influencerApiBlock(session); if (__inf) return __inf; }

    const body = await req.json();
    const { shopThemeColor, shopName, shopDescription, category, mood } = body;
    const social = parseSocialLinks(body);
    if (social.error) return NextResponse.json({ error: social.error }, { status: 400 });

    const seller = await prisma.sellerProfile.findUnique({
      where: { userId: session.user!.id },
    });
    if (!seller) {
      return NextResponse.json({ error: "라이브 셀러 프로필을 찾을 수 없습니다" }, { status: 404 });
    }

    const updateData: any = {};
    if (shopThemeColor !== undefined) {
      if (typeof shopThemeColor !== "string" || !/^#[0-9a-fA-F]{6}$/.test(shopThemeColor)) {
        return NextResponse.json({ error: "색상은 #과 6자리 코드로 입력해주세요." }, { status: 400 });
      }
      updateData.shopThemeColor = shopThemeColor.toLowerCase();
    }
    if (shopName !== undefined) updateData.shopName = shopName;
    if (shopDescription !== undefined) updateData.shopDescription = shopDescription;
    if (category !== undefined) updateData.category = category;
    if (mood !== undefined) updateData.mood = mood;
    Object.assign(updateData, social.data);

    const updated = await prisma.sellerProfile.update({
      where: { id: seller.id },
      data: updateData,
    });

    return NextResponse.json({ success: true, seller: updated });
  } catch (error) {
    console.error("Shop settings error:", error);
    return NextResponse.json({ error: "저장 실패" }, { status: 500 });
  }
}
