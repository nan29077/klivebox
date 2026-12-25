import "server-only";
import { NextResponse } from "next/server";
import type { Prisma } from "@/generated/prisma";
import { prisma } from "@/lib/prisma";
import { OPENAI_API_KEY_SETTING, OPENAI_MODEL_SETTING, openAiConfigFromSettings } from "@/lib/openaiSettings";
import { influencerApiBlock } from "@/lib/influencerApiGuard";
import { roomAuth } from "@/lib/live/hostRoom";
import { parseManualIds, readManualState } from "@/lib/live/manualLive";
import { cleanWakeWord, DEFAULT_WAKE_WORD } from "./voiceCommand";
import { SHOP_TARGET } from "./assistantShared";

// AI 비서(음성으로 상품 등록, 2026-12-24) — 듣기·명령·등록 API 가 같이 쓰는 서버 도구.

/** 개인 셀러와 파트너·에이전시 채널 방송실이 같이 쓴다(방송실은 요청에 실린 방을 확인한다) */
export async function requireAssistantSeller() {
  const session = await roomAuth();
  const blocked = await influencerApiBlock(session);
  if (blocked) return { error: blocked };
  if (!session?.user?.id) return { error: NextResponse.json({ error: "로그인이 필요합니다." }, { status: 401 }) };
  if (session.user.role !== "SELLER") return { error: NextResponse.json({ error: "라이브 셀러만 이용할 수 있어요." }, { status: 403 }) };
  const seller = await prisma.sellerProfile.findUnique({
    where: { userId: session.user.id }, select: { id: true, slug: true, shopName: true, isApproved: true },
  });
  if (!seller) return { error: NextResponse.json({ error: "라이브 셀러 프로필이 없습니다." }, { status: 404 }) };
  if (!seller.isApproved) return { error: NextResponse.json({ error: "셀러 승인이 끝난 뒤에 이용할 수 있어요." }, { status: 403 }) };
  return { seller, slotNo: session.user.channelSlotNo ?? 0 };
}

const wakeKey = (sellerId: string) => `live.assistant.wake.${sellerId}`;

// 매 발화마다 전체 설정을 읽지 않는다. 키·호출어 변경은 다음 요청에 바로 반영한다.
export async function assistantSettings(sellerId: string) {
  const key = wakeKey(sellerId);
  const preview = process.env.NODE_ENV !== "production" && process.env.KLIVEBOX_LOCAL_PREVIEW === "1";
  const rows = await prisma.setting.findMany({
    where: { key: { in: preview ? [key] : [key, OPENAI_API_KEY_SETTING, OPENAI_MODEL_SETTING] } },
    select: { key: true, value: true },
  });
  const values = Object.fromEntries(rows.map(r => [r.key, r.value]));
  return { wakeWord: cleanWakeWord(values[key]), cfg: openAiConfigFromSettings(values) };
}

/** 셀러가 정한 부르는 말(없으면 "박스야") */
export async function sellerWakeWord(sellerId: string): Promise<string> {
  const row = await prisma.setting.findUnique({ where: { key: wakeKey(sellerId) }, select: { value: true } }).catch(() => null);
  return row?.value ? cleanWakeWord(row.value) : DEFAULT_WAKE_WORD;
}

export async function saveSellerWakeWord(sellerId: string, value: string): Promise<string> {
  await prisma.setting.upsert({ where: { key: wakeKey(sellerId) }, create: { key: wakeKey(sellerId), value }, update: { value } });
  return value;
}

/** 셀러 한 명이 1분에 보낼 수 있는 듣기 요청 수(부르는 말 모드에서 말소리 구간마다 1번) */
const HEAR_PER_MINUTE = 60;
const hearLog = new Map<string, number[]>();

export function hearAllowed(sellerId: string, now = Date.now()): boolean {
  const recent = (hearLog.get(sellerId) ?? []).filter((t) => now - t < 60_000);
  if (recent.length >= HEAR_PER_MINUTE) { hearLog.set(sellerId, recent); return false; }
  recent.push(now);
  hearLog.set(sellerId, recent);
  if (hearLog.size > 500) for (const [k, v] of hearLog) if (!v.some((t) => now - t < 60_000)) hearLog.delete(k);
  return true;
}

// ───── 비서가 다루는 방송 ─────
// 방송 기록이 있는 방송(liveId)과 YouTube만 방송(SHOP_TARGET, 셀러샵 "라이브 중 표시")을 같은 모양으로 읽는다.
const productSelect = {
  id: true, slug: true, name: true, basePrice: true, totalStock: true, thumbnail: true, isActive: true,
  shippingFee: true, freeShipping: true, freeShippingThreshold: true,
  isLiveOnly: true, isVoiceRegistered: true, sellerId: true, createdAt: true,
} as const;

export type AssistantRow = {
  no: number;
  productId: string;
  /** 방송 상품 줄 ID(YouTube만 방송은 없음) */
  linkId: string | null;
  isActive: boolean;
  livePrice: number | null;
  product: Prisma.ProductGetPayload<{ select: typeof productSelect }>;
};
export type AssistantTarget = { status: string; platform: string | null; playbackUrl: string | null; since: Date; rows: AssistantRow[] };

export async function loadTarget(targetId: string, sellerId: string, db: Prisma.TransactionClient = prisma, playback = false): Promise<AssistantTarget | null> {
  if (targetId === SHOP_TARGET) {
    const seller = await db.sellerProfile.findUnique({ where: { id: sellerId }, select: { isManualLive: true, manualLiveProductIds: true } });
    if (!seller) return null;
    const ids = parseManualIds(seller.manualLiveProductIds);
    const [state, shop] = await Promise.all([
      readManualState(sellerId, db),
      db.sellerShopProduct.findMany({ where: { sellerId, isActive: true, productId: { in: ids } }, select: { product: { select: productSelect } } }),
    ]);
    const byId = new Map(shop.map((s) => [s.product.id, s.product]));
    // 번호는 셀러샵 "현재 라이브 중 상품"에 보이는 순서와 같다
    const rows = ids.flatMap((id) => byId.get(id) ?? []).map((product, i) => ({
      no: i + 1, productId: product.id, linkId: null, isActive: false, livePrice: null, product,
    }));
    // 샵 관리 스위치로만 켠 표시는 시작 시각이 없다. 비서에서 시작을 눌러야 24시간 판매·자동 종료가 맞물린다.
    return { status: seller.isManualLive && state.startedAt ? "LIVE" : "READY", platform: "SHOP", playbackUrl: null, since: new Date(state.startedAt ?? 0), rows };
  }
  const live = await db.liveStream.findFirst({
    where: { id: targetId, sellerId },
    select: {
      status: true, platform: true, isPaused: true, createdAt: true, startedAt: true,
      seller: playback && { select: { ivsPlaybackUrl: true } },
      products: {
        orderBy: { sortOrder: "asc" },
        select: { id: true, productId: true, isActive: true, livePrice: true, sortOrder: true, product: { select: productSelect } },
      },
    },
  });
  if (!live) return null;
  return {
    status: live.status, platform: live.platform, since: live.startedAt ?? live.createdAt,
    playbackUrl: live.status === "LIVE" && live.platform === "IVS" && !live.isPaused ? live.seller?.ivsPlaybackUrl ?? null : null,
    // 시청 화면·챗봇이 쓰는 상품 번호(순서 + 1)와 같게 한다
    rows: live.products.map((r) => ({
      no: r.sortOrder + 1, productId: r.productId, linkId: r.id, isActive: r.isActive,
      livePrice: r.livePrice === null ? null : Number(r.livePrice), product: r.product,
    })),
  };
}

/** 사진 주소 — 업로드 결과(/uploads/… 또는 https://…)만 받는다 */
export function cleanPhotoUrl(v: unknown): string | null {
  if (typeof v !== "string") return null;
  const s = v.trim();
  if (!s || s.length > 1000) return null;
  if (s.startsWith("/") && !s.startsWith("//")) return s;
  return /^https?:\/\//i.test(s) ? s : null;
}
