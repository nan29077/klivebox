import { NextRequest, NextResponse } from "next/server";
import { gameSeller } from "@/lib/gameSeller";
import { runKey } from "@/lib/gameControl";
import { auth } from "@/lib/auth";
import { prisma } from "@/lib/prisma";

export const dynamic = "force-dynamic";

import { participate, mine } from "@/lib/gameEntry";
import { readObj, modeOf } from "@/lib/gameStudio";
import { gameError } from "@/lib/gameControl";
export async function POST(req: Request, { params }: { params: Promise<{ id: string }> }) {
  const session = await auth();
  if (!session?.user?.id)
    return NextResponse.json({ error: "로그인이 필요해요.", needLogin: true }, { status: 401 });
  try {
    return NextResponse.json(
      await participate((await params).id, session.user.id, "참여자", await req.json()),
    );
  } catch (e) {
    return gameError(e);
  }
}
// GET: 참여자 목록 (게임 오너 셀러만)
export async function GET(_req: NextRequest, { params }: { params: Promise<{ id: string }> }) {
  try {
    const { id } = await Promise.resolve(params);
    const session = await auth();
    if (_req.nextUrl.searchParams.has("mine")) {
      if (!session?.user?.id) return NextResponse.json({ login: true });
      const uid = session.user.id;
      const roundId = _req.nextUrl.searchParams.get("round") || "";
      const [g, r, p, award] = await Promise.all([
        prisma.game.findUnique({ where: { id, archivedAt: null }, select: { type: true, config: true } }),
        prisma.gameRun.findUnique({ where: { roundId } }),
        prisma.gameEntry.findUnique({ where: { roundId_userId: { roundId, userId: uid } } }),
        prisma.gameWinner.findFirst({
          where: { roundId, userId: uid, publicAt: { lte: new Date() } },
          select: { prize: true, coupons: true },
        }),
      ]);
      if (!g || !r || r.gameId !== id)
        return NextResponse.json({ error: "회차를 확인해주세요." }, { status: 404 });
      const cfg = readObj(g.config);
      const keyword =
        g.type === "KEYWORD" && r.status === "RUNNING" && !r.closedAt && modeOf(g.type, cfg) !== "qr"
          ? cfg.keyword
          : undefined;
      return NextResponse.json(
        { keyword, mine: mine(g.type, p?.entry ?? null, readObj(r.progress), uid), award, roundId },
        { headers: { "Cache-Control": "private, no-store" } },
      );
    }
    const seller = await gameSeller();
    if (!seller) return NextResponse.json({ error: "판매자 전용" }, { status: 403 });
    const run = await prisma.gameRun.findUnique({ where: runKey(seller.id, id) });
    const game = await prisma.game.findUnique({ where: { id }, select: { type: true, config: true } });
    const rows = run
      ? await prisma.gameEntry.findMany({
          where: { roundId: run.roundId },
          orderBy: { createdAt: "asc" },
          select: { id: true, name: true, entry: true, createdAt: true },
        })
      : [];
    // 투표는 개별 응답이나 참여 시각을 판매자에게도 보내지 않는다.
    if (game?.type === "VOTE") {
      const counts = (readObj(game.config).choices ?? []).map(
        (_: unknown, i: number) => rows.filter((r) => Number(r.entry) === i).length,
      );
      return NextResponse.json(
        { count: rows.length, counts, participants: [] },
        { headers: { "Cache-Control": "private, no-store" } },
      );
    }
    return NextResponse.json(
      {
        count: rows.length,
        participants: rows.map((p) => ({
          ...p,
          isMember: true,
          entry: ["RPS", "BINGO", "PAIRS"].includes(game?.type || "") ? "참여" : p.entry,
        })),
      },
      { headers: { "Cache-Control": "private, no-store" } },
    );
  } catch (e) {
    return gameError(e);
  }
}
