import { channelRootId } from "@/lib/liveChannel";
import { NextRequest, NextResponse } from "next/server";
import { auth } from "@/lib/auth";
import { prisma } from "@/lib/prisma";
import { syncSellerFanCount } from "@/lib/sellerFans";

// POST: 셀러 라이브 알림 켜기/끄기 (예전 Pick 주소를 그대로 쓴다)
export async function POST(req: NextRequest) {
  try {
    const session = await auth();
    if (!session) {
      return NextResponse.json({ error: "로그인이 필요합니다" }, { status: 401 });
    }

    const { sellerId: rawSellerId } = await req.json();
    if (!rawSellerId || typeof rawSellerId !== "string") {
      return NextResponse.json({ error: "sellerId 필수" }, { status: 400 });
    }
    // 2026-12-08 2차: 채널 방송실이면 채널(방송실 1)을 팔로우
    const sellerId = await channelRootId(rawSellerId).catch(() => rawSellerId);

    // Get or create buyer profile
    let buyerProfile = await prisma.buyerProfile.findUnique({
      where: { userId: session.user!.id },
    });
    if (!buyerProfile) {
      buyerProfile = await prisma.buyerProfile.create({
        data: { userId: session.user!.id },
      });
    }

    // Check existing follow
    const existing = await prisma.sellerFollower.findUnique({
      where: {
        buyerId_sellerId: {
          buyerId: buyerProfile.id,
          sellerId,
        },
      },
    });

    // 라이브 알림 켜기/끄기 (2026-11-23 PICK·채널 인증 폐지 — 알림만 남김, 채널 인증 기록은 지우지 않고 보존)
    if (existing) {
      await prisma.sellerFollower.deleteMany({ where: { id: existing.id } });
      await syncSellerFanCount(sellerId);
      return NextResponse.json({ picked: false, alert: false });
    }
    await prisma.sellerFollower.create({ data: { buyerId: buyerProfile.id, sellerId } });
    await syncSellerFanCount(sellerId);
    return NextResponse.json({ picked: true, alert: true });
  } catch (error) {
    console.error("Pick error:", error);
    return NextResponse.json({ error: "처리 실패" }, { status: 500 });
  }
}

// GET: 이 셀러 라이브 알림을 켰는지
export async function GET(req: NextRequest) {
  try {
    const session = await auth();
    if (!session) {
      return NextResponse.json({ picked: false });
    }

    const { searchParams } = new URL(req.url);
    const rawSellerId = searchParams.get("sellerId");
    if (!rawSellerId) {
      return NextResponse.json({ picked: false });
    }
    const sellerId = await channelRootId(rawSellerId).catch(() => rawSellerId);

    const buyerProfile = await prisma.buyerProfile.findUnique({
      where: { userId: session.user!.id },
    });
    if (!buyerProfile) {
      return NextResponse.json({ picked: false });
    }

    const existing = await prisma.sellerFollower.findUnique({
      where: {
        buyerId_sellerId: {
          buyerId: buyerProfile.id,
          sellerId,
        },
      },
    });

    return NextResponse.json({ picked: !!existing });
  } catch {
    return NextResponse.json({ picked: false });
  }
}
