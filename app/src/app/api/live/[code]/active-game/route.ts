import { NextResponse } from "next/server";
import { prisma } from "@/lib/prisma";
import { usesParticipants } from "@/lib/gameTypes";
import { hotCached } from "@/lib/hotCache";

export const dynamic = "force-dynamic";

// GET: 해당 라이브 셀러의 현재 RUNNING 참여형 게임 1개 반환 (시청자 참여 버튼용, 인증 불필요)
export async function GET(
  _req: Request,
  { params }: { params: Promise<{ code: string }> | { code: string } },
) {
  try {
    const { code } = await Promise.resolve(params);

    // 시청자 전원이 5초마다 부르므로 같은 라이브는 3초 동안 한 번만 DB 에서 읽는다(사용자별 데이터 없음).
    // 게임 시작·종료가 시청자 화면에 보이기까지 최대 몇 초 더 늦어질 수 있다.
    const activeGame = await hotCached(`active-game:${code}`, 3000, async () => {
      const live = await prisma.liveStream.findUnique({
        where: { shareCode: code },
        select: { sellerId: true },
      });
      if (!live) return null;
      const games = await prisma.game.findMany({
        where: { sellerId: live.sellerId, status: "RUNNING" },
        select: { id: true, type: true, title: true },
      });
      return games.find((g) => usesParticipants(g.type)) ?? null;
    });
    return NextResponse.json({ game: activeGame });
  } catch {
    return NextResponse.json({ game: null });
  }
}
