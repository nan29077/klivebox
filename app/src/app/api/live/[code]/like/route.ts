import { NextResponse } from "next/server";
import { auth } from "@/lib/auth";
import { prisma } from "@/lib/prisma";
import { transactionWithRetry } from "@/lib/txRetry";

export const dynamic = "force-dynamic";

type Params = { params: Promise<{ code: string }> | { code: string } };

// GET: 이 계정이 이 방송에 좋아요를 눌렀는지 (새로고침·다른 기기에서도 하트를 채워 보여 준다)
export async function GET(_req: Request, { params }: Params) {
  const { code } = await Promise.resolve(params);
  const userId = (await auth())?.user?.id;
  if (!userId) return NextResponse.json({ liked: false });
  const row = await prisma.liveLike
    .findFirst({ where: { userId, liveStream: { shareCode: code } }, select: { userId: true } })
    .catch(() => null);
  return NextResponse.json({ liked: !!row }, { headers: { "Cache-Control": "no-store" } });
}

// POST: 좋아요 — 계정마다 방송당 한 번(2026-12-26). 여러 번 눌러도, 여러 기기에서 동시에 눌러도 1만 더한다.
export async function POST(_req: Request, { params }: Params) {
  const { code } = await Promise.resolve(params);
  const userId = (await auth())?.user?.id;
  if (!userId) return NextResponse.json({ error: "로그인한 뒤 누를 수 있어요." }, { status: 401 });
  try {
    const result = await transactionWithRetry(prisma, async (tx) => {
      // 방송 행을 먼저 잠가 같은 방송의 좋아요를 한 줄로 세운다.
      const [live] = await tx.$queryRaw<{ id: string; status: string; likeCount: number }[]>`
        SELECT id, status, likeCount FROM live_streams WHERE shareCode = ${code} FOR UPDATE`;
      if (!live) return null;
      const likeCount = Number(live.likeCount);
      if (live.status !== "LIVE") return { live: false, added: false, likeCount };
      const added = await tx.liveLike.createMany({ data: [{ liveStreamId: live.id, userId }], skipDuplicates: true });
      if (!added.count) return { live: true, added: false, likeCount };
      await tx.$executeRaw`UPDATE live_streams SET likeCount = likeCount + 1, updatedAt = NOW(3) WHERE id = ${live.id}`;
      return { live: true, added: true, likeCount: likeCount + 1 };
    });
    if (!result) return NextResponse.json({ error: "라이브를 찾을 수 없습니다." }, { status: 404 });
    if (!result.live) return NextResponse.json({ skipped: "not_live" });
    return NextResponse.json({ liked: true, added: result.added, likeCount: result.likeCount });
  } catch (e) {
    console.error("[live/like]", e);
    return NextResponse.json({ error: "좋아요를 저장하지 못했습니다." }, { status: 503 });
  }
}
