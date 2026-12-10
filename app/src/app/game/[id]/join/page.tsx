import { notFound } from "next/navigation";
import { prisma } from "@/lib/prisma";
import { auth } from "@/lib/auth";
import GameJoinClient from "@/components/shared/GameJoinClient";
import { publicGameConfig } from "@/lib/gameSecrets";

export const dynamic = "force-dynamic";

// QR/모바일 참여 페이지 — 시청자가 게임에 참여
export default async function GameJoinPage({
  params,
}: {
  params: Promise<{ id: string }> | { id: string };
}) {
  const { id } = await Promise.resolve(params);
  const game = await prisma.game.findUnique({
    where: { id },
    select: { id: true, type: true, title: true, status: true, config: true, updatedAt: true },
  });
  if (!game) notFound();

  let config: Record<string, unknown> | null = null;
  if (game.config) {
    try {
      const v = JSON.parse(game.config);
      config = v && typeof v === "object" ? v : null;
    } catch {
      config = null;
    }
  }

  const session = await auth().catch(() => null);

  // ★ 참여 화면에는 정답을 절대 내려보내지 않는다.
  //   예전에는 config 를 통째로 넘겨서, 시청자가 페이지 소스만 열어도
  //   퀴즈 정답·선착순 키워드·박스 확률이 그대로 보였다.
  //   참여 폼이 실제로 쓰는 값은 문제·선택지·입력범위·박스이름뿐이다.
  const safeConfig = publicGameConfig(game.type, config);

  return (
    <GameJoinClient
      game={{ id: game.id, type: game.type, title: game.title, status: game.status, updatedAt: game.updatedAt.toISOString(), config: safeConfig }}
      defaultName={session?.user?.name ?? ""}
      isMember={!!session?.user?.id}
    />
  );
}
