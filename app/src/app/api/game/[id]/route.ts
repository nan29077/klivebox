import { NextResponse } from "next/server";
import { auth } from "@/lib/auth";
import { prisma } from "@/lib/prisma";
import { parseJsonArray } from "@/lib/utils";
import { usesParticipants } from "@/lib/gameTypes";
import { publicGameConfig, overlayKeyMatches } from "@/lib/gameSecrets";

export const dynamic = "force-dynamic";

/**
 * GET: 게임 상태.
 *
 * 누구나 부를 수 있지만, 내려보내는 설정(config)은 상대에 따라 다르다.
 *
 *   방송 화면(OBS 오버레이) — 주소에 담긴 열쇠(?k=)가 맞으면 전체 설정.
 *                            정답·키워드·확률을 화면에 띄워야 하기 때문이다.
 *   게임 주인(셀러)        — 대시보드에서 미리보기를 열 때. 로그인으로 확인한다.
 *   그 외 모두             — 정답을 뺀 설정만.
 *
 * 예전에는 구분 없이 config 를 통째로 내보내서, 방송을 보는 사람이면 누구나
 * 퀴즈 정답과 선착순 키워드를 미리 읽을 수 있었다. 방송은 5~30초 지연되는데
 * 이 API 는 즉시라, 선착순 게임에서는 API 를 본 쪽이 반드시 이겼다.
 */
export async function GET(req: Request, { params }: { params: Promise<{ id: string }> | { id: string } }) {
  try {
    const { id } = await Promise.resolve(params);
    const game = await prisma.game.findUnique({
      where: { id },
      select: {
        id: true,
        sellerId: true,
        type: true,
        title: true,
        items: true,
        config: true,
        status: true,
        result: true,
        overlayToken: true,
        createdAt: true,
        updatedAt: true,
      },
    });
    if (!game) return NextResponse.json({ error: "게임을 찾을 수 없습니다" }, { status: 404 });

    // ── 전체 설정을 볼 자격이 있는가 ──
    const providedKey = new URL(req.url).searchParams.get("k");
    let canSeeSecrets = overlayKeyMatches(game.overlayToken, providedKey);
    if (!canSeeSecrets) {
      // 열쇠가 없으면 게임 주인인지 확인한다 (셀러 대시보드 미리보기용).
      // 오버레이 폴링은 대부분 열쇠를 갖고 오므로 여기까지 오지 않는다.
      try {
        const session = await auth();
        if (session?.user?.id && session.user.role === "SELLER") {
          const seller = await prisma.sellerProfile.findUnique({
            where: { userId: session.user.id },
            select: { id: true },
          });
          canSeeSecrets = !!seller && seller.id === game.sellerId;
        }
      } catch {
        canSeeSecrets = false;
      }
    }

    let result: unknown = null;
    if (game.result) {
      try {
        result = JSON.parse(game.result);
      } catch {
        result = null;
      }
    }

    let config: Record<string, unknown> | null = null;
    if (game.config) {
      try {
        config = JSON.parse(game.config);
      } catch {
        config = null;
      }
    }

    // 참여형 게임: 참여자 수 + 선택지/정답 집계 실시간 산출
    let participantCount = 0;
    let voteCounts: number[] | undefined; // VOTE 선택지별 표수
    let quizCounts: number[] | undefined; // QUIZ 선택지별 응답수 (정답 비공개)
    let keywordCorrect: number | undefined; // KEYWORD 정답 입력자 수
    if (usesParticipants(game.type)) {
      const participants = await prisma.gameParticipant.findMany({
        where: { gameId: id },
        select: { entry: true },
      });
      participantCount = participants.length;
      const choices = Array.isArray(config?.choices) ? (config!.choices as unknown[]) : [];
      if (game.type === "VOTE" || game.type === "QUIZ") {
        const counts = choices.map(() => 0);
        participants.forEach((p) => {
          const idx = Number((p.entry ?? "").trim());
          if (Number.isInteger(idx) && idx >= 0 && idx < counts.length) counts[idx]++;
        });
        if (game.type === "VOTE") voteCounts = counts;
        else quizCounts = counts;
      }
      if (game.type === "KEYWORD") {
        const answer = String(config?.keyword ?? "").trim().toLowerCase();
        keywordCorrect =
          answer === ""
            ? 0
            : participants.filter((p) => (p.entry ?? "").trim().toLowerCase() === answer).length;
      }
    }

    // 공동 목표 게이지: 게임 생성 이후 셀러의 결제 완료 주문 수를 실시간 집계
    let goalCurrent: number | undefined;
    if (game.type === "GOAL_GAUGE") {
      goalCurrent = await prisma.order.count({
        where: {
          sellerId: game.sellerId,
          paymentStatus: "COMPLETED",
          createdAt: { gte: game.createdAt },
        },
      });
    }

    return NextResponse.json({
      id: game.id,
      type: game.type,
      title: game.title,
      items: parseJsonArray(game.items),
      // ★ 정답·키워드·확률은 자격이 있는 요청에만 나간다
      config: canSeeSecrets ? config : publicGameConfig(game.type, config),
      status: game.status,
      result,
      participantCount,
      voteCounts,
      quizCounts,
      keywordCorrect,
      goalCurrent,
      updatedAt: game.updatedAt.toISOString(),
    });
  } catch (error) {
    console.error("Public game state error:", error);
    return NextResponse.json({ error: "조회 실패" }, { status: 500 });
  }
}
