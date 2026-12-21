import { NextResponse } from "next/server";
import { auth } from "@/lib/auth";
import { prisma } from "@/lib/prisma";
import { hotCached, invalidateHotCache } from "@/lib/hotCache";
import { resolveLiveRoom, roomTitleKey } from "@/lib/live/room";
import { LIVE_ROOM_TITLE_MAX } from "@/lib/live/share";
import { getHostSettings, requireHost, slotOf } from "@/lib/liveChannel";
import { channelFail } from "@/app/api/live-channel/_shared";

export const dynamic = "force-dynamic";

export async function GET(_: Request, { params }: { params: { roomId: string } }) {
  const room = await hotCached("live-room:" + params.roomId, 1000, () => resolveLiveRoom(params.roomId));
  return NextResponse.json(room, {
    status: room ? 200 : 404, headers: { "Cache-Control": "no-store" },
  });
}

export async function PATCH(req: Request, { params }: { params: { roomId: string } }) {
  try {
    const session = await auth();
    if (!session?.user?.id) return NextResponse.json({ error: "로그인이 필요합니다." }, { status: 401 });
    const { roomId } = params;
    const seller = await prisma.sellerProfile.findUnique({
      where: { id: roomId, isApproved: true, user: { isActive: true, role: "SELLER" } },
      select: { id: true, userId: true },
    });
    const denied = () => NextResponse.json({ error: "이 방송실의 제목을 변경할 권한이 없습니다." }, { status: 403 });
    if (!seller) return denied();
    const slot = await slotOf(seller.id);
    // 본인 방송실 안에서 편집하거나 승인된 채널 운영자가 소유한 방만 편집한다.
    if (session.user.role !== "SELLER" || seller.userId !== session.user.id) {
      if (!slot) return denied();
      const host = await requireHost(session);
      if (host.hostType !== slot.hostType || host.hostId !== slot.hostId) return denied();
    }
    if (slot && slot.slotNo > (await getHostSettings(slot.hostType, slot.hostId)).maxConcurrent) return denied();
    const body = await req.json().catch(() => null);
    if (typeof body?.title !== "string") return NextResponse.json({ error: "방송실 제목을 확인해 주세요." }, { status: 400 });
    const title = body.title.normalize("NFC").replace(/[\s\p{Cc}]+/gu, " ").trim();
    if (title.length > LIVE_ROOM_TITLE_MAX) {
      return NextResponse.json({ error: `방송실 제목은 ${LIVE_ROOM_TITLE_MAX}자까지 입력할 수 있어요.` }, { status: 400 });
    }
    const key = roomTitleKey(seller.id);
    if (title) await prisma.setting.upsert({ where: { key }, create: { key, value: title }, update: { value: title } });
    else await prisma.setting.deleteMany({ where: { key } });
    invalidateHotCache("live-room:" + seller.id);
    invalidateHotCache("live-detail:");
    return NextResponse.json({ title });
  } catch (error) {
    return channelFail(error, "방송실 제목 변경");
  }
}
