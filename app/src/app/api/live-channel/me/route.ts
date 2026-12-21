// 방송실 안(셀러 라이브 스튜디오)에서 쓰는 채널 정보 (2026-12-08, K 라이브 박스) — 진행 셀러 고르기
// GET → { slot: null, personalBlock } (일반 셀러 — 개인 방송이 막혔으면 안내 문구) | { slot, hostName, sellers: [{ sellerId, shopName, appearRate, liveNow }] }
import { NextResponse } from "next/server";
import { roomAuth as auth } from "@/lib/live/hostRoom";
import { prisma } from "@/lib/prisma";
import { HOST_LABEL, hostName, listHostSellers, personalLiveBlock, slotOf, syncChannelRooms } from "@/lib/liveChannel";
import { channelFail } from "../_shared";

export const dynamic = "force-dynamic";

export async function GET() {
  try {
    const session = await auth();
    if (session?.user?.role !== "SELLER") return NextResponse.json({ slot: null });
    const me = await prisma.sellerProfile.findUnique({ where: { userId: session.user.id }, select: { id: true } });
    const slot = await slotOf(me?.id);
    if (!slot) return NextResponse.json({ slot: null, personalBlock: me ? await personalLiveBlock(me.id) : null });
    // 방송실에 들어올 때마다 채널 스튜디오(방송실 1)의 설정을 맞춘다(연동·챗봇·사이트 설정 등)
    await syncChannelRooms(slot.hostType, slot.hostId);
    const sellers = await listHostSellers(slot.hostType, slot.hostId);
    return NextResponse.json({
      slot,
      hostLabel: HOST_LABEL[slot.hostType],
      hostName: await hostName(slot.hostType, slot.hostId),
      sellers: sellers.map((s) => ({ sellerId: s.sellerId, shopName: s.shopName, slug: s.slug, image: s.shopLogo, appearRate: s.appearRate, liveNow: s.liveNow })),
    });
  } catch (e) {
    return channelFail(e, "me");
  }
}
