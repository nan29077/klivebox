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

    // 시청자 수·방송 종료가 동시에 갱신돼도 한 문장으로 진행 중인 방송에만 누적한다.
    const changed = await prisma.$executeRaw`
      UPDATE live_streams SET likeCount = likeCount + ${count}, updatedAt = NOW(3)
      WHERE shareCode = ${code} AND status = 'LIVE'`;
    const live = await prisma.liveStream.findUnique({ where: { shareCode: code }, select: { likeCount: true } });
    if (!live) return NextResponse.json({ error: "라이브를 찾을 수 없습니다." }, { status: 404 });
    if (!changed) return NextResponse.json({ skipped: "not_live" });
    return NextResponse.json({ likeCount: live.likeCount });
  } catch (e) {
    console.error("[live/like]", e);
    return NextResponse.json({ error: "좋아요를 저장하지 못했습니다." }, { status: 503 });
  }
}
