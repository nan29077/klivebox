// 원본 영상 올리기 완료 — 길이를 저장하고 편집할 수 있는 상태로 바꾼다
import { NextRequest, NextResponse } from "next/server";
import { prisma } from "@/lib/prisma";
import { shortformDemo, shortformErrorResponse, ShortformError } from "@/lib/shortform/server";
import { readOnlyGuard, studioOwner } from "@/lib/shortform/studio";

export const dynamic = "force-dynamic";

export async function POST(req: NextRequest) {
  try {
    const owner = await studioOwner(req);
    readOnlyGuard(await shortformDemo());
    const b = await req.json().catch(() => ({}));
    const media = await prisma.shortFormMedia.findFirst({ where: { id: String(b?.mediaId ?? ""), sellerId: owner.sellerId } });
    if (!media) throw new ShortformError("올린 영상을 찾을 수 없어요.", 404);
    if (b?.failed) {
      await prisma.shortFormMedia.update({ where: { id: media.id }, data: { status: "FAILED" } });
      return NextResponse.json({ ok: true });
    }
    const dur = Number(b?.durationSec);
    const m = await prisma.shortFormMedia.update({
      where: { id: media.id },
      data: { status: "READY", durationSec: Number.isFinite(dur) && dur > 0 ? Math.min(dur, 6 * 3600) : null },
    });
    return NextResponse.json({ ok: true, media: { id: m.id, title: m.title, url: m.url, status: m.status, durationSec: m.durationSec } });
  } catch (e) {
    return shortformErrorResponse(e);
  }
}
