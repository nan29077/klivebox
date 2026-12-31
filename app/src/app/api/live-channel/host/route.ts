// 파트너·에이전시 › 라이브 커머스 (2026-12-08, K 라이브 박스)
// GET               → 채널 설정·방송실 상태·소속 셀러(개인 방송 허용·출연 수수료)
// GET ?products=1&q= → 채널에서 팔 수 있는 상품(담은 상품 먼저)
// GET ?orders=1&slot= → 채널 주문(모든 방송실, 주문마다 방송실·방송·진행 셀러) — 2026-12-08 2차
// PATCH { action: "defaults", personalLiveDefault?, appearRateDefault? }
// PATCH { action: "seller", sellerId, personalLive?: boolean|null, appearRate?: number|null }
// PATCH { action: "products", add?: string[], remove?: string[] }
import { NextRequest, NextResponse } from "next/server";
import { auth } from "@/lib/auth";
import { ensureSlots, getHostSettings, listChannelOrders, listChannelProducts, listHostSellers, liveChannelReady, requireHost, saveHostDefaults, saveHostSeller, setChannelProducts, syncChannelRooms } from "@/lib/liveChannel";
import { channelFail } from "../_shared";
import { roomTitleKey } from "@/lib/live/room";
import { prisma } from "@/lib/prisma";

export const dynamic = "force-dynamic";

export async function GET(req: NextRequest) {
  try {
    const host = await requireHost(await auth());
    if (!(await liveChannelReady())) return NextResponse.json({ ready: false, host });
    const url = new URL(req.url);
    if (url.searchParams.get("products")) {
      return NextResponse.json({ ready: true, products: await listChannelProducts(host.hostType, host.hostId, (url.searchParams.get("q") || "").trim()) });
    }
    if (url.searchParams.get("orders")) {
      const rawSlot = Math.floor(Number(url.searchParams.get("slot") || 0));
      const slot = rawSlot >= 1 && rawSlot <= 100 ? rawSlot : null;
      return NextResponse.json({ ready: true, orders: await listChannelOrders(host.hostType, host.hostId, { slotNo: slot }) });
    }
    const [settings, allSlots, sellers] = await Promise.all([getHostSettings(host.hostType, host.hostId), ensureSlots(host.hostType, host.hostId), listHostSellers(host.hostType, host.hostId)]);
    // 정한 개수만큼만 보여 준다. 개수를 줄일 때 방송 중이던 뒤 칸은 그 방송이 끝날 때까지만 보인다
    const visible = allSlots.filter((s) => s.slotNo <= settings.maxConcurrent || s.live?.status === "LIVE");
    const titles = await prisma.setting.findMany({ where: { key: { in: visible.map(s => roomTitleKey(s.sellerId)) } } });
    const byKey = new Map(titles.map(row => [row.key, row.value]));
    const slots = visible.map(s => ({ ...s, roomTitle: byKey.get(roomTitleKey(s.sellerId)) ?? "" }));
    // 채널 스튜디오 설정을 방송실에 맞춰 둔다(화면을 열 때마다 — 빠진 것이 있어도 스스로 고쳐진다)
    void syncChannelRooms(host.hostType, host.hostId);
    return NextResponse.json({ ready: true, host, settings, slots, sellers });
  } catch (e) {
    return channelFail(e, "host GET");
  }
}

export async function PATCH(req: NextRequest) {
  try {
    const host = await requireHost(await auth());
    const body = await req.json().catch(() => ({}));
    if (body?.action === "defaults") {
      const settings = await saveHostDefaults(host.hostType, host.hostId, body, host.userId);
      return NextResponse.json({ ok: true, settings, sellers: await listHostSellers(host.hostType, host.hostId) });
    }
    if (body?.action === "seller") {
      await saveHostSeller(host.hostType, host.hostId, body);
      return NextResponse.json({ ok: true, sellers: await listHostSellers(host.hostType, host.hostId) });
    }
    if (body?.action === "products") {
      const r = await setChannelProducts(host.hostType, host.hostId, body);
      return NextResponse.json({ ok: true, ...r });
    }
    return NextResponse.json({ error: "할 일을 알 수 없어요." }, { status: 400 });
  } catch (e) {
    return channelFail(e, "host PATCH");
  }
}
