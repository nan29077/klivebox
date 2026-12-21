import { notFound } from "next/navigation";
import { prisma } from "@/lib/prisma";
import { auth } from "@/lib/auth";
import GameJoinClient from "@/components/shared/GameJoinClient";

export const dynamic = "force-dynamic";

// QR/모바일 참여 페이지 — 시청자가 게임에 참여
export default async function GameJoinPage({
  params,
  searchParams,
}: {
  searchParams?: { round?: string };
  params: Promise<{ id: string }>;
}) {
  const { id } = await Promise.resolve(params);
  const game = await prisma.game.findUnique({
    where: { id, archivedAt: null },
    select: { id: true },
  });
  if (!game) notFound();
  const session = await auth().catch(() => null);

  return (
    <GameJoinClient
      game={{ id: game.id }}
      defaultName=""
      roundId={typeof searchParams?.round === "string" ? searchParams.round : ""}
      isMember={!!session?.user?.id}
    />
  );
}
