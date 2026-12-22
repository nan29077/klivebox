import { prisma } from "@/lib/prisma";
import { hotCached } from "@/lib/hotCache";
import { revealDelay } from "@/lib/gameStudio";
import { roomView } from "@/lib/gameScene";
export const dynamic = "force-dynamic";
export async function GET(req: Request, { params }: { params: Promise<{ code: string }> }) {
  const { code } = await params;
  const game = await hotCached("active-game:" + code, 850, async () => {
    const live = await prisma.liveStream.findUnique({
      where: { shareCode: code },
      select: { id: true, sellerId: true, status: true, isPaused: true, platform: true },
    });
    if (!live || live.status !== "LIVE" || live.isPaused) return null;
    const g = await roomView(live.sellerId);
    if (!g || g.status === "IDLE" || !g.roundId) return null;
    const run = await prisma.gameRun.findUnique({ where: { roundId: g.roundId }, select: { liveId: true } });
    if (!run || run.liveId !== live.id) return null;
    const revealed = Date.now() >= (g.result?.revealedAt ?? 0) + revealDelay(g.type, g.result);
    const open = g.mode && g.mode !== "qr" && g.status === "RUNNING" && !g.closed;
    const summary =
      live.platform === "IVS" && g.status === "FINISHED" && revealed
        ? g.result?.winnerLabel || (g.layout.names ? g.result?.winners?.slice(0, 3).join(" · ") : "발표 완료")
        : null;
    return {
      summary,
      id: g.id,
      title: g.title,
      roundId: g.roundId,
      type: g.type,
      open: !!open,
      // 룰렛처럼 시작과 함께 결과가 정해진 게임은 발표 뒤에도 진행 상태로 남는다
      running: g.status === "RUNNING" && !(g.result?.revealedAt && revealed),
      event: live.platform === "IVS" && revealed ? g.event : null,
    };
  });
  return Response.json({ game, serverTime: Date.now() }, { headers: { "Cache-Control": "no-store" } });
}
