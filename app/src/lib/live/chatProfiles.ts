import { prisma } from "@/lib/prisma";
import { normalizeProfileAvatar, pickRoleAvatar } from "@/lib/defaults";

// 채팅 프로필(2026-12-16) — 채팅 글쓴이 이름 왼쪽의 동그란 프로필과 방송 주인 표시.
//  - 올린 사진이 있으면 사진, 없으면 역할·성별에 따른 기본 캐릭터(avatarFallback). 사진을 못 불러오면 화면이 기본 캐릭터로 바꾼다.
//  - 방송 주인(그 방송의 셀러 계정)이 쓴 채팅은 대화명을 가게 이름으로, 프로필을 가게 이미지로 바꾼다.
//  - 보낸 사람 수만큼 한 번에 조회하고 60초 동안 기억한다.

type Profile = { avatar: string | null; avatarFallback: string };
const TTL_MS = 60_000;
const scope = globalThis as typeof globalThis & { liveChatProfiles?: Map<string, { at: number; value: Profile }> };
const memo = scope.liveChatProfiles ??= new Map<string, { at: number; value: Profile }>();

async function loadProfiles(userIds: string[]): Promise<Map<string, Profile>> {
  const now = Date.now();
  const out = new Map<string, Profile>();
  const missing: string[] = [];
  for (const id of userIds) {
    const hit = memo.get(id);
    if (hit && now - hit.at < TTL_MS) out.set(id, hit.value);
    else missing.push(id);
  }
  if (missing.length) {
    const users = await prisma.user.findMany({
      where: { id: { in: missing } },
      select: { id: true, avatar: true, role: true, gender: true },
    }).catch(() => []);
    const found = new Map(users.map(u => [u.id, u]));
    for (const id of missing) {
      const u = found.get(id);
      const value: Profile = {
        avatar: u ? normalizeProfileAvatar(u.avatar) : null,
        avatarFallback: pickRoleAvatar(id, u?.role ?? "BUYER", u?.gender ?? null),
      };
      memo.set(id, { at: now, value });
      out.set(id, value);
    }
    if (memo.size > 5000) memo.forEach((v, k) => { if (now - v.at >= TTL_MS) memo.delete(k); });
  }
  return out;
}

export type ChatProfileFields = {
  userId: string | null;
  avatar: string | null;
  avatarFallback: string | null;
  isOwner: boolean;
};

/**
 * 채팅 목록에 프로필을 붙인다.
 * owner: 방송 주인 판정에 쓰는 셀러 계정(userId 목록)과 시청 화면에 보이는 가게 이름·이미지.
 */
export async function attachChatProfiles<M extends { userId: string | null; nickname: string; isYoutube?: boolean; isSms?: boolean; isFacebook?: boolean; isSystem?: boolean; isBot?: boolean }>(
  messages: M[],
  owner: { userIds: string[]; shopName: string; image: string | null },
): Promise<(M & ChatProfileFields)[]> {
  const ids = Array.from(new Set(messages.map(m => m.userId).filter((x): x is string => !!x)));
  const profiles = await loadProfiles(ids);
  const ownerIds = new Set(owner.userIds.filter(Boolean));
  return messages.map(m => {
    // 유튜브·페이스북·문자에서 들어온 채팅과 시스템·봇 메시지는 기존 표시 그대로 둔다
    const external = m.isYoutube || m.isSms || m.isFacebook || m.isSystem || m.isBot;
    if (!m.userId || external) return { ...m, userId: m.userId ?? null, avatar: null, avatarFallback: null, isOwner: false };
    const isOwner = ownerIds.has(m.userId);
    const p = profiles.get(m.userId);
    return {
      ...m,
      nickname: isOwner ? owner.shopName : m.nickname,
      avatar: isOwner ? (owner.image ?? p?.avatar ?? null) : (p?.avatar ?? null),
      avatarFallback: p?.avatarFallback ?? null,
      isOwner,
    };
  });
}
