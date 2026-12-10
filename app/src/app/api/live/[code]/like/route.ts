import { NextResponse } from "next/server";
import { prisma } from "@/lib/prisma";

export const dynamic = "force-dynamic";

// 한 번에 반영하는 최대 하트 수 (연타를 모아 보내므로 넉넉히, 악용 방지용 상한)
const MAX_LIKES_PER_REQUEST = 30;

// POST: 시청 화면 하트(좋아요) 누적 (인증 불필요)
//  body: { count: number } — 화면에서 연타한 횟수를 모아 보낸다
export async function POST(
  req: Request,
  { params }: { params: Promise<{ code: string }> | { code: string } },
) {
  try {
    const { code } = await Promise.resolve(params);
    const body = await req.json().catch(() => ({}));
    const count = Math.min(MAX_LIKES_PER_REQUEST, Math.max(0, Math.floor(Number(body?.count) || 0)));
    if (count === 0) return NextResponse.json({ error: "count 가 필요합니다." }, { status: 400 });

    const live = await prisma.liveStream.findUnique({ where: { shareCode: code }, select: { id: true, status: true } });
    if (!live) return NextResponse.json({ error: "라이브를 찾을 수 없습니다." }, { status: 404 });
    if (live.status !== "LIVE") return NextResponse.json({ skipped: "not_live" });

    const updated = await prisma.liveStream.update({
      where: { id: live.id },
      data: { likeCount: { increment: count } },
      select: { likeCount: true },
    });
    return NextResponse.json({ likeCount: updated.likeCount });
  } catch (e) {
    console.error("[live/like]", e);
    return NextResponse.json({ skipped: "error" });
  }
}
