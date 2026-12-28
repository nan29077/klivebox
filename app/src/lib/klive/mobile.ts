import type { Prisma } from "@/generated/prisma";
import { z } from "zod";
import { ensureSellerIvsChannel, getIvsStreamState, isIvsConfigured } from "@/lib/ivs";
import { canIssueSellerStreamKey } from "@/lib/livePoints";
import { hasActiveLease } from "./active";
import { prisma } from "@/lib/prisma";
import { getHostSettings, listHostSellers, slotOf, syncChannelOf } from "@/lib/liveChannel";
import { roomTitleKey } from "@/lib/live/room";
import { sellerLiveProducts } from "@/lib/live/sellerProducts";
import { manageProduct } from "@/lib/live/manageProduct";
import { pastProductRanks } from "@/lib/live/productHistory";
import { createSellerLive, updateSellerLiveProducts } from "@/lib/live/manage";
import { invalidateHotCache } from "@/lib/hotCache";
import { IVS_PLATFORM } from "@/lib/ivsRatesShared";
import { type Actor, ownedShow, StudioError } from "./auth";
import { studioId } from "./model";
import { notifyStudio } from "./events";

export async function mobileRooms(sellerId: string) {
  const slot = await slotOf(sellerId);
  if (!slot) throw new StudioError("방송실을 확인해 주세요.", 403);
  const { hostType, hostId } = slot;
  const { maxConcurrent } = await getHostSettings(hostType, hostId);
  const rows = await prisma.kliveboxLiveChannelSlot.findMany({
    where: { hostType, hostId, slotNo: { gte: 1, lte: maxConcurrent } },
    orderBy: { slotNo: "asc" }, select: { slotNo: true, sellerId: true },
  });
  const [titles, running] = await Promise.all([
    prisma.setting.findMany({ where: { key: { in: rows.map(row => roomTitleKey(row.sellerId)) } } }),
    prisma.liveStream.findMany({
      where: { sellerId: { in: rows.map(row => row.sellerId) }, status: "LIVE" },
      select: { sellerId: true },
    }),
  ]);
  const liveRooms = new Set(running.map(show => show.sellerId));
  const byKey = new Map(titles.map(t => [t.key, t.value]));
  return rows.map(r => ({ id: r.sellerId, number: r.slotNo, live: liveRooms.has(r.sellerId), title: byKey.get(roomTitleKey(r.sellerId)) || "" }));
}

// 전체 상품·소속 셀러는 편집 화면에서만 조회한다. 송출 상태 폴링에 포함하지 않는다.
export async function mobileSetup(actor: Actor, liveId?: string, isLive = false) {
  if (!actor.deviceId) throw new StudioError("앱에서 로그인해 주세요.", 403);
  const { sellerId } = actor;
  const slot = await slotOf(sellerId);
  if (slot && !liveId) await syncChannelOf(sellerId);
  const [presenters, products, selected] = await Promise.all([
    slot && !liveId ? listHostSellers(slot.hostType, slot.hostId) : [],
    sellerLiveProducts(sellerId),
    liveId ? prisma.liveStreamProduct.findMany({
      where: { liveStreamId: liveId, liveStream: { sellerId } }, orderBy: { sortOrder: "asc" },
      select: { productId: true, sortOrder: true, isVisible: true, isActive: true, livePrice: true, product: { select: { name: true, basePrice: true } } },
    }) : [],
  ]);
  const past = liveId && isLive ? await pastProductRanks(prisma, liveId, selected.map(p => p.productId)) : null;
  return {
    roomId: sellerId, isLive, channel: !!slot,
    presenters: presenters.map(p => ({ id: p.sellerId, name: p.shopName, busy: p.liveNow })),
    products: products.map(p => ({ id: p.id, name: p.name, price: p.basePrice })),
    selected: selected.map(p => ({
      number: p.sortOrder + 1, pastRank: past?.get(p.productId), basePrice: Number(p.product.basePrice),
      id: p.productId, name: p.product.name, visible: p.isVisible, active: p.isActive,
      price: p.livePrice == null ? null : Number(p.livePrice),
    })),
  };
}

const productIds = z.array(studioId).max(500);
const original = z.array(z.object({
  id: studioId, visible: z.boolean(), active: z.boolean(), price: z.number().nullable(),
})).max(500);

export async function saveMobileShow(a: Actor, data: Record<string, unknown>) {
  if (!a.deviceId || data.roomId !== a.sellerId)
    throw new StudioError("방송실을 다시 확인해 주세요.", 409);
  if (data.action === "manageProduct") {
    const live = await ownedShow(a.sellerId, data.liveId);
    const result = await manageProduct(a.sellerId, live.id, data);
    if (result.ok) notifyStudio(a.sellerId);
    return result;
  }
  const ids = productIds.parse(data.productIds);
  let response;
  if (data.action === "createShow") {
    const title = z.string().trim().min(1).max(100).parse(data.title);
    const appearSellerId = studioId.nullish().parse(data.appearSellerId);
    if (appearSellerId && !(await slotOf(a.sellerId))) throw new StudioError("개인 방송에는 진행 셀러를 지정할 수 없습니다.");
    response = await createSellerLive(a.sellerId, { title, productIds: ids, appearSellerId, platform: IVS_PLATFORM }, true);
  } else {
    const live = await ownedShow(a.sellerId, data.liveId);
    const initialProducts = original.parse(data.initialProducts);
    response = await updateSellerLiveProducts(a.sellerId, { liveId: live.id, productIds: ids, initialProducts });
  }
  if (response.ok) {
    invalidateHotCache("live-detail:");
    notifyStudio(a.sellerId);
  }
  return response;
}

// 사용자가 직접 전환한 미연결 방송만 대상으로 한다. 기존 외부 링크·키·송출은 덮어쓰지 않는다.
export async function connectDirect(a: Actor, body: Record<string, unknown>) {
  const { sellerId } = a;
  if (body.roomId !== sellerId) throw new StudioError("방송실을 다시 확인해 주세요.", 409);
  const id = studioId.parse(body.liveId);
  const target: Prisma.LiveStreamWhereInput = {
    id, sellerId, status: { in: ["LIVE", "SCHEDULED"] },
    OR: [{ platform: null }, { platform: "YOUTUBE" }],
    externalUrl: null, streamKey: null, ivsStreamId: null,
  };
  const unavailable = () => new StudioError("연결된 방송은 전환할 수 없습니다. 방송 목록을 다시 확인해 주세요.", 409);
  if (!await prisma.liveStream.findFirst({ where: target, select: { id: true } })) throw unavailable();
  if (!isIvsConfigured()) throw new StudioError("이 서버는 자체 송출이 준비되지 않았습니다. 기존 방송을 유지합니다.", 503);
  if (!(await canIssueSellerStreamKey(sellerId)).ok) throw new StudioError("자체 송출 포인트 잔액을 확인해 주세요.", 402);
  const channel = await ensureSellerIvsChannel(sellerId);
  const signal = await getIvsStreamState(channel.channelArn);
  if (signal.live || signal.state !== "OFFLINE") throw new StudioError("기존 송출 신호를 먼저 확인해 주세요.", 409);
  await prisma.$transaction(async tx => {
    await tx.$queryRaw`SELECT id FROM seller_profiles WHERE id=${sellerId} FOR UPDATE`;
    if (await hasActiveLease(tx, sellerId)) throw unavailable();
    const changed = await tx.liveStream.updateMany({
      where: { ...target, seller: { ivsStreamKey: channel.streamKey, isManualLive: false } },
      data: { platform: IVS_PLATFORM, rtmpUrl: channel.ingestUrl, streamKey: channel.streamKey },
    });
    if (!changed.count) throw unavailable();
  });
  invalidateHotCache("live-detail:");
  notifyStudio(sellerId);
  return { ok: true };
}
