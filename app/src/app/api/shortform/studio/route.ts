// 숏폼 스튜디오 — 목록·원본·음악(GET), 새 숏폼 만들기(POST). ?scope=admin 은 몰 숏폼(최고관리자)
import { NextRequest, NextResponse } from "next/server";
import { prisma } from "@/lib/prisma";
import { createShortForm } from "@/lib/shortform/service";
import { getSellerShortformSetting, shortformDemo, shortformErrorResponse, ShortformError } from "@/lib/shortform/server";
import { activeMusic, capabilities, readOnlyGuard, studioListItem, studioOwner, studioSources } from "@/lib/shortform/studio";
import { demoShortForms } from "@/lib/shortform/demo";

export const dynamic = "force-dynamic";

export async function GET(req: NextRequest) {
  try {
    const owner = await studioOwner(req);
    if (await shortformDemo()) {
      const demo = demoShortForms();
      return NextResponse.json({
        demo: true,
        capabilities: capabilities(),
        setting: { tabEnabled: true, ytSimulcastEnabled: false },
        items: demo.map((d, i) => ({
          id: d.id, title: d.title, status: "READY", sourceType: "VOD", coverUrl: d.coverUrl, videoUrl: d.videoUrl, durationSec: d.durationSec,
          isPublished: i < 4, isPinned: i === 0, sortOrder: i, mallStatus: i < 2 ? "APPROVED" : i === 2 ? "PENDING" : "NONE", mallRejectReason: null,
          shareCode: d.shareCode, renderError: null, stats: { views: d.viewCount, completes: Math.round(d.viewCount * 0.42), watchSeconds: d.viewCount * 5, likes: d.likeCount, clicks: Math.round(d.viewCount * 0.08), orders: Math.round(d.viewCount * 0.012) },
          productCount: d.products.length, updatedAt: new Date(), createdAt: new Date(),
        })),
        sources: { vods: [{ id: "demo-vod-1", title: "토너 라이브 특가 방송 (예시)", thumbnail: "/mall/live-demo/live-1.jpg", startedAt: null, endedAt: null, durationSec: 3600, ready: true, peakViewers: 1284 }], media: [] },
        music: [],
      });
    }
    const [items, sources, music, setting] = await Promise.all([
      prisma.shortForm.findMany({
        where: { sellerId: owner.sellerId },
        orderBy: [{ isPinned: "desc" }, { sortOrder: "asc" }, { createdAt: "desc" }],
        take: 200,
        include: { _count: { select: { products: true } } },
      }),
      studioSources(owner),
      activeMusic(),
      owner.sellerId ? getSellerShortformSetting(owner.sellerId) : Promise.resolve(null),
    ]);
    return NextResponse.json({ demo: false, capabilities: capabilities(), setting, items: items.map(studioListItem), sources, music });
  } catch (e) {
    return shortformErrorResponse(e);
  }
}

export async function POST(req: NextRequest) {
  try {
    const owner = await studioOwner(req);
    readOnlyGuard(await shortformDemo());
    const b = await req.json().catch(() => ({}));
    const type = b?.source?.type;
    if (type !== "VOD" && type !== "UPLOAD") throw new ShortformError("편집할 영상을 골라 주세요.");
    const segments = Array.isArray(b?.segments) ? b.segments.slice(0, 10).map((s: any) => ({ start: Number(s?.start) || 0, end: Number(s?.end) || 0 })) : undefined;
    const sf = await createShortForm({ sellerId: owner.sellerId }, { source: { type, id: String(b.source.id ?? "") }, title: b?.title, segments });
    return NextResponse.json({ id: sf.id }, { status: 201 });
  } catch (e) {
    return shortformErrorResponse(e);
  }
}
