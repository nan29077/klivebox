import { transactionWithRetry } from "@/lib/txRetry";
import { prisma } from "@/lib/prisma";
import {
  EMPTY_CHANNEL, EMPTY_ROOM, FLOOD_OPTIONS, FROZEN_NOTICE, SAME_TEXT_WINDOW_MS, SLOW_OPTIONS,
  findBannedWord, sanitizeBannedWords,
  type LiveChatChannelState, type LiveChatRoomState, type PublicChatState,
} from "@/lib/live/chatShared";

// 라이브 채팅 관리(2026-12-16) — DB 변경 없이 기존 설정 표(settings, 키-값)에 글자(JSON)로 저장한다.
//  - 방송마다: live.chat.{방송 id}       (고정 공지·얼리기·느린 채팅·채팅 금지)
//  - 셀러 공통: liveChat.channel.{셀러 id} (자주 쓰는 문구·도배 방지 간격·차단 목록)
//  - 금칙어는 AI 챗봇 설정(chat_bot_configs.bannedWords)과 한 목록으로 합쳐 쓴다.
// 읽기는 3초 동안 기억해 시청자가 많아도 DB를 덜 읽는다.

const roomKey = (liveId: string) => `live.chat.${liveId}`;
const channelKey = (sellerId: string) => `liveChat.channel.${sellerId}`;
const READ_TTL_MS = 3000;

type Cached<T> = { at: number; value: T };
const scope = globalThis as typeof globalThis & { liveChatControlCache?: Map<string, Cached<unknown>> };
const cache = scope.liveChatControlCache ??= new Map<string, Cached<unknown>>();

async function cached<T>(key: string, load: () => Promise<T>): Promise<T> {
  const hit = cache.get(key) as Cached<T> | undefined;
  if (hit && Date.now() - hit.at < READ_TTL_MS) return hit.value;
  const value = await load();
  cache.set(key, { at: Date.now(), value });
  if (cache.size > 2000) {
    const cutoff = Date.now() - READ_TTL_MS;
    cache.forEach((v, k) => { if (v.at < cutoff) cache.delete(k); });
  }
  return value;
}
function forget(key: string) { cache.delete(key); }

function parse<T>(text: string | null | undefined, fallback: T): T {
  if (!text) return fallback;
  try { return { ...fallback, ...JSON.parse(text) } as T; } catch { return fallback; }
}

function cleanRoom(r: LiveChatRoomState): LiveChatRoomState {
  return {
    pin: r.pin && typeof r.pin.text === "string" && r.pin.text ? { text: r.pin.text, at: Number(r.pin.at) || Date.now() } : null,
    frozen: !!r.frozen,
    slowSeconds: (SLOW_OPTIONS as readonly number[]).includes(Number(r.slowSeconds)) ? Number(r.slowSeconds) : 0,
    mutes: r.mutes && typeof r.mutes === "object" ? r.mutes : {},
  };
}
function cleanChannel(c: LiveChatChannelState): LiveChatChannelState {
  return {
    quickPhrases: Array.isArray(c.quickPhrases) ? c.quickPhrases.filter(x => typeof x === "string") : [],
    floodSeconds: (FLOOD_OPTIONS as readonly number[]).includes(Number(c.floodSeconds)) ? Number(c.floodSeconds) : EMPTY_CHANNEL.floodSeconds,
    blocked: Array.isArray(c.blocked) ? c.blocked.filter(b => b && typeof b.userId === "string") : [],
  };
}

export function readRoom(liveId: string): Promise<LiveChatRoomState> {
  return cached(roomKey(liveId), async () => {
    const row = await prisma.setting.findUnique({ where: { key: roomKey(liveId) } });
    return cleanRoom(parse(row?.value, EMPTY_ROOM));
  });
}

export function readChannel(sellerId: string): Promise<LiveChatChannelState> {
  return cached(channelKey(sellerId), async () => {
    const row = await prisma.setting.findUnique({ where: { key: channelKey(sellerId) } });
    return cleanChannel(parse(row?.value, EMPTY_CHANNEL));
  });
}

export function readBannedWords(sellerId: string): Promise<string[]> {
  return cached(`banned.${sellerId}`, async () => {
    const row = await prisma.chatBotConfig.findUnique({ where: { sellerId }, select: { bannedWords: true } }).catch(() => null);
    try { return sanitizeBannedWords(JSON.parse(row?.bannedWords || "[]")); } catch { return []; }
  });
}

/** 설정 한 건을 잠그고 고친다(두 기기에서 동시에 바꿔도 한쪽이 사라지지 않게) */
async function mutateSetting<T>(key: string, fallback: T, clean: (v: T) => T, change: (v: T) => T | Promise<T>): Promise<T> {
  const next = await transactionWithRetry(prisma, async tx => {
    await tx.setting.createMany({ data: [{ key, value: JSON.stringify(fallback) }], skipDuplicates: true });
    const [row] = await tx.$queryRaw<{ value: string }[]>`SELECT value FROM settings WHERE \`key\` = ${key} FOR UPDATE`;
    const value = clean(parse(row?.value, fallback));
    const updated = clean(await change(value));
    await tx.setting.update({ where: { key }, data: { value: JSON.stringify(updated) } });
    return updated;
  });
  forget(key);
  return next;
}

export function updateRoom(liveId: string, change: (r: LiveChatRoomState) => LiveChatRoomState | Promise<LiveChatRoomState>) {
  return mutateSetting(roomKey(liveId), EMPTY_ROOM, cleanRoom, change);
}
export function updateChannel(sellerId: string, change: (c: LiveChatChannelState) => LiveChatChannelState | Promise<LiveChatChannelState>) {
  return mutateSetting(channelKey(sellerId), EMPTY_CHANNEL, cleanChannel, change);
}

export async function saveBannedWords(sellerId: string, words: unknown): Promise<string[]> {
  const list = sanitizeBannedWords(words);
  await prisma.chatBotConfig.upsert({
    where: { sellerId },
    update: { bannedWords: JSON.stringify(list) },
    create: { sellerId, bannedWords: JSON.stringify(list) },
  });
  forget(`banned.${sellerId}`);
  return list;
}

/** 시청 화면에 내려 주는 공개 상태 */
export async function publicChatState(liveId: string): Promise<PublicChatState> {
  const room = await readRoom(liveId).catch(() => EMPTY_ROOM);
  return { pin: room.pin, frozen: room.frozen, slowSeconds: room.slowSeconds };
}

/** 지금 채팅 금지 중인지(풀리는 시각, 0 = 방송 끝까지) */
export function activeMute(room: LiveChatRoomState, userId: string): number | null {
  const m = room.mutes[userId];
  if (!m) return null;
  if (m.until === 0 || m.until > Date.now()) return m.until;
  return null;
}

export type ViewerChatCheck =
  | { ok: false; status: number; error: string }
  | { ok: true; hidden: boolean; bannedWord: string | null };

/**
 * 시청자 채팅 보내기 전에 확인한다(진행자·최고관리자는 거치지 않는다).
 * 차단 → 채팅 금지 → 얼리기 → 느린 채팅·도배 방지 → 같은 내용 30초 → 금칙어(저장은 하되 다른 사람에게 가림) 순서.
 */
export async function checkViewerChat(input: {
  liveId: string; sellerId: string; userId: string; text: string; isHost: boolean;
}): Promise<ViewerChatCheck> {
  const { liveId, sellerId, userId, text, isHost } = input;
  const [room, channel, banned] = await Promise.all([
    readRoom(liveId).catch(() => EMPTY_ROOM),
    readChannel(sellerId).catch(() => EMPTY_CHANNEL),
    readBannedWords(sellerId).catch(() => [] as string[]),
  ]);
  if (isHost) return { ok: true, hidden: false, bannedWord: null };

  if (channel.blocked.some(b => b.userId === userId)) {
    return { ok: false, status: 403, error: "이 셀러의 방송에서는 채팅할 수 없어요." };
  }
  const muteUntil = activeMute(room, userId);
  if (muteUntil !== null) {
    const left = muteUntil === 0 ? null : Math.max(1, Math.ceil((muteUntil - Date.now()) / 60_000));
    return { ok: false, status: 403, error: left ? `채팅이 잠시 제한됐어요. ${left}분 뒤에 다시 보낼 수 있어요.` : "이 방송에서는 채팅이 제한됐어요." };
  }
  if (room.frozen) return { ok: false, status: 403, error: FROZEN_NOTICE };

  const gapSec = Math.max(room.slowSeconds, channel.floodSeconds);
  const since = new Date(Date.now() - Math.max(gapSec * 1000, SAME_TEXT_WINDOW_MS));
  const recent = await prisma.liveChatMessage.findMany({
    where: { liveStreamId: liveId, userId, createdAt: { gte: since } },
    select: { message: true, createdAt: true },
    orderBy: { createdAt: "desc" },
    take: 20,
  });
  if (gapSec > 0 && recent[0]) {
    const waitMs = recent[0].createdAt.getTime() + gapSec * 1000 - Date.now();
    if (waitMs > 0) {
      return { ok: false, status: 429, error: room.slowSeconds >= gapSec && room.slowSeconds > 0
        ? `느린 채팅 중이에요. ${Math.ceil(waitMs / 1000)}초 뒤에 보내 주세요.`
        : `너무 빨라요. ${Math.ceil(waitMs / 1000)}초 뒤에 보내 주세요.` };
    }
  }
  const sameCutoff = Date.now() - SAME_TEXT_WINDOW_MS;
  if (recent.some(m => m.createdAt.getTime() >= sameCutoff && m.message.trim() === text.trim())) {
    return { ok: false, status: 429, error: "같은 내용은 30초 뒤에 다시 보낼 수 있어요." };
  }
  const word = findBannedWord(text, banned);
  return { ok: true, hidden: !!word, bannedWord: word };
}
