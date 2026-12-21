import "server-only";

import { getHostSettings, slotOf } from "@/lib/liveChannel";
import { ROOM_CHANNEL_PREFIX } from "./share";
import { prisma } from "@/lib/prisma";

// 채널 스튜디오가 모든 방에 복사하는 사이트 설정과 분리한다.
export const roomTitleKey = (roomId: string) => "live.roomTitle." + roomId;

export async function readRoomTitle(roomId: string) {
  const row = await prisma.setting.findUnique({ where: { key: roomTitleKey(roomId) }, select: { value: true } });
  return row?.value ?? "";
}

// 방송실마다 실제 시작한 방송만 연결한다. 예약·생성 시각, 송출 신호, 출연 셀러는 기준이 아니다.
export async function resolveLiveRoom(roomId: string) {
  if (!/^[a-zA-Z0-9_-]{1,64}$/.test(roomId)) return null;
  const seller = await prisma.sellerProfile.findUnique({
    where: { id: roomId, isApproved: true, user: { isActive: true, role: "SELLER" } },
    select: {
      shopName: true, slug: true,
      liveStreams: {
        where: { status: "LIVE" }, orderBy: { startedAt: "desc" }, take: 1,
        select: { shareCode: true },
      },
    },
  });
  if (!seller) return null;
  const current = seller.liveStreams[0];
  if (!current) {
    // 한도를 줄여도 이미 시작한 방송은 끝날 때까지 보여 준다.
    const slot = await slotOf(roomId);
    if (slot && slot.slotNo > (await getHostSettings(slot.hostType, slot.hostId)).maxConcurrent) return null;
  }
  // 종료 안내와 다시보기, 구매 유예 등은 다음 방송 시작 전까지 마지막 방송에 남긴다.
  const broadcast = current ?? await prisma.liveStream.findFirst({
    where: { sellerId: roomId, status: "ENDED", startedAt: { not: null } },
    orderBy: [{ startedAt: "desc" }, { endedAt: "desc" }],
    select: { shareCode: true },
  });
  return { code: broadcast?.shareCode ?? null, name: seller.shopName, slug: seller.slug, title: await readRoomTitle(roomId) };
}

export type LiveRoomState = NonNullable<Awaited<ReturnType<typeof resolveLiveRoom>>>;

// 공지·주문·팔로우는 실제 방송이 한 번도 없어도 사용한다. 공개 가능한 방만 조회한다.
export async function resolveChannelSeller(code: string) {
  if (code.startsWith(ROOM_CHANNEL_PREFIX)) {
    const sellerId = code.slice(ROOM_CHANNEL_PREFIX.length);
    return await resolveLiveRoom(sellerId) ? { sellerId } : null;
  }
  return prisma.liveStream.findUnique({ where: { shareCode: code }, select: { sellerId: true } });
}
