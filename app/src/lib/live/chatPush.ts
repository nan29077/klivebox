// 새 채팅을 열린 시청 화면·셀러 채팅 창에 바로 보낸다(2026-12-22).
//  예전에는 시청 화면이 8초마다 다시 읽을 때만 남의 채팅이 보여 셀러의 답이 늦어졌다.
//  - 채팅마다 시청자 전원이 다시 조회하지 않도록 채팅 내용을 실시간 연결로 함께 보낸다.
//  - 몰려 올라오면 0.3초 동안 모아 한 번에 보낸다. 가려진 채팅은 보내지 않는다.
//  - 실시간 연결이 끊긴 화면은 예전처럼 8초 주기 조회로 받는다.
import { prisma } from "@/lib/prisma";
import { hotCached, invalidateHotCache } from "@/lib/hotCache";
import { sellerProfileImage } from "@/lib/sellerLive";
import { isFacebookMessage } from "@/lib/livePlatform";
import { channelLiveInfo } from "@/lib/liveChannel";
import { attachChatProfiles } from "@/lib/live/chatProfiles";
import { hasLiveListeners, publishLiveChat } from "@/lib/live/productEvents";

const GATHER_MS = 300;
const MAX_PUSH = 50;
type Pending = { since: Date; timer: ReturnType<typeof setTimeout> };
const scope = globalThis as typeof globalThis & { liveChatPush?: Map<string, Pending> };
const pending = scope.liveChatPush ??= new Map<string, Pending>();

/** 방송 주인 표시 기준(시청 화면 상세와 같음) — 1분 동안 기억한다 */
const chatOwner = (liveId: string) => hotCached("live-chat-owner:" + liveId, 60_000, async () => {
  const select = { userId: true, shopName: true, shopLogo: true, user: { select: { avatar: true } } } as const;
  const live = await prisma.liveStream.findUnique({ where: { id: liveId }, select: { sellerId: true, seller: { select } } });
  if (!live) return null;
  const info = (await channelLiveInfo([{ id: liveId, sellerId: live.sellerId }]).catch(() => null))?.get(liveId);
  const root = info && info.root.id !== live.sellerId
    ? await prisma.sellerProfile.findUnique({ where: { id: info.root.id }, select }) : null;
  const shown = root ?? live.seller;
  return { userIds: [live.seller.userId, root?.userId ?? ""], shopName: shown.shopName, image: sellerProfileImage(shown) };
});

async function flush(liveId: string, since: Date) {
  const [rows, owner] = await Promise.all([
    prisma.liveChatMessage.findMany({
      where: { liveStreamId: liveId, isHidden: false, createdAt: { gte: since } },
      orderBy: { createdAt: "desc" }, take: MAX_PUSH,
    }),
    chatOwner(liveId),
  ]);
  if (!rows.length || !owner) return;
  const messages = await attachChatProfiles(rows.map(m => ({
    id: m.id, userId: m.userId, nickname: m.nickname, message: m.message, createdAt: m.createdAt,
    isManager: m.isManager, isSystem: m.isSystem, isBot: m.isBot, isYoutube: m.isYoutube,
    isSms: m.isSms, isFacebook: isFacebookMessage(m),
  })), owner);
  publishLiveChat(liveId, messages);
}

/** 새 채팅을 저장한 뒤 부른다. since: 이번에 저장한 채팅 중 가장 오래된 작성 시각 */
export function pushLiveChat(liveId: string, since: Date) {
  invalidateHotCache("live-detail:");
  if (!hasLiveListeners(liveId)) return;
  const waiting = pending.get(liveId);
  if (waiting) {
    if (since < waiting.since) waiting.since = since;
    return;
  }
  const next: Pending = {
    since,
    timer: setTimeout(() => {
      pending.delete(liveId);
      flush(liveId, next.since).catch(e => console.error("[live:chat] 실시간 전달 실패", (e as Error)?.message));
    }, GATHER_MS),
  };
  pending.set(liveId, next);
}
