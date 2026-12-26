import "server-only";
// 자체 송출 중에 셀러가 프리즘·OBS에서 YouTube 로도 직접 송출할 때, 그 YouTube 방송의 채팅방을 찾아 우리 채팅과 잇는다(2026-12-26).
// 우리 서버가 만든 동시 송출(중계) 방송이 있으면 그쪽이 우선이고 여기서는 찾지 않는다.
import { prisma } from "@/lib/prisma";
import { getSimulcastSetting, simulcastRunning } from "@/lib/simulcast";
import { getYoutubeVideoId } from "@/lib/youtubeAvailability";
import { fetchMyActiveBroadcasts, getValidYoutubeAccessToken } from "@/lib/youtubeOAuth";
import { youtubeQuotaRatio } from "./quota";

type DirectLive = { id: string; sellerId: string; ytLiveChatId: string | null };
export type DirectChat =
  | { chatId: string; isNew: boolean; reason?: undefined }
  | { chatId: null; isNew?: undefined; reason: "off" | "simulcast" | "not_connected" | "searching" };

// YouTube 사용 한도를 아끼려고 방송마다 1분에 한 번만 찾는다
const LOOKUP_INTERVAL_MS = 60_000;
const g = globalThis as unknown as { __ytDirectLookup?: Map<string, number> };
const lastLookup: Map<string, number> = g.__ytDirectLookup ?? (g.__ytDirectLookup = new Map());

/**
 * 같은 YouTube 채널을 쓰는 다른 방송(채널 방송실 2~5, YouTube 링크 방송, 동시 송출)이 이미 쓰는 채팅방.
 * 방송실 두 곳이 한 채팅방에 붙어 채팅이 섞이는 것을 막는다.
 */
async function usedByOthers(liveId: string, chatIds: string[], videoIds: string[]) {
  const others = await prisma.liveStream.findMany({
    where: {
      id: { not: liveId },
      status: "LIVE",
      OR: [{ ytLiveChatId: { in: chatIds } }, ...videoIds.map((v) => ({ externalUrl: { contains: v } }))],
    },
    select: { ytLiveChatId: true, externalUrl: true },
  });
  const relays = await prisma.liveSimulcast
    .findMany({ where: { liveStreamId: { not: liveId }, status: { in: ["STARTING", "LIVE"] }, broadcastId: { in: videoIds } }, select: { broadcastId: true } })
    .catch(() => []);
  return {
    chats: new Set(others.map((o) => o.ytLiveChatId)),
    videos: new Set([...others.map((o) => getYoutubeVideoId(o.externalUrl)), ...relays.map((r) => r.broadcastId)]),
  };
}

/** 셀러 채널에서 지금 켜져 있는 방송의 채팅방을 찾아 저장한다. 1분 안에 다시 부르면 찾지 않는다. */
async function lookup(live: DirectLive): Promise<string | null> {
  const now = Date.now();
  if (now - (lastLookup.get(live.id) ?? 0) < LOOKUP_INTERVAL_MS) return null;
  lastLookup.set(live.id, now);
  if (lastLookup.size > 500) for (const [id, at] of Array.from(lastLookup)) if (now - at > LOOKUP_INTERVAL_MS) lastLookup.delete(id);
  if ((await youtubeQuotaRatio()) >= 0.97) return null;

  const token = await getValidYoutubeAccessToken(live.sellerId);
  if (!token) return null;
  const found = (await fetchMyActiveBroadcasts(token)).filter((b) => b.liveChatId);
  if (!found.length) return null;
  // 지금 이어진 방송이 아직 켜져 있으면 그대로 둔다
  if (live.ytLiveChatId && found.some((b) => b.liveChatId === live.ytLiveChatId)) return null;
  const used = await usedByOthers(live.id, found.map((b) => b.liveChatId!), found.map((b) => b.videoId));
  const chatId = found.find((b) => !used.chats.has(b.liveChatId) && !used.videos.has(b.videoId))?.liveChatId ?? null;
  if (!chatId) return null;
  await prisma.liveStream.update({ where: { id: live.id }, data: { ytLiveChatId: chatId, ytNextPageToken: null } });
  return chatId;
}

/** 자체 송출 방송과 이어진 YouTube 채팅방 ID. 아직 없으면 찾아 보고, 못 찾으면 이유를 돌려준다. */
export async function directYoutubeChatId(live: DirectLive): Promise<DirectChat> {
  if (!(await getSimulcastSetting(live.sellerId)).enabled) return { chatId: null, reason: "off" };
  if (await simulcastRunning(live.id)) return { chatId: null, reason: "simulcast" };
  const seller = await prisma.sellerProfile.findUnique({ where: { id: live.sellerId }, select: { youtubeAccessToken: true } });
  if (!seller?.youtubeAccessToken) return { chatId: null, reason: "not_connected" };
  if (live.ytLiveChatId) return { chatId: live.ytLiveChatId, isNew: false };
  const chatId = await lookup(live);
  return chatId ? { chatId, isNew: true } : { chatId: null, reason: "searching" };
}

/** 이어진 YouTube 방송의 영상이 꺼졌을 때: 셀러가 새 방송을 켰으면 그 채팅방으로 옮긴다(없으면 그대로 둔다). */
export async function moveToNewDirectChat(live: DirectLive): Promise<boolean> {
  return !!(await lookup(live));
}
