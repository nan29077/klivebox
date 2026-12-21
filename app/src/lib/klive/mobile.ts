import { z } from "zod";
import { prisma } from "@/lib/prisma";
import { getHostSettings, listHostSellers, slotOf, syncChannelOf } from "@/lib/liveChannel";
import { roomTitleKey } from "@/lib/live/room";
import { sellerLiveProducts } from "@/lib/live/sellerProducts";
import { createSellerLive, updateSellerLiveProducts } from "@/lib/live/manage";
import { invalidateHotCache } from "@/lib/hotCache";
import { IVS_PLATFORM } from "@/lib/ivsRatesShared";
import { type Actor, ownedLive, StudioError } from "./auth";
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
  const titles = await prisma.setting.findMany({ where: { key: { in: rows.map(row => roomTitleKey(row.sellerId)) } } });
  const byKey = new Map(titles.map(t => [t.key, t.value]));
  return rows.map(r => ({ id: r.sellerId, number: r.slotNo, title: byKey.get(roomTitleKey(r.sellerId)) || "" }));
}

// 전체 상품·소속 셀러는 편집 화면에서만 조회한다. 송출 상태 폴링에 포함하지 않는다.
export async function mobileSetup(actor: Actor, liveId?: string) {
  if (!actor.deviceId) throw new StudioError("앱에서 로그인해 주세요.", 403);
  const { sellerId } = actor;
  const slot = await slotOf(sellerId);
  if (slot && !liveId) await syncChannelOf(sellerId);
  const [presenters, products, selected] = await Promise.all([
    slot && !liveId ? listHostSellers(slot.hostType, slot.hostId) : [],
    sellerLiveProducts(sellerId),
    liveId ? prisma.liveStreamProduct.findMany({
      where: { liveStreamId: liveId, liveStream: { sellerId } }, orderBy: { sortOrder: "asc" },
      select: { productId: true, isVisible: true, isActive: true, livePrice: true, product: { select: { name: true } } },
    }) : [],
  ]);
  return {
    roomId: sellerId, channel: !!slot,
    presenters: presenters.map(p => ({ id: p.sellerId, name: p.shopName, busy: p.liveNow })),
    products: products.map(p => ({ id: p.id, name: p.name, price: p.basePrice })),
    selected: selected.map(p => ({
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
  const ids = productIds.parse(data.productIds);
  let response;
  if (data.action === "createShow") {
    const title = z.string().trim().min(1).max(100).parse(data.title);
    const appearSellerId = studioId.nullish().parse(data.appearSellerId);
    if (appearSellerId && !(await slotOf(a.sellerId))) throw new StudioError("개인 방송에는 진행 셀러를 지정할 수 없습니다.");
    response = await createSellerLive(a.sellerId, { title, productIds: ids, appearSellerId, platform: IVS_PLATFORM }, true);
  } else {
    const live = await ownedLive(a.sellerId, data.liveId);
    const initialProducts = original.parse(data.initialProducts);
    response = await updateSellerLiveProducts(a.sellerId, { liveId: live.id, productIds: ids, initialProducts });
  }
  if (response.ok) {
    invalidateHotCache("live-detail:");
    notifyStudio(a.sellerId);
  }
  return response;
}
