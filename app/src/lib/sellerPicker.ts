// 구매 회원 가입 단계 · 메인 셀러 바꾸기의 '셀러 고르기' 목록 (2026-11-28, K 라이브 박스)
// 승인된·활동 중인 셀러 전체(테스트 계정·승인 전·쉬는 셀러·몰 전용 셀러 제외). 라이브 중인 셀러가 맨 위, 그다음 구독자 많은 순.
// 서버 전용.
import { channelSlotIds } from "@/lib/liveChannel";
import { prisma } from "@/lib/prisma";
import { influencerOnlyUserIds } from "@/lib/mall/accounts";
import { countSubscribers } from "@/lib/subscription";
import { sellerProfileImage } from "@/lib/sellerLive";

export type PickableSeller = {
  id: string;
  slug: string;
  shopName: string;
  intro: string | null;
  category: string | null;
  image: string | null;
  isLive: boolean;
  liveCode: string | null;
  subscribers: number;
};

let cache: { at: number; list: PickableSeller[] } | null = null;

async function loadAll(): Promise<PickableSeller[]> {
  if (cache && Date.now() - cache.at < 30_000) return cache.list;
  const hidden = await influencerOnlyUserIds().catch(() => [] as string[]);
  const tests = await (prisma as any).testAccount
    .findMany({ select: { userId: true } })
    .then((r: { userId: string }[]) => r.map((x) => x.userId))
    .catch(() => [] as string[]);
  const exclude = [...new Set([...hidden, ...tests])];
  const rows = await prisma.sellerProfile.findMany({
    // 2026-12-08 파트너·에이전시 채널 방송실 제외
    where: { isApproved: true, user: { isActive: true, role: "SELLER" }, id: { notIn: await channelSlotIds().catch(() => [] as string[]) }, ...(exclude.length ? { userId: { notIn: exclude } } : {}) },
    select: {
      id: true, slug: true, shopName: true, shopDescription: true, category: true, shopLogo: true, isManualLive: true,
      user: { select: { avatar: true, image: true } },
      liveStreams: { where: { status: "LIVE" }, take: 1, select: { id: true, shareCode: true } },
    },
    take: 2000,
  });
  const subs = await countSubscribers(prisma, rows.map((r) => r.id)).catch(() => new Map<string, number>());
  const list = rows
    .map((r) => ({
      id: r.id,
      slug: r.slug,
      shopName: r.shopName,
      intro: r.shopDescription ? r.shopDescription.replace(/<[^>]*>/g, " ").replace(/\s+/g, " ").trim().slice(0, 80) || null : null,
      category: r.category ?? null,
      image: sellerProfileImage(r),
      isLive: r.isManualLive || r.liveStreams.length > 0,
      liveCode: r.liveStreams[0]?.shareCode ?? null,
      subscribers: subs.get(r.id) ?? 0,
    }))
    .sort((a, b) => Number(b.isLive) - Number(a.isLive) || b.subscribers - a.subscribers || a.shopName.localeCompare(b.shopName, "ko"));
  cache = { at: Date.now(), list };
  return list;
}

/** 셀러 고르기 목록(검색·카테고리·라이브만·페이지) */
export async function pickableSellers(opts: { q?: string; category?: string; liveOnly?: boolean; offset?: number; take?: number } = {}) {
  const all = await loadAll();
  const q = (opts.q ?? "").trim().toLowerCase();
  const filtered = all.filter(
    (s) => (!q || `${s.shopName} ${s.slug} ${s.intro ?? ""}`.toLowerCase().includes(q)) && (!opts.category || s.category === opts.category) && (!opts.liveOnly || s.isLive),
  );
  const offset = Math.max(0, opts.offset ?? 0);
  const take = Math.min(60, Math.max(1, opts.take ?? 30));
  const categories = [...new Set(all.map((s) => s.category).filter((c): c is string => !!c))].sort((a, b) => a.localeCompare(b, "ko"));
  return { total: filtered.length, liveCount: all.filter((s) => s.isLive).length, categories, items: filtered.slice(offset, offset + take), nextOffset: offset + take < filtered.length ? offset + take : null };
}

/** 슬러그·아이디로 셀러 1명(가입 단계에서 미리 선택할 때) */
export async function pickableSellerByRef(ref: string | null | undefined): Promise<PickableSeller | null> {
  if (!ref) return null;
  const all = await loadAll();
  return all.find((s) => s.slug === ref || s.id === ref) ?? null;
}
