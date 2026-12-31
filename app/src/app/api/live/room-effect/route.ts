import { transactionWithRetry } from "@/lib/txRetry";
import { NextResponse } from "next/server";
import { roomAuth as auth } from "@/lib/live/hostRoom";
import { prisma } from "@/lib/prisma";
import { isReadonlyPreview } from "@/lib/hq/readonly";
import { influencerApiBlock } from "@/lib/influencerApiGuard";
import { durations, validEffect } from "@/lib/live/roomEffects";
import { readRoomEffect, roomChanged, roomKey } from "@/lib/live/roomEffectServer";
import { lockLiveProducts } from "@/lib/live/productLock";
import { slotOf, getHostSettings } from "@/lib/liveChannel";

export const dynamic = "force-dynamic";
const fail = (error: string, status = 400) => NextResponse.json({ error }, { status });
async function owner(liveId: string) {
  const session = await auth();
  if (!session?.user?.id) return fail("로그인이 필요해요.", 401);
  const admin = session.user.role === "SUPER_ADMIN";
  if (!admin && (session.user.role !== "SELLER" || (await influencerApiBlock(session))))
    return fail("권한이 없습니다.", 403);
  const live = await prisma.liveStream.findUnique({
    where: { id: liveId },
    select: { sellerId: true, status: true, seller: { select: { userId: true, isApproved: true } } },
  });
  if (!live || (!admin && (!live.seller.isApproved || live.seller.userId !== session.user.id)))
    return fail("본인 방송실에서만 변경할 수 있어요.", 403);
  if (!admin) {
    const slot = await slotOf(live.sellerId);
    if (slot && slot.slotNo > (await getHostSettings(slot.hostType, slot.hostId)).maxConcurrent)
      return fail("잠긴 방송실입니다.", 403);
  }
  return live;
}
export async function GET(req: Request) {
  const id = new URL(req.url).searchParams.get("liveId") || "";
  const live = await owner(id);
  if (live instanceof Response) return live;
  return NextResponse.json({ effect: await readRoomEffect(id, live.status), serverTime: Date.now() });
}
export async function POST(req: Request) {
  if (isReadonlyPreview()) return fail("미리보기에서는 효과를 송출할 수 없어요.", 403);
  const data = await req.json().catch(() => null);
  if (!data || typeof data.liveId !== "string") return fail("방송을 선택해 주세요.");
  const { liveId, id, level, seconds } = data;
  const live = await owner(liveId);
  if (live instanceof Response) return live;
  if (id !== null && (!validEffect({ id, level, until: 0 }) || !durations.includes(seconds)))
    return fail("효과와 세기, 시간을 확인해 주세요.");
  const effect = id === null ? null : { id, level, until: seconds ? Date.now() + seconds * 1000 : 0 };
  const key = roomKey(liveId),
    value = JSON.stringify(effect);
  const ok = await transactionWithRetry(prisma, async (tx) => {
    const status = await lockLiveProducts(tx, liveId, live.sellerId);
    if (status !== "SCHEDULED" && status !== "LIVE") return false;
    if (effect) await tx.setting.upsert({ where: { key }, create: { key, value }, update: { value } });
    else await tx.setting.deleteMany({ where: { key } });
    return true;
  });
  if (!ok) return fail("예정 또는 진행 중인 방송에서만 사용할 수 있어요.", 409);
  roomChanged(liveId);
  return NextResponse.json({ effect, serverTime: Date.now() });
}
