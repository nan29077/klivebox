// 파트너·에이전시 라이브 채널 (2026-12-08, K 라이브 박스)
//
// 구조
//  - 채널 주인(파트너 PARTNER | 에이전시 AGENCY)마다 '방송실'을 동시 방송 수(기본 5, 최고관리자가 계정별로 바꿈)만큼 둔다.
//    방송실 1칸 = 숨은 셀러 프로필 1개(로그인 비밀번호 없음). 셀러 라이브 스튜디오·IVS·'셀러당 방송 하나' 규칙을 그대로 쓴다.
//  - 파트너 방송실: 소속 파트너 = 그 파트너, 개별 배분율 100% → 파트너가 (판매가 − 공급가 − 수수료 5.5%) + 본사 공급 상품 추가 수수료 3% 를 받는다.
//    방송실은 에이전시 소속이 아니라 에이전시 2% 는 붙지 않는다.
//  - 에이전시 방송실: 파트너·에이전시 소속 없음 → 파트너 몫·에이전시 2% 없음. 셀러 몫(수수료 뒤)을 에이전시 정산(lib/agencyLedger)으로 돌린다.
//  - 진행(출연) 셀러: 방송을 만들 때 소속 셀러 중에서 고른다(없어도 됨). 출연 수수료 = 채널 순이익 × %(주문 당시 % 고정)
//    채널 순이익 = 셀러가 팔았다면 받을 몫 − 플랫폼 수수료(5.5%). 파트너 방송실은 배분 전 셀러 몫(pool), 에이전시 방송실은 셀러 몫(sellerShare).
//  - 자체 송출 포인트는 채널 지갑(방송실 1) 하나로 함께 쓴다(lib/livePoints).
//  - 개인 방송 허용: 기본값 + 셀러별 값(셀러별 우선). 파트너·에이전시 중 한 곳이라도 끄면 그 셀러의 개인 방송을 막는다.
import crypto from "crypto";
import type { Prisma } from "@/generated/prisma";
import { prisma } from "@/lib/prisma";
import { calcOrderItems, loadSplitRateBook, type ItemCalc } from "@/lib/partnerSplit";
import { resolveApprover } from "@/lib/productApprover";
import { resolveSellerAvatar } from "@/lib/defaults";
import { sellerProfileImage } from "@/lib/sellerLive";
import { transactionWithRetry } from "@/lib/txRetry";

// 셀러샵에서 보여 주는 사진·캐릭터와 같은 우선순위와 기본 캐릭터를 사용한다.
const presenterSelect = {
  id: true, userId: true, slug: true, shopName: true, shopLogo: true, user: { select: { avatar: true, image: true } },
} as const;
function presenterImage(seller: Prisma.SellerProfileGetPayload<{ select: typeof presenterSelect }>) {
  return resolveSellerAvatar(seller.userId, sellerProfileImage(seller));
}

export type HostType = "PARTNER" | "AGENCY";
export const HOST_TYPES: HostType[] = ["PARTNER", "AGENCY"];
export const DEFAULT_MAX_CONCURRENT = 5;
export const MAX_CONCURRENT_LIMIT = 20;
export const HOST_LABEL: Record<HostType, string> = { PARTNER: "파트너", AGENCY: "에이전시" };
export const PLATFORM_FEE_TEXT = "5.5%";

const db = prisma as any;
const MINUTE = 60_000;

export class LiveChannelError extends Error {
  status: number;
  constructor(message: string, status = 400) {
    super(message);
    this.status = status;
  }
}

export function isHostType(v: unknown): v is HostType {
  return v === "PARTNER" || v === "AGENCY";
}

const num = (d: unknown) => (d == null ? 0 : Number(d));
const r0 = (n: number) => Math.round(n);

export function parseAppearRate(v: unknown): number | null {
  if (v === null || v === undefined || v === "") return null;
  const n = Number(v);
  if (!Number.isFinite(n) || n < 0 || n > 100) return null;
  return Math.round(n * 100) / 100;
}

// ───── 준비 여부(표가 없으면 기능 전체가 꺼진 것처럼 동작) ─────
let readyCache: { at: number; ok: boolean } | null = null;
export async function liveChannelReady(): Promise<boolean> {
  if (readyCache && Date.now() - readyCache.at < MINUTE) return readyCache.ok;
  let ok = false;
  try {
    await Promise.all([
      db.kliveboxLiveHost.findFirst({ select: { hostId: true } }),
      db.kliveboxLiveHostSeller.findFirst({ select: { sellerId: true } }),
      db.kliveboxLiveChannelSlot.findFirst({ select: { sellerId: true } }),
      db.kliveboxLiveAppearance.findFirst({ select: { liveStreamId: true } }),
      db.kliveboxAppearanceOrder.findFirst({ select: { orderId: true } }),
    ]);
    ok = true;
  } catch {
    ok = false;
  }
  readyCache = { at: Date.now(), ok };
  return ok;
}

// ───── 방송실(숨은 셀러 프로필) ─────
export type SlotInfo = { sellerId: string; hostType: HostType; hostId: string; slotNo: number };
let slotCache: { at: number; map: Map<string, SlotInfo> } | null = null;

export function resetChannelSlotCache() {
  slotCache = null;
}

/** 모든 방송실(30초 보관) — 목록에서 숨기는 용도. 권한 확인은 slotOf 로 DB 를 직접 읽는다 */
export async function channelSlotMap(): Promise<Map<string, SlotInfo>> {
  if (slotCache && Date.now() - slotCache.at < 30_000) return slotCache.map;
  const map = new Map<string, SlotInfo>();
  if (await liveChannelReady()) {
    try {
      const rows = await db.kliveboxLiveChannelSlot.findMany({ select: { sellerId: true, hostType: true, hostId: true, slotNo: true } });
      for (const r of rows) map.set(r.sellerId, { sellerId: r.sellerId, hostType: r.hostType, hostId: r.hostId, slotNo: r.slotNo });
    } catch {
      /* 표 없음 */
    }
  }
  slotCache = { at: Date.now(), map };
  return map;
}

export async function channelSlotIds(): Promise<string[]> {
  return [...(await channelSlotMap()).keys()];
}

/** where 에 '방송실 제외' 조건을 AND 로 덧붙인다(셀러 프로필 id 기준) */
export function excludeSlotWhere<T extends Record<string, any>>(where: T, slotIds: string[], field = "id"): T {
  if (!slotIds.length) return where;
  const prev = where.AND ? (Array.isArray(where.AND) ? where.AND : [where.AND]) : [];
  return { ...where, AND: [...prev, { [field]: { notIn: slotIds } }] };
}

export async function slotOf(sellerId: string | null | undefined): Promise<SlotInfo | null> {
  if (!sellerId || !(await liveChannelReady())) return null;
  try {
    const r = await db.kliveboxLiveChannelSlot.findUnique({ where: { sellerId } });
    return r ? { sellerId: r.sellerId, hostType: r.hostType, hostId: r.hostId, slotNo: r.slotNo } : null;
  } catch {
    return null;
  }
}

/** 자체 송출 포인트 지갑 — 방송실이면 그 채널의 방송실 1, 아니면 자기 자신 */
export async function walletSellerId(sellerId: string): Promise<string> {
  const s = await slotOf(sellerId);
  if (!s || s.slotNo === 1) return sellerId;
  try {
    const w = await db.kliveboxLiveChannelSlot.findFirst({ where: { hostType: s.hostType, hostId: s.hostId, slotNo: 1 }, select: { sellerId: true } });
    return w?.sellerId ?? sellerId;
  } catch {
    return sellerId;
  }
}

/** 이 지갑을 함께 쓰는 방송실들(지갑 자신 포함). 방송실이 아니면 [sellerId] */
export async function walletMembers(walletId: string): Promise<string[]> {
  const s = await slotOf(walletId);
  if (!s) return [walletId];
  try {
    const rows = await db.kliveboxLiveChannelSlot.findMany({ where: { hostType: s.hostType, hostId: s.hostId }, select: { sellerId: true } });
    return rows.map((r: any) => r.sellerId as string);
  } catch {
    return [walletId];
  }
}

/** 공식 샵(방송실 1)에 표시하는 방송과 장바구니는 같은 채널의 방송실만 공유한다. */
export async function shopRoomSellerIds(sellerId: string): Promise<string[]> {
  const slot = await slotOf(sellerId);
  if (slot?.slotNo !== 1) return [sellerId];
  return [...new Set([sellerId, ...await walletMembers(sellerId)])];
}

export async function hostName(hostType: HostType, hostId: string): Promise<string> {
  if (hostType === "PARTNER") {
    const p = await prisma.middleAdminProfile.findUnique({ where: { id: hostId }, select: { name: true, companyName: true } }).catch(() => null);
    return p?.companyName || p?.name || "파트너";
  }
  const a = await db.mallAgency.findUnique({ where: { id: hostId }, select: { name: true } }).catch(() => null);
  return a?.name || "에이전시";
}

// ───── 채널 설정 ─────
export type HostSettings = { maxConcurrent: number; personalLiveDefault: boolean; appearRateDefault: number };
const DEFAULT_SETTINGS: HostSettings = { maxConcurrent: DEFAULT_MAX_CONCURRENT, personalLiveDefault: true, appearRateDefault: 0 };

export async function getHostSettings(hostType: HostType, hostId: string): Promise<HostSettings> {
  if (!(await liveChannelReady())) return { ...DEFAULT_SETTINGS };
  const r = await db.kliveboxLiveHost.findUnique({ where: { hostType_hostId: { hostType, hostId } } }).catch(() => null);
  if (!r) return { ...DEFAULT_SETTINGS };
  return { maxConcurrent: Number(r.maxConcurrent) || DEFAULT_MAX_CONCURRENT, personalLiveDefault: r.personalLiveDefault !== false, appearRateDefault: num(r.appearRateDefault) };
}

async function requireReady() {
  if (!(await liveChannelReady())) throw new LiveChannelError("라이브 채널 표가 아직 DB 에 없어요. 배포 안내의 추가 SQL(hq_partner_agency_live_20261208.sql)을 실행하면 켜져요.", 503);
}

export async function saveHostDefaults(hostType: HostType, hostId: string, raw: { personalLiveDefault?: unknown; appearRateDefault?: unknown }, by: string | null) {
  await requireReady();
  const data: any = { updatedBy: by };
  if (typeof raw.personalLiveDefault === "boolean") data.personalLiveDefault = raw.personalLiveDefault;
  if (raw.appearRateDefault !== undefined) {
    const r = parseAppearRate(raw.appearRateDefault);
    if (r === null) throw new LiveChannelError("출연 수수료는 0~100% 사이로 넣어 주세요.");
    data.appearRateDefault = r;
  }
  await db.kliveboxLiveHost.upsert({ where: { hostType_hostId: { hostType, hostId } }, create: { hostType, hostId, ...data }, update: data });
  return getHostSettings(hostType, hostId);
}

/** 최고관리자: 동시 방송 수 */
export async function setHostMaxConcurrent(hostType: HostType, hostId: string, raw: unknown, by: string | null) {
  await requireReady();
  const n = Math.floor(Number(raw));
  if (!Number.isFinite(n) || n < 1 || n > MAX_CONCURRENT_LIMIT) throw new LiveChannelError(`동시 방송 수는 1~${MAX_CONCURRENT_LIMIT} 사이로 넣어 주세요.`);
  await db.kliveboxLiveHost.upsert({ where: { hostType_hostId: { hostType, hostId } }, create: { hostType, hostId, maxConcurrent: n, updatedBy: by }, update: { maxConcurrent: n, updatedBy: by } });
  return getHostSettings(hostType, hostId);
}

export async function listHostLimits(): Promise<{ hostType: HostType; hostId: string; maxConcurrent: number }[]> {
  if (!(await liveChannelReady())) return [];
  const rows = await db.kliveboxLiveHost.findMany({ select: { hostType: true, hostId: true, maxConcurrent: true } }).catch(() => []);
  return rows.map((r: any) => ({ hostType: r.hostType, hostId: r.hostId, maxConcurrent: Number(r.maxConcurrent) }));
}

// ───── 소속 셀러 ─────
/** 채널 주인의 소속 셀러(SellerProfile.id) — 방송실 제외 */
export async function hostSellerIds(hostType: HostType, hostId: string): Promise<string[]> {
  const slots = await channelSlotIds();
  if (hostType === "PARTNER") {
    const rows = await prisma.sellerProfile.findMany({ where: excludeSlotWhere({ middleAdminId: hostId }, slots), select: { id: true } });
    return rows.map((r) => r.id);
  }
  const tags = await db.mallSellerTag.findMany({ where: { agencyId: hostId }, select: { userId: true } }).catch(() => []);
  if (!tags.length) return [];
  const rows = await prisma.sellerProfile.findMany({ where: excludeSlotWhere({ userId: { in: tags.map((t: any) => t.userId) } }, slots), select: { id: true } });
  return rows.map((r) => r.id);
}

export type HostSellerRow = {
  sellerId: string;
  shopName: string;
  slug: string;
  shopLogo: string | null;
  personalLive: boolean; // 적용 값
  personalLiveOwn: boolean | null; // 셀러별 값(없으면 기본값)
  appearRate: number;
  appearRateOwn: number | null;
  liveNow: boolean; // 지금 방송 중(개인 방송 또는 채널 출연)
};

async function liveNowSet(sellerIds: string[]): Promise<Set<string>> {
  const out = new Set<string>();
  if (!sellerIds.length) return out;
  const own = await prisma.liveStream.findMany({ where: { sellerId: { in: sellerIds }, status: "LIVE" }, select: { sellerId: true } });
  for (const r of own) out.add(r.sellerId);
  if (await liveChannelReady()) {
    const apps = await db.kliveboxLiveAppearance.findMany({ where: { appearSellerId: { in: sellerIds } }, select: { appearSellerId: true, liveStreamId: true } }).catch(() => []);
    if (apps.length) {
      const live = await prisma.liveStream.findMany({ where: { id: { in: apps.map((a: any) => a.liveStreamId) }, status: "LIVE" }, select: { id: true } });
      const liveIds = new Set(live.map((l) => l.id));
      for (const a of apps) if (liveIds.has(a.liveStreamId)) out.add(a.appearSellerId);
    }
  }
  return out;
}

export async function listHostSellers(hostType: HostType, hostId: string): Promise<HostSellerRow[]> {
  const ids = await hostSellerIds(hostType, hostId);
  if (!ids.length) return [];
  const [profiles, settings, own, busy] = await Promise.all([
    prisma.sellerProfile.findMany({ where: { id: { in: ids } }, select: presenterSelect, orderBy: { shopName: "asc" } }),
    getHostSettings(hostType, hostId),
    (await liveChannelReady()) ? db.kliveboxLiveHostSeller.findMany({ where: { hostType, hostId, sellerId: { in: ids } } }).catch(() => []) : [],
    liveNowSet(ids),
  ]);
  const ownBy = new Map<string, any>((own as any[]).map((r) => [r.sellerId, r]));
  return profiles.map((p) => {
    const o = ownBy.get(p.id);
    const pl = o?.personalLive ?? null;
    const ar = o?.appearRate != null ? num(o.appearRate) : null;
    return {
      sellerId: p.id,
      shopName: p.shopName,
      slug: p.slug,
      shopLogo: presenterImage(p),
      personalLive: pl ?? settings.personalLiveDefault,
      personalLiveOwn: pl,
      appearRate: ar ?? settings.appearRateDefault,
      appearRateOwn: ar,
      liveNow: busy.has(p.id),
    };
  });
}

/** 셀러별 값 저장 — null 이면 기본값을 따른다 */
export async function saveHostSeller(hostType: HostType, hostId: string, raw: { sellerId?: unknown; personalLive?: unknown; appearRate?: unknown }) {
  await requireReady();
  const sellerId = typeof raw.sellerId === "string" ? raw.sellerId : "";
  if (!sellerId || !(await hostSellerIds(hostType, hostId)).includes(sellerId)) throw new LiveChannelError("소속 셀러가 아니에요.", 404);
  const data: any = {};
  if (raw.personalLive === null || typeof raw.personalLive === "boolean") data.personalLive = raw.personalLive;
  if (raw.appearRate !== undefined) {
    if (raw.appearRate === null || raw.appearRate === "") data.appearRate = null;
    else {
      const r = parseAppearRate(raw.appearRate);
      if (r === null) throw new LiveChannelError("출연 수수료는 0~100% 사이로 넣어 주세요.");
      data.appearRate = r;
    }
  }
  const key = { hostType_hostId_sellerId: { hostType, hostId, sellerId } };
  await db.kliveboxLiveHostSeller.upsert({ where: key, create: { hostType, hostId, sellerId, ...data }, update: data });
}

async function effectivePersonalLive(hostType: HostType, hostId: string, sellerId: string): Promise<boolean> {
  const [s, own] = await Promise.all([
    getHostSettings(hostType, hostId),
    db.kliveboxLiveHostSeller.findUnique({ where: { hostType_hostId_sellerId: { hostType, hostId, sellerId } } }).catch(() => null),
  ]);
  return own?.personalLive ?? s.personalLiveDefault;
}

export async function appearRateFor(hostType: HostType, hostId: string, sellerId: string): Promise<number> {
  const [s, own] = await Promise.all([
    getHostSettings(hostType, hostId),
    db.kliveboxLiveHostSeller.findUnique({ where: { hostType_hostId_sellerId: { hostType, hostId, sellerId } } }).catch(() => null),
  ]);
  return own?.appearRate != null ? num(own.appearRate) : s.appearRateDefault;
}

/** 셀러 개인 방송을 막아야 하면 안내 문구(파트너·에이전시 중 한 곳이라도 끄면 막는다). 방송실·표 없음이면 null */
export async function personalLiveBlock(sellerId: string): Promise<string | null> {
  if (!(await liveChannelReady())) return null;
  if (await slotOf(sellerId)) return null;
  const seller = await prisma.sellerProfile.findUnique({ where: { id: sellerId }, select: { middleAdminId: true, userId: true } }).catch(() => null);
  if (!seller) return null;
  if (seller.middleAdminId && !(await effectivePersonalLive("PARTNER", seller.middleAdminId, sellerId))) {
    return `소속 파트너(${await hostName("PARTNER", seller.middleAdminId)})가 개인 방송을 꺼 두었어요. 파트너 채널 방송에 진행 셀러로 출연할 수 있어요.`;
  }
  const tag = await db.mallSellerTag.findUnique({ where: { userId: seller.userId }, select: { agencyId: true } }).catch(() => null);
  if (tag?.agencyId && !(await effectivePersonalLive("AGENCY", tag.agencyId, sellerId))) {
    return `소속 에이전시(${await hostName("AGENCY", tag.agencyId)})가 개인 방송을 꺼 두었어요. 에이전시 채널 방송에 진행 셀러로 출연할 수 있어요.`;
  }
  return null;
}

// ───── 방송실 만들기 ─────
const slotEmail = (hostType: HostType, hostId: string, n: number) => `channel-${hostType.toLowerCase()}-${hostId}-${n}@channel.klivebox.local`.toLowerCase();

async function createSlot(hostType: HostType, hostId: string, n: number, name: string): Promise<string> {
  const now = new Date();
  const metered = new Date(now);
  metered.setSeconds(0, 0);
  const sellerId = await transactionWithRetry(prisma, async (tx: any) => {
    const email = slotEmail(hostType, hostId, n);
    // 예전에 만들다 실패한 계정이 남아 있으면 그대로 이어 쓴다
    let user = await tx.user.findUnique({ where: { email }, include: { sellerProfile: { select: { id: true } } } });
    if (!user) user = await tx.user.create({ data: { email, name: `${name} 방송실 ${n}`, role: "SELLER", isActive: true }, include: { sellerProfile: { select: { id: true } } } });
    let profileId: string | undefined = user.sellerProfile?.id;
    if (!profileId) {
      const slug = `ch-${hostType === "PARTNER" ? "p" : "a"}-${crypto.randomBytes(4).toString("hex")}-${n}`;
      const p = await tx.sellerProfile.create({
        data: {
          userId: user.id,
          slug,
          shopName: `${name} 라이브`,
          isApproved: true,
          approvedAt: now,
          selfStreamEnabled: true,
          selfStreamEnabledAt: now,
          ivsMeteredUntil: metered,
          ...(hostType === "PARTNER" ? { middleAdminId: hostId } : {}),
        },
        select: { id: true },
      });
      profileId = p.id;
    }
    await tx.kliveboxLiveChannelSlot.create({ data: { sellerId: profileId, hostType, hostId, slotNo: n } });
    // 파트너 방송실은 셀러 몫까지 모두 파트너 것(개별 배분율 100%)
    if (hostType === "PARTNER") {
      await tx.kliveboxPartnerSellerSplit.upsert({
        where: { sellerId: profileId },
        create: { sellerId: profileId, middleAdminId: hostId, partnerRate: 100 },
        update: { middleAdminId: hostId, partnerRate: 100 },
      });
    }
    return profileId as string;
  });
  resetChannelSlotCache();
  return sellerId;
}

export type ChannelSlot = {
  slotNo: number;
  sellerId: string;
  locked: boolean; // 동시 방송 수보다 뒤 칸(최고관리자가 수를 줄인 경우) — 들어갈 수 없다
  live: { id: string; title: string; status: string; shareCode: string; platform: string | null; startedAt: string | null; scheduledAt: string | null } | null;
  appearSeller: { sellerId: string; shopName: string; slug: string; image: string } | null;
};

/** 방송실을 동시 방송 수만큼 준비하고 상태를 돌려준다(새 칸은 방송실 1의 담은 상품을 복사) */
export async function ensureSlots(hostType: HostType, hostId: string): Promise<ChannelSlot[]> {
  await requireReady();
  const settings = await getHostSettings(hostType, hostId);
  let rows: any[] = await db.kliveboxLiveChannelSlot.findMany({ where: { hostType, hostId }, orderBy: { slotNo: "asc" } });
  const have = new Set(rows.map((r) => r.slotNo));
  const missing: number[] = [];
  for (let n = 1; n <= settings.maxConcurrent; n++) if (!have.has(n)) missing.push(n);
  if (missing.length) {
    const name = await hostName(hostType, hostId);
    const first = rows.find((r) => r.slotNo === 1);
    const template = first ? await prisma.sellerShopProduct.findMany({ where: { sellerId: first.sellerId }, select: { productId: true, isApproved: true, isActive: true, approverType: true, approverId: true, rejectionReason: true } }) : [];
    for (const n of missing) {
      // 처음 여는 화면에서 요청이 겹치면 한쪽이 먼저 만든다 — 진 쪽은 오류 대신 만들어진 방송실을 쓴다(2026-12-31)
      const sid = await createSlot(hostType, hostId, n, name).catch(async (e) => {
        if (e?.code !== "P2002") throw e;
        const made = await db.kliveboxLiveChannelSlot.findFirst({ where: { hostType, hostId, slotNo: n }, select: { sellerId: true } });
        if (!made) throw e;
        return made.sellerId as string;
      });
      if (template.length) {
        await prisma.sellerShopProduct.createMany({
          data: template.map((t) => ({ sellerId: sid, productId: t.productId, isApproved: t.isApproved, isActive: t.isActive, approverType: t.approverType, approverId: t.approverId, rejectionReason: t.rejectionReason })),
          skipDuplicates: true,
        });
      }
    }
    rows = await db.kliveboxLiveChannelSlot.findMany({ where: { hostType, hostId }, orderBy: { slotNo: "asc" } });
    // 새 방송실은 채널 스튜디오(방송실 1) 설정을 그대로 받는다
    await syncChannelRooms(hostType, hostId);
  }
  const sids = rows.map((r) => r.sellerId as string);
  const lives = sids.length
    ? await prisma.liveStream.findMany({
        where: { sellerId: { in: sids }, status: { in: ["LIVE", "SCHEDULED"] } },
        orderBy: [{ createdAt: "desc" }],
        select: { id: true, sellerId: true, title: true, status: true, shareCode: true, platform: true, startedAt: true, scheduledAt: true },
      })
    : [];
  // 방송실마다: 방송 중인 것 우선, 없으면 가장 최근 예정 방송
  const liveBy = new Map<string, (typeof lives)[number]>();
  for (const l of lives) {
    const cur = liveBy.get(l.sellerId);
    if (!cur || (cur.status !== "LIVE" && l.status === "LIVE")) liveBy.set(l.sellerId, l);
  }
  const liveIds = [...liveBy.values()].map((l) => l.id);
  const apps = liveIds.length ? await db.kliveboxLiveAppearance.findMany({ where: { liveStreamId: { in: liveIds } } }).catch(() => []) : [];
  const appBy = new Map<string, string>((apps as any[]).map((a) => [a.liveStreamId, a.appearSellerId]));
  const appSellers = appBy.size ? await prisma.sellerProfile.findMany({ where: { id: { in: [...new Set(appBy.values())] } }, select: presenterSelect }) : [];
  const presenterById = new Map(appSellers.map(s => [s.id, { sellerId: s.id, shopName: s.shopName, slug: s.slug, image: presenterImage(s) }]));
  return rows.map((r) => {
    const l = liveBy.get(r.sellerId) ?? null;
    const app = l ? appBy.get(l.id) : undefined;
    return {
      slotNo: r.slotNo,
      sellerId: r.sellerId,
      locked: r.slotNo > settings.maxConcurrent,
      live: l ? { id: l.id, title: l.title, status: l.status, shareCode: l.shareCode, platform: l.platform, startedAt: l.startedAt?.toISOString() ?? null, scheduledAt: l.scheduledAt?.toISOString() ?? null } : null,
      appearSeller: app ? presenterById.get(app) ?? null : null,
    };
  });
}

/** 방송실 들어가기 — 그 칸의 로그인 계정(User.id) */
export async function slotUserId(hostType: HostType, hostId: string, slotNo: number): Promise<string> {
  await requireReady();
  const settings = await getHostSettings(hostType, hostId);
  if (!(slotNo >= 1 && slotNo <= settings.maxConcurrent)) throw new LiveChannelError(`방송실은 ${settings.maxConcurrent}개까지 쓸 수 있어요.`);
  await ensureSlots(hostType, hostId);
  const row = await db.kliveboxLiveChannelSlot.findFirst({ where: { hostType, hostId, slotNo } });
  if (!row) throw new LiveChannelError("방송실을 찾을 수 없어요.", 404);
  const p = await prisma.sellerProfile.findUnique({ where: { id: row.sellerId }, select: { userId: true } });
  if (!p) throw new LiveChannelError("방송실을 찾을 수 없어요.", 404);
  return p.userId;
}

// ───── 채널 상품 담기 ─────
async function approvedPartnerIdsOfAgency(agencyId: string): Promise<string[]> {
  const { agencyLinks } = await import("@/lib/partnerAgency");
  return (await agencyLinks(agencyId)).map((l) => l.middleAdminId);
}

/** 에이전시 방송실이 이 파트너 상품을 팔 수 있는지(에이전시가 승인받은 파트너의 상품) */
export async function agencySlotCanUsePartnerProduct(sellerId: string, productMiddleAdminId: string): Promise<boolean | null> {
  const s = await slotOf(sellerId);
  if (!s) return null; // 방송실 아님 → 원래 규칙
  if (s.hostType !== "AGENCY") return null;
  return (await approvedPartnerIdsOfAgency(s.hostId)).includes(productMiddleAdminId);
}

function productScope(hostType: HostType, hostId: string, partnerIds: string[]) {
  const or: any[] = [{ middleAdminId: null }];
  if (hostType === "PARTNER") or.push({ middleAdminId: hostId });
  else if (partnerIds.length) or.push({ middleAdminId: { in: partnerIds } });
  return { isActive: true, isApproved: true, sellerId: null, OR: or };
}

export type ChannelProduct = { id: string; name: string; image: string | null; basePrice: number; source: "HQ" | "PARTNER"; partnerName: string | null; added: boolean; pending: boolean };

export async function listChannelProducts(hostType: HostType, hostId: string, q = ""): Promise<ChannelProduct[]> {
  const slots = await ensureSlots(hostType, hostId);
  const first = slots.find((s) => s.slotNo === 1);
  const partnerIds = hostType === "AGENCY" ? await approvedPartnerIdsOfAgency(hostId) : [];
  const where: any = productScope(hostType, hostId, partnerIds);
  if (q) where.name = { contains: q.slice(0, 50) };
  const [products, shop] = await Promise.all([
    prisma.product.findMany({ where, select: { id: true, name: true, images: true, basePrice: true, middleAdminId: true }, orderBy: { createdAt: "desc" }, take: 300 }),
    first ? prisma.sellerShopProduct.findMany({ where: { sellerId: first.sellerId }, select: { productId: true, isApproved: true } }) : [],
  ]);
  const shopBy = new Map(shop.map((s) => [s.productId, s]));
  const mids = [...new Set(products.map((p) => p.middleAdminId).filter((x): x is string => !!x))];
  const partners = mids.length ? await prisma.middleAdminProfile.findMany({ where: { id: { in: mids } }, select: { id: true, name: true, companyName: true } }) : [];
  const pName = new Map(partners.map((p) => [p.id, p.companyName || p.name]));
  const firstImage = (raw: unknown): string | null => {
    if (!raw) return null;
    if (Array.isArray(raw)) return (raw[0] as string) ?? null;
    try {
      const v = JSON.parse(String(raw));
      return Array.isArray(v) ? v[0] ?? null : null;
    } catch {
      return null;
    }
  };
  return products
    .map((p) => {
      const sp = shopBy.get(p.id);
      return {
        id: p.id,
        name: p.name,
        image: firstImage((p as any).images),
        basePrice: num(p.basePrice),
        source: (p.middleAdminId ? "PARTNER" : "HQ") as ChannelProduct["source"],
        partnerName: p.middleAdminId ? pName.get(p.middleAdminId) ?? "파트너" : null,
        added: !!sp,
        pending: !!sp && !sp.isApproved,
      };
    })
    .sort((a, b) => Number(b.added) - Number(a.added));
}

/** 채널 상품 담기·빼기 — 모든 방송실에 똑같이 반영 */
export async function setChannelProducts(hostType: HostType, hostId: string, raw: { add?: unknown; remove?: unknown }) {
  const slots = await ensureSlots(hostType, hostId);
  const ids = (v: unknown) => (Array.isArray(v) ? [...new Set(v.map((x) => String(x)).filter(Boolean))].slice(0, 200) : []);
  const add = ids(raw.add);
  const remove = ids(raw.remove);
  const partnerIds = hostType === "AGENCY" ? await approvedPartnerIdsOfAgency(hostId) : [];
  if (add.length) {
    const ok = await prisma.product.findMany({
      where: { AND: [productScope(hostType, hostId, partnerIds), { id: { in: add } }] },
      select: { id: true, middleAdminId: true, brandId: true, requireSellerApproval: true, brand: { select: { middleAdminId: true } } },
    });
    if (ok.length !== add.length) throw new LiveChannelError("이 채널에서 팔 수 없는 상품이 있어요(판매 중지·승인 전·다른 파트너 상품).");
    for (const s of slots) {
      for (const p of ok) {
        const { approverType, approverId } = resolveApprover({ productMiddleAdminId: p.middleAdminId, productBrandId: p.brandId, brandMiddleAdminId: p.brand?.middleAdminId ?? null });
        // 파트너 채널이 자기 상품을 담으면 바로 판매, 그 밖에는 상품 주인이 '셀러 판매 승인 받기'를 켠 상품만 승인 대기(셀러 상품 담기와 같은 규칙)
        const needApproval = Boolean(p.requireSellerApproval) && !(hostType === "PARTNER" && p.middleAdminId === hostId);
        const existing = await prisma.sellerShopProduct.findUnique({ where: { sellerId_productId: { sellerId: s.sellerId, productId: p.id } }, select: { id: true } });
        if (existing) continue;
        await prisma.sellerShopProduct.create({ data: { sellerId: s.sellerId, productId: p.id, isApproved: !needApproval, isActive: !needApproval, approverType, approverId } });
      }
    }
  }
  if (remove.length) {
    await prisma.sellerShopProduct.deleteMany({ where: { sellerId: { in: slots.map((s) => s.sellerId) }, productId: { in: remove } } });
  }
  return { added: add.length, removed: remove.length };
}

// ───── 진행(출연) 셀러 ─────
/** 셀러가 지금 다른 방송에 나오고 있으면 안내 문구(개인 방송 LIVE 또는 다른 채널 방송 LIVE 출연) */
export async function sellerBusyReason(sellerId: string, exceptLiveId?: string | null): Promise<string | null> {
  const own = await prisma.liveStream.findFirst({ where: { sellerId, status: "LIVE", ...(exceptLiveId ? { id: { not: exceptLiveId } } : {}) }, select: { id: true } });
  if (own) return "이 셀러는 지금 개인 방송 중이에요. 한 셀러는 동시에 방송 하나에만 나올 수 있어요.";
  if (!(await liveChannelReady())) return null;
  const apps = await db.kliveboxLiveAppearance.findMany({ where: { appearSellerId: sellerId }, select: { liveStreamId: true } }).catch(() => []);
  const others = (apps as any[]).map((a) => a.liveStreamId).filter((id) => id !== exceptLiveId);
  if (others.length) {
    const live = await prisma.liveStream.findFirst({ where: { id: { in: others }, status: "LIVE" }, select: { id: true } });
    if (live) return "이 셀러는 지금 다른 채널 방송에 출연 중이에요. 한 셀러는 동시에 방송 하나에만 나올 수 있어요.";
  }
  return null;
}

/** 방송 만들기에서 고른 진행 셀러 확인 — 방송실이 아니면 무시(null) */
export async function checkAppearSeller(channelSellerId: string, appearSellerId: unknown): Promise<{ slot: SlotInfo; appearSellerId: string } | null> {
  const slot = await slotOf(channelSellerId);
  if (!slot) return null;
  const id = typeof appearSellerId === "string" ? appearSellerId.trim() : "";
  if (!id) return null;
  if (!(await hostSellerIds(slot.hostType, slot.hostId)).includes(id)) throw new LiveChannelError("진행 셀러는 소속 셀러 중에서 골라 주세요.");
  const busy = await sellerBusyReason(id);
  if (busy) throw new LiveChannelError(busy, 409);
  return { slot, appearSellerId: id };
}

export async function setAppearance(liveStreamId: string, slot: SlotInfo, appearSellerId: string, tx: Pick<typeof prisma, "kliveboxLiveAppearance"> = prisma) {
  await tx.kliveboxLiveAppearance.upsert({
    where: { liveStreamId },
    create: { liveStreamId, appearSellerId, hostType: slot.hostType, hostId: slot.hostId },
    update: { appearSellerId, hostType: slot.hostType, hostId: slot.hostId },
  });
}

export async function appearanceOfLive(liveStreamId: string): Promise<string | null> {
  if (!(await liveChannelReady())) return null;
  const r = await db.kliveboxLiveAppearance.findUnique({ where: { liveStreamId } }).catch(() => null);
  return r?.appearSellerId ?? null;
}

/** 방송 시작 확인 — 채널 방송이면 진행 셀러가 다른 방송 중인지, 개인 방송이면 채널 출연 중인지·개인 방송 허용인지 */
export async function startLiveProblem(liveId: string, sellerId: string, replacing?: string): Promise<string | null> {
  if (!(await liveChannelReady())) return null;
  const slot = await slotOf(sellerId);
  if (slot) {
    // 2026-12-09 최고관리자가 동시 방송 수를 줄여 잠긴 방송실은 이미 들어와 있어도 방송을 시작할 수 없다
    const settings = await getHostSettings(slot.hostType, slot.hostId);
    if (slot.slotNo > settings.maxConcurrent) {
      return `이 방송실(방송실 ${slot.slotNo})은 지금 잠겨 있어요. 동시 방송은 ${settings.maxConcurrent}개까지라 방송실 1~${settings.maxConcurrent}에서만 방송할 수 있어요.`;
    }
    const app = await appearanceOfLive(liveId);
    return app ? sellerBusyReason(app, replacing ?? liveId) : null;
  }
  const block = await personalLiveBlock(sellerId);
  if (block) return block;
  return sellerBusyReason(sellerId, replacing ?? liveId);
}

type AppearanceSnapshot = {
  liveOriginId: string;
  appearSellerId?: string;
  appearHostType?: HostType;
  appearHostId?: string;
  appearRate?: number;
};

/** 주문 줄에 방송과 당시 출연료율을 함께 저장한다. */
export async function orderAppearanceSnapshots(sellerId: string, items: { productId: string; liveStreamId?: string; itemType?: string }[]) {
  const ids = [...new Set(items.flatMap(i => typeof i.liveStreamId === "string" ? [i.liveStreamId] : []))];
  const slot = await prisma.kliveboxLiveChannelSlot.findUnique({ where: { sellerId } });
  if (!slot && !ids.length) return [];
  const links = ids.length ? await prisma.liveStreamProduct.findMany({
    where: { liveStreamId: { in: ids }, liveStream: { sellerId }, productId: { in: items.map(i => i.productId) } },
    select: { liveStreamId: true, productId: true },
  }) : [];
  const linked = new Set(links.map(p => p.liveStreamId + "/" + p.productId));
  // 방송 경로 없이 방송실에서 바로 주문한 기존 동작도 유지한다.
  const running = slot && !ids.length ? await prisma.liveStream.findFirst({
    where: { sellerId, status: "LIVE" }, orderBy: { startedAt: "desc" }, select: { id: true },
  }) : null;
  const origins = items.map(i => i.liveStreamId && linked.has(i.liveStreamId + "/" + i.productId) ? i.liveStreamId : running?.id);
  const snapshots = new Map<string, AppearanceSnapshot>();
  if (slot && isHostType(slot.hostType)) {
    const appearances = await prisma.kliveboxLiveAppearance.findMany({
      where: { liveStreamId: { in: origins.filter((id): id is string => !!id) }, hostType: slot.hostType, hostId: slot.hostId },
    });
    const hostType = slot.hostType;
    const [host, rates] = await Promise.all([
      prisma.kliveboxLiveHost.findUnique({ where: { hostType_hostId: { hostType, hostId: slot.hostId } }, select: { appearRateDefault: true } }),
      prisma.kliveboxLiveHostSeller.findMany({ where: { hostType, hostId: slot.hostId, sellerId: { in: appearances.map(a => a.appearSellerId) } },
        select: { sellerId: true, appearRate: true } }),
    ]);
    const bySeller = new Map(rates.map(row => [row.sellerId, row.appearRate]));
    for (const a of appearances) snapshots.set(a.liveStreamId, {
      liveOriginId: a.liveStreamId, appearSellerId: a.appearSellerId, appearHostType: hostType,
      appearHostId: slot.hostId, appearRate: num(bySeller.get(a.appearSellerId) ?? host?.appearRateDefault ?? DEFAULT_SETTINGS.appearRateDefault),
    });
  }
  return origins.map(id => id ? snapshots.get(id) ?? { liveOriginId: id } : {});
}

/** 주문 생성 뒤: 채널 방송에서 판 주문이면 진행 셀러 출연 수수료 %를 고정 기록(실패해도 주문은 진행) */
export async function recordAppearanceOrder(orderId: string, sellerId: string, liveOrigin: string | null | undefined): Promise<void> {
  try {
    if (!(await liveChannelReady())) return;
    const slot = await slotOf(sellerId);
    if (!slot) return;
    let liveId: string | null = null;
    if (liveOrigin) {
      const own = await prisma.liveStream.findFirst({ where: { id: String(liveOrigin).slice(0, 64), sellerId }, select: { id: true } });
      liveId = own?.id ?? null;
    }
    if (!liveId) {
      const running = await prisma.liveStream.findFirst({ where: { sellerId, status: "LIVE" }, orderBy: { startedAt: "desc" }, select: { id: true } });
      liveId = running?.id ?? null;
    }
    if (!liveId) return;
    const app = await db.kliveboxLiveAppearance.findUnique({ where: { liveStreamId: liveId } });
    if (!app) return;
    const rate = await appearRateFor(slot.hostType, slot.hostId, app.appearSellerId);
    await db.kliveboxAppearanceOrder.upsert({
      where: { orderId },
      create: { orderId, liveStreamId: liveId, channelSellerId: sellerId, appearSellerId: app.appearSellerId, hostType: slot.hostType, hostId: slot.hostId, rate },
      update: {},
    });
  } catch (e) {
    console.error("[liveChannel] 출연 수수료 기록 실패(주문은 정상):", (e as Error)?.message ?? e);
  }
}

// ───── 정산 계산 ─────
const SETTLE_ORDER_SELECT = {
  id: true,
  orderNumber: true,
  paidAt: true,
  createdAt: true,
  sellerId: true,
  totalAmount: true,
  discountAmount: true,
  finalAmount: true,
  shippingFee: true,
  partialCancelAmount: true,
  cancelStatus: true,
  seller: { select: { commissionRate: true } },
  items: {
    select: {
      id: true,
      itemType: true,
      productId: true,
      productName: true,
      quantity: true,
      totalPrice: true,
      supplyPriceSnap: true,
      priceModelSnap: true,
      productCommissionRateSnap: true,
      sellerFeeRateSnap: true,
      isSellerProductSnap: true,
      recipientRole: true,
      recipientId: true,
    },
  },
} as const;

type CalcedOrder = { o: any; calcs: (ItemCalc | null)[]; names: string[] };

async function calcOrders(where: any): Promise<CalcedOrder[]> {
  const orders: any[] = await prisma.order.findMany({
    where: { ...where, paymentStatus: "COMPLETED", status: { notIn: ["CANCELLED", "REFUNDED", "REFUND_REQUESTED"] } },
    select: SETTLE_ORDER_SELECT as any,
  });
  if (!orders.length) return [];
  const pids = [...new Set(orders.flatMap((o) => o.items.map((i: any) => i.productId)))];
  const prods = pids.length ? await prisma.product.findMany({ where: { id: { in: pids } }, select: { id: true, supplyPrice: true, priceModel: true, commissionRate: true, sellerId: true, middleAdminId: true } }) : [];
  const pm = new Map(prods.map((p) => [p.id, p]));
  // 파트너 상품 주문은 그 파트너 비율도 읽어 둔다(에이전시 방송실은 소속 파트너가 없어 따로 넘겨야 파트너 몫이 맞다)
  const productPartners = prods.map((p) => p.middleAdminId).filter((x): x is string => !!x);
  const book = await loadSplitRateBook({ middleAdminIds: productPartners, sellerIds: orders.map((o) => o.sellerId), orderItemIds: orders.flatMap((o) => o.items.map((i: any) => i.id)) });
  const { getPlatformFees } = await import("@/lib/settlement");
  const fees = await getPlatformFees();
  return orders.map((o) => {
    const sellerRate = o.seller?.commissionRate != null ? Number(o.seller.commissionRate) : fees.sellerFeeRate;
    const calcs = calcOrderItems({ sellerId: o.sellerId, totalAmount: o.totalAmount, discountAmount: o.discountAmount, finalAmount: o.finalAmount, shippingFee: o.shippingFee, partialCancelAmount: o.partialCancelAmount, items: o.items }, (id) => pm.get(id) as any, sellerRate, book);
    const names: string[] = [];
    for (const it of o.items) if (it.productName && !names.includes(it.productName)) names.push(it.productName);
    return { o, calcs, names };
  });
}

/** 채널 순이익: 파트너 방송실 = Σ(배분 전 셀러 몫 − 수수료), 에이전시 방송실 = Σ(셀러 몫 − 수수료). 0원 하한 */
export function channelNet(hostType: HostType, calcs: (ItemCalc | null)[]): number {
  let net = 0;
  for (const c of calcs) if (c) net += (hostType === "PARTNER" ? c.pool : c.sellerShare) - c.fee;
  return Math.max(0, r0(net));
}

export function appearanceFee(net: number, rate: number): number {
  return Math.max(0, r0((Math.max(0, net) * (Number(rate) || 0)) / 100));
}

export type AppearanceFeeRow = {
  orderId: string;
  orderNumber: string;
  saleAt: Date;
  names: string[];
  hostType: HostType;
  hostId: string;
  channelSellerId: string;
  appearSellerId: string | null;
  rate: number;
  net: number;
  fee: number;
  cancelPending: boolean;
};

/** 출연 수수료(정산 대상 주문만 — 취소되면 빠지고 부분취소는 비율만큼 줄어든다) */
export async function appearanceFees(filter: { appearSellerId?: string; hostType?: HostType; hostId?: string; orderIds?: string[] }): Promise<Map<string, AppearanceFeeRow>> {
  const out = new Map<string, AppearanceFeeRow>();
  const where: any = {};
  if (filter.appearSellerId) where.appearSellerId = filter.appearSellerId;
  if (filter.hostType) where.hostType = filter.hostType;
  if (filter.hostId) where.hostId = filter.hostId;
  if (filter.orderIds) {
    if (!filter.orderIds.length) return out;
    where.orderId = { in: filter.orderIds };
  }
  const [legacy, lines] = await Promise.all([
    prisma.kliveboxAppearanceOrder.findMany({ where }),
    prisma.orderItem.findMany({
      where: {
        appearSellerId: filter.appearSellerId ?? { not: null }, appearHostType: filter.hostType,
        appearHostId: filter.hostId, orderId: where.orderId,
      },
      select: { id: true, orderId: true, appearSellerId: true, appearHostType: true, appearHostId: true, appearRate: true },
    }),
  ]);
  const oldByOrder = new Map(legacy.map(row => [row.orderId, row]));
  const byOrder = new Map<string, typeof lines>();
  for (const line of lines) {
    const group = byOrder.get(line.orderId) ?? [];
    group.push(line);
    byOrder.set(line.orderId, group);
  }
  const ids = [...new Set([...oldByOrder.keys(), ...byOrder.keys()])];
  if (!ids.length) return out;
  for (const { o, calcs, names } of await calcOrders({ id: { in: ids } })) {
    const payable = byOrder.get(o.id);
    const previous = oldByOrder.get(o.id);
    const groups = new Map<string, { seller: string; rate: number; calcs: (ItemCalc | null)[] }>();
    const indices = new Map<string, number>(o.items.map((it: { id: string }, i: number) => [it.id, i]));
    const includedNames = new Set<string>();
    const hostType = (payable?.[0].appearHostType ?? previous?.hostType) as HostType;
    if (payable) {
      for (const line of payable) {
        const index = indices.get(line.id)!;
        const rate = num(line.appearRate);
        const key = line.appearSellerId + "/" + rate;
        const group = groups.get(key) ?? { seller: line.appearSellerId!, rate, calcs: [] };
        group.calcs.push(calcs[index]);
        groups.set(key, group);
        includedNames.add(o.items[index].productName);
      }
    } else if (previous) {
      groups.set(previous.appearSellerId, { seller: previous.appearSellerId, rate: num(previous.rate), calcs });
    }
    const payees = [...groups.values()];
    const nets = payees.map(g => channelNet(hostType, g.calcs));
    const net = nets.reduce((sum, n) => sum + n, 0);
    const fee = payees.reduce((sum, g, i) => sum + appearanceFee(nets[i], g.rate), 0);
    out.set(o.id, {
      orderId: o.id, orderNumber: o.orderNumber, saleAt: o.paidAt ?? o.createdAt,
      names: payable ? [...includedNames] : names, hostType, hostId: (payable?.[0].appearHostId ?? previous?.hostId)!,
      channelSellerId: o.sellerId, appearSellerId: payees.every(g => g.seller === payees[0].seller) ? payees[0].seller : null,
      rate: payees.length === 1 ? payees[0].rate : net ? fee * 100 / net : 0, net, fee,
      cancelPending: ["REQUESTED", "DEPOSIT_CONFIRMED", "APPROVED"].includes(o.cancelStatus ?? ""),
    });
  }
  return out;
}

export type ChannelEarningRow = { orderId: string; orderNumber: string; names: string[]; saleAt: Date; amount: number; base: number; appearSellerId: string | null; appearFee: number };

/** 에이전시 채널 방송 매출 — 주문별 (셀러 몫 − 수수료) − 진행 셀러 출연 수수료 */
export async function channelOrderEarnings(hostType: HostType, hostId: string): Promise<ChannelEarningRow[]> {
  const slots: any[] = await db.kliveboxLiveChannelSlot.findMany({ where: { hostType, hostId }, select: { sellerId: true } });
  if (!slots.length) return [];
  const calced = await calcOrders({ sellerId: { in: slots.map((s) => s.sellerId) } });
  if (!calced.length) return [];
  const fees = await appearanceFees({ orderIds: calced.map((c) => c.o.id) });
  return calced
    .map(({ o, calcs, names }) => {
      let net = 0;
      let base = 0;
      for (const c of calcs) {
        if (!c) continue;
        net += c.sellerNet;
        base += c.payBase;
      }
      const ap = fees.get(o.id);
      const appearFee = ap?.fee ?? 0;
      return { orderId: o.id, orderNumber: o.orderNumber, names, saleAt: o.paidAt ?? o.createdAt, amount: Math.max(0, r0(net) - appearFee), base: r0(base), appearSellerId: ap?.appearSellerId ?? null, appearFee };
    })
    .filter((r) => r.amount > 0 || r.appearFee > 0);
}

// ───── 채널 스튜디오(대표 방송실 = 방송실 1) ─────
// 2026-12-08 2차: 샵·연동·챗봇·구매 알림·라이브 사이트 설정은 채널 스튜디오(방송실 1)에서 한 번만 하고,
// 나머지 방송실은 그 값을 그대로 복사해 쓴다(읽는 쪽 코드는 손대지 않는다). 공개 샵·알림톡 잔액·포인트도 방송실 1 하나.

/** 채널 대표(방송실 1) 셀러 id — 방송실이 아니면 자기 자신 */
export const channelRootId = walletSellerId;

/** 같은 채널의 모든 방송실(게임 목록 등 채널 공용 데이터). 방송실이 아니면 [sellerId] */
export async function channelMemberIds(sellerId: string): Promise<string[]> {
  return walletMembers(await walletSellerId(sellerId));
}

const SYNC_PROFILE_FIELDS = [
  "shopName",
  "shopDescription",
  "shopBanner",
  "shopLogo",
  "category",
  "mood",
  "shopThemeColor",
  "instagramUrl",
  "youtubeUrl",
  "tiktokUrl",
  "facebookUrl",
  "twitterUrl",
  "youtubeChannelId",
  "youtubeAccessToken",
  "youtubeRefreshToken",
  "youtubeTokenExpiry",
  "youtubeChannelTitle",
  "liveSiteSettings",
  "purchaseOverlaySound",
  "cartDiscountEnabled",
  "cartDiscountThreshold",
  "cartDiscountRate",
  "freeShippingThreshold",
  "enabledPayMethods",
  "shopSalesMode",
  "featureLiveCommerce",
  "businessType",
  "isBusinessOperator",
  "representativeName",
  "businessRegistrationNo",
  "telecomSalesLicenseNo",
  "businessAddress",
  "businessCategory",
  "csHours",
] as const;

// 챗봇 설정 중 '라이브마다 따로 도는 위치'는 복사하지 않는다
const CHATBOT_SKIP = new Set(["id", "sellerId", "createdAt", "updatedAt", "activeLiveId", "lastProcessedAt", "lastNudgeAt", "lastStatsAt", "lastCouponAt", "ytLiveChatId", "ytPageToken"]);

/** 방송실 1의 설정을 같은 채널의 다른 방송실에 똑같이 복사한다(실패해도 다른 동작은 막지 않는다) */
export async function syncChannelRooms(hostType: HostType, hostId: string): Promise<void> {
  try {
    if (!(await liveChannelReady())) return;
    const rows: any[] = await db.kliveboxLiveChannelSlot.findMany({ where: { hostType, hostId }, select: { sellerId: true, slotNo: true } });
    const root = rows.find((r) => r.slotNo === 1)?.sellerId as string | undefined;
    const others = rows.filter((r) => r.slotNo !== 1).map((r) => r.sellerId as string);
    if (!root || !others.length) return;
    const select = Object.fromEntries(SYNC_PROFILE_FIELDS.map((f) => [f, true]));
    const src: any = await prisma.sellerProfile.findUnique({ where: { id: root }, select: select as any });
    if (!src) return;
    await prisma.sellerProfile.updateMany({ where: { id: { in: others } }, data: src });
    // AI 챗봇
    const bot: any = await prisma.chatBotConfig.findUnique({ where: { sellerId: root } }).catch(() => null);
    if (bot) {
      const data = Object.fromEntries(Object.entries(bot).filter(([k]) => !CHATBOT_SKIP.has(k)));
      for (const sid of others) await prisma.chatBotConfig.upsert({ where: { sellerId: sid }, create: { sellerId: sid, ...data } as any, update: data as any });
    }
    // 구매 알림 감사 스티커
    const { purchaseStickerKey } = await import("@/lib/purchaseOverlayDesign");
    const sticker = await prisma.setting.findUnique({ where: { key: purchaseStickerKey(root) }, select: { value: true } }).catch(() => null);
    for (const sid of others) {
      const key = purchaseStickerKey(sid);
      if (sticker) await prisma.setting.upsert({ where: { key }, create: { key, value: sticker.value }, update: { value: sticker.value } });
      else await prisma.setting.deleteMany({ where: { key } });
    }
    // Facebook 연결(없으면 다른 방송실 연결도 지운다)
    const fb: any = await db.facebookConnection.findUnique({ where: { sellerId: root } }).catch(() => undefined);
    if (fb !== undefined) {
      if (fb) {
        const { sellerId: _s, createdAt: _c, updatedAt: _u, ...data } = fb;
        for (const sid of others) await db.facebookConnection.upsert({ where: { sellerId: sid }, create: { sellerId: sid, ...data }, update: data });
      } else {
        await db.facebookConnection.deleteMany({ where: { sellerId: { in: others } } });
      }
    }
  } catch (e) {
    console.error("[liveChannel] 방송실 설정 맞추기 실패:", (e as Error)?.message ?? e);
  }
}

/** 이 셀러가 채널 방송실이면 그 채널 전체를 맞춘다(셀러 설정 저장 뒤·방송 만들기/시작 전에 부른다) */
export async function syncChannelOf(sellerId: string | null | undefined): Promise<void> {
  const s = await slotOf(sellerId);
  if (s) await syncChannelRooms(s.hostType, s.hostId);
}

/** 방송실 1(채널 스튜디오)이 아닌 방송실이면 true — 채널 공통 설정을 여기서 바꾸지 못하게 할 때 */
export async function isSecondaryRoom(sellerId: string | null | undefined): Promise<boolean> {
  const s = await slotOf(sellerId);
  return !!s && s.slotNo !== 1;
}

export type ChannelLiveInfo = { hostType: HostType; hostId: string; slotNo: number; root: { id: string; slug: string; shopName: string; shopLogo: string | null }; appear: { id: string; slug: string; shopName: string; image: string | null } | null };

/** 라이브들의 채널 정보(채널 대표 샵·진행 셀러). 채널 방송이 아니면 맵에 없다 */
export async function channelLiveInfo(lives: { id: string; sellerId: string }[]): Promise<Map<string, ChannelLiveInfo>> {
  const out = new Map<string, ChannelLiveInfo>();
  if (!lives.length || !(await liveChannelReady())) return out;
  const map = await channelSlotMap();
  const chLives = lives.filter((l) => map.has(l.sellerId));
  if (!chLives.length) return out;
  try {
    const roots: any[] = await db.kliveboxLiveChannelSlot.findMany({ where: { slotNo: 1, OR: [...new Set(chLives.map((l) => `${map.get(l.sellerId)!.hostType}|${map.get(l.sellerId)!.hostId}`))].map((k) => ({ hostType: k.split("|")[0], hostId: k.split("|")[1] })) }, select: { sellerId: true, hostType: true, hostId: true } });
    const rootKey = new Map(roots.map((r) => [`${r.hostType}|${r.hostId}`, r.sellerId as string]));
    const apps: any[] = await db.kliveboxLiveAppearance.findMany({ where: { liveStreamId: { in: chLives.map((l) => l.id) } } });
    const appBy = new Map(apps.map((a) => [a.liveStreamId as string, a.appearSellerId as string]));
    const profIds = [...new Set([...rootKey.values(), ...appBy.values()])];
    const profs = profIds.length
      ? await prisma.sellerProfile.findMany({ where: { id: { in: profIds } }, select: presenterSelect })
      : [];
    const pBy = new Map(profs.map((p) => [p.id, p]));
    for (const l of chLives) {
      const s = map.get(l.sellerId)!;
      const r = pBy.get(rootKey.get(`${s.hostType}|${s.hostId}`) ?? l.sellerId);
      const aId = appBy.get(l.id);
      const a = aId ? pBy.get(aId) : undefined;
      out.set(l.id, {
        hostType: s.hostType,
        hostId: s.hostId,
        slotNo: s.slotNo,
        root: { id: r?.id ?? l.sellerId, slug: r?.slug ?? "", shopName: r?.shopName ?? "", shopLogo: r?.shopLogo ?? null },
        appear: a ? { id: a.id, slug: a.slug, shopName: a.shopName, image: presenterImage(a) } : null,
      });
    }
  } catch (e) {
    console.error("[liveChannel] 채널 방송 정보 읽기 실패:", (e as Error)?.message ?? e);
  }
  return out;
}

/** 공개 샵 주소: 방송실 2~ 의 샵 주소면 채널 대표(방송실 1) 샵 주소. 아니면 null */
export async function channelShopRedirectSlug(slug: string): Promise<string | null> {
  if (!(await liveChannelReady())) return null;
  const p = await prisma.sellerProfile.findUnique({ where: { slug }, select: { id: true } }).catch(() => null);
  if (!p) return null;
  const s = await slotOf(p.id);
  if (!s || s.slotNo === 1) return null;
  const rootId = await walletSellerId(p.id);
  const r = await prisma.sellerProfile.findUnique({ where: { id: rootId }, select: { slug: true } }).catch(() => null);
  return r?.slug && r.slug !== slug ? r.slug : null;
}

/**
 * 라이브 시작 알림을 받을 셀러들(채널 방송 = 채널 대표 + 진행 셀러, 아니면 그 셀러)과 알림톡 비용을 낼 셀러.
 * customerSellerIds: 구매 이력·라이브 대문 로그인을 찾을 셀러들(위 셀러 + 채널의 모든 방송실)
 */
export async function liveAudience(liveId: string, sellerId: string): Promise<{ followerSellerIds: string[]; customerSellerIds: string[]; billSellerId: string; channelName: string | null; appearName: string | null; rootSlug: string | null }> {
  const s = await slotOf(sellerId);
  if (!s) return { followerSellerIds: [sellerId], customerSellerIds: [sellerId], billSellerId: sellerId, channelName: null, appearName: null, rootSlug: null };
  const rootId = await walletSellerId(sellerId);
  const app = await appearanceOfLive(liveId);
  const [root, ap] = await Promise.all([
    prisma.sellerProfile.findUnique({ where: { id: rootId }, select: { shopName: true, slug: true } }),
    app ? prisma.sellerProfile.findUnique({ where: { id: app }, select: { shopName: true } }) : null,
  ]);
  // 알림톡 대상(구매·대문 로그인)은 채널의 다른 방송실에서 산 사람도 포함한다(2026-12-26)
  const rooms = await db.kliveboxLiveChannelSlot.findMany({ where: { hostType: s.hostType, hostId: s.hostId }, select: { sellerId: true } });
  const followerSellerIds = [...new Set([rootId, ...(app ? [app] : [])])];
  return { followerSellerIds, customerSellerIds: [...new Set([...followerSellerIds, sellerId, ...rooms.map((r: any) => r.sellerId as string)])], billSellerId: rootId, channelName: root?.shopName ?? null, appearName: ap?.shopName ?? null, rootSlug: root?.slug ?? null };
}

export type ChannelOrderRow = {
  orderId: string;
  orderNumber: string;
  createdAt: string;
  slotNo: number;
  liveTitle: string | null;
  liveCode: string | null;
  appearSeller: string | null;
  buyerName: string;
  productNames: string[];
  amount: number;
  status: string;
  paymentStatus: string;
  deliveryStatus: string | null;
};

/** 채널 주문 — 모든 방송실 주문을 한 화면에. 주문마다 어느 방송실·어느 방송·진행 셀러인지 */
export async function listChannelOrders(hostType: HostType, hostId: string, opts: { slotNo?: number | null; take?: number } = {}): Promise<ChannelOrderRow[]> {
  await requireReady();
  const slots: any[] = await db.kliveboxLiveChannelSlot.findMany({ where: { hostType, hostId }, select: { sellerId: true, slotNo: true } });
  const slotNoBy = new Map(slots.map((s) => [s.sellerId as string, s.slotNo as number]));
  const ids = slots.filter((s) => !opts.slotNo || s.slotNo === opts.slotNo).map((s) => s.sellerId as string);
  if (!ids.length) return [];
  const { VISIBLE_ORDER_FILTER } = await import("@/lib/orderCleanup");
  const orders: any[] = await prisma.order.findMany({
    where: { AND: [VISIBLE_ORDER_FILTER, { sellerId: { in: ids } }] },
    orderBy: { createdAt: "desc" },
    take: Math.min(Math.max(opts.take ?? 200, 1), 500),
    select: { id: true, orderNumber: true, createdAt: true, sellerId: true, liveStreamId: true, finalAmount: true, status: true, paymentStatus: true, deliveryStatus: true, shippingName: true, user: { select: { name: true } }, items: { select: { productName: true, liveOriginId: true, appearSellerId: true } } } as any,
  });
  if (!orders.length) return [];
  const liveIds = [...new Set(orders.flatMap(o => [o.liveStreamId, ...o.items.map((it: any) => it.liveOriginId)]).filter(Boolean))] as string[];
  const [lives, apOrders, apLives] = await Promise.all([
    liveIds.length ? prisma.liveStream.findMany({ where: { id: { in: liveIds } }, select: { id: true, title: true, shareCode: true } }) : [],
    db.kliveboxAppearanceOrder.findMany({ where: { orderId: { in: orders.map((o) => o.id) } }, select: { orderId: true, appearSellerId: true } }).catch(() => []),
    liveIds.length ? db.kliveboxLiveAppearance.findMany({ where: { liveStreamId: { in: liveIds } }, select: { liveStreamId: true, appearSellerId: true } }).catch(() => []) : [],
  ]);
  const liveBy = new Map(lives.map((l) => [l.id, l]));
  const apByOrder = new Map((apOrders as any[]).map((a) => [a.orderId as string, a.appearSellerId as string]));
  const apByLive = new Map((apLives as any[]).map((a) => [a.liveStreamId as string, a.appearSellerId as string]));
  const apIds = [...new Set([...apByOrder.values(), ...apByLive.values(), ...orders.flatMap(o => o.items.map((it: any) => it.appearSellerId).filter(Boolean))])];
  const apNames = apIds.length ? await prisma.sellerProfile.findMany({ where: { id: { in: apIds } }, select: { id: true, shopName: true } }) : [];
  const apName = new Map(apNames.map((p) => [p.id, p.shopName]));
  return orders.map((o) => {
    const l = o.liveStreamId ? liveBy.get(o.liveStreamId) : undefined;
    const ap = apByOrder.get(o.id) ?? (o.liveStreamId ? apByLive.get(o.liveStreamId) : undefined);
    const presenters = [...new Set<string>(o.items.map((it: any) => it.appearSellerId).filter(Boolean))];
    const shows = [...new Set<string>(o.items.map((it: any) => it.liveOriginId).filter(Boolean))].map(id => liveBy.get(id)).filter(Boolean);
    const names: string[] = [];
    for (const it of o.items ?? []) if (it.productName && !names.includes(it.productName)) names.push(it.productName);
    return {
      orderId: o.id,
      orderNumber: o.orderNumber,
      createdAt: new Date(o.createdAt).toISOString(),
      slotNo: slotNoBy.get(o.sellerId) ?? 0,
      liveTitle: shows.length ? shows.map(show => show!.title).join(", ") : l?.title ?? null,
      liveCode: shows.length > 1 ? null : shows[0]?.shareCode ?? l?.shareCode ?? null,
      appearSeller: presenters.length ? presenters.map(id => apName.get(id) ?? "셀러").join(", ") : ap ? apName.get(ap) ?? "셀러" : null,
      buyerName: o.user?.name || o.shippingName || "구매자",
      productNames: names,
      amount: num(o.finalAmount),
      status: o.status,
      paymentStatus: o.paymentStatus,
      deliveryStatus: o.deliveryStatus ?? null,
    };
  });
}

// ───── 채널 주인 확인(화면·API 공통) ─────
export type HostRef = { hostType: HostType; hostId: string; userId: string; name: string };

/** 로그인한 파트너·에이전시 본인 채널. 방송실 세션(채널 안)에서는 쓰지 않는다 */
export async function requireHost(session: any): Promise<HostRef> {
  const user = session?.user;
  if (!user?.id) throw new LiveChannelError("로그인이 필요해요.", 401);
  if (user.channelBack) throw new LiveChannelError("방송실 안에서는 쓸 수 없어요. 먼저 채널로 돌아가 주세요.", 403);
  if (user.role === "MIDDLE_ADMIN" && user.middleAdminId) {
    const p = await prisma.middleAdminProfile.findUnique({ where: { id: user.middleAdminId }, select: { isActive: true, isApproved: true } });
    if (!p?.isActive || !p.isApproved) throw new LiveChannelError("승인된 파트너만 쓸 수 있어요.", 403);
    return { hostType: "PARTNER", hostId: user.middleAdminId, userId: user.id, name: await hostName("PARTNER", user.middleAdminId) };
  }
  const { requireApprovedAgency } = await import("@/lib/agencyAccount");
  const link = await requireApprovedAgency(user.id);
  return { hostType: "AGENCY", hostId: link.agencyId, userId: user.id, name: link.agency.name };
}
