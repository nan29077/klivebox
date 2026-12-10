// AI 하이라이트 추천 — 방송 중 주문·채팅이 몰린 구간 + 음성 분석
import { NextRequest, NextResponse } from "next/server";
import { prisma } from "@/lib/prisma";
import { findHighlights } from "@/lib/shortform/highlights";
import { resolveSource } from "@/lib/shortform/service";
import { shortformDemo, shortformErrorResponse, ShortformError } from "@/lib/shortform/server";
import { readOnlyGuard, studioOwner } from "@/lib/shortform/studio";
import { getTranscript } from "@/lib/shortform/transcript";

export const dynamic = "force-dynamic";

export async function GET(req: NextRequest) {
  try {
    const owner = await studioOwner(req);
    readOnlyGuard(await shortformDemo());
    const sp = new URL(req.url).searchParams;
    const type = sp.get("sourceType") === "UPLOAD" ? "UPLOAD" : "VOD";
    const id = String(sp.get("sourceId") ?? "");
    if (!id) throw new ShortformError("영상을 골라 주세요.");
    const clipSec = Math.max(10, Math.min(90, Number(sp.get("clip")) || 30));
    const src = await resolveSource(owner, { type, id });
    const transcript = await getTranscript(type, id).catch(() => null);
    let orders: number[] = [],
      chats: number[] = [],
      productNames: string[] = [];
    if (type === "VOD" && owner.sellerId) {
      const live = await prisma.liveStream.findUnique({
        where: { id },
        select: { sellerId: true, startedAt: true, endedAt: true, products: { select: { product: { select: { name: true } } } } },
      });
      if (live?.startedAt) {
        const start = live.startedAt.getTime();
        const end = (live.endedAt ?? new Date()).getTime() + 5 * 60_000;
        const [os, cs] = await Promise.all([
          prisma.order.findMany({ where: { sellerId: live.sellerId, createdAt: { gte: live.startedAt, lte: new Date(end) } }, select: { createdAt: true }, take: 5000 }),
          prisma.liveChatMessage.findMany({
            where: { liveStreamId: id, isManager: false, isSystem: false, isBot: false, isHidden: false },
            select: { createdAt: true },
            take: 20000,
          }),
        ]);
        orders = os.map((o) => (o.createdAt.getTime() - start) / 1000);
        chats = cs.map((c) => (c.createdAt.getTime() - start) / 1000);
        productNames = live.products.map((p) => p.product.name);
      }
    }
    const candidates = findHighlights(
      { durationSec: src.duration ?? 0, orders, chats, transcript: transcript?.status === "READY" ? transcript.segments : [], productNames },
      { count: 5, clipSec },
    );
    return NextResponse.json({
      candidates,
      signals: { orders: orders.length, chats: chats.length, transcript: transcript?.status ?? "NONE" },
    });
  } catch (e) {
    return shortformErrorResponse(e);
  }
}
