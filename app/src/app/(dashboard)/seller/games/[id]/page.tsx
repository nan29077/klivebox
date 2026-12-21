import { channelMemberIds } from "@/lib/liveChannel";
import { runKey } from "@/lib/gameControl";
import { redirect, notFound } from "next/navigation";
import { hostRoomSession } from "@/lib/live/hostRoom";
import { prisma } from "@/lib/prisma";
import { parseJsonArray } from "@/lib/utils";
import SellerGameDetailClient from "@/components/shared/SellerGameDetailClient";

export const dynamic = "force-dynamic";

export default async function SellerGameDetailPage({
  params,
  searchParams,
}: {
  searchParams?: { room?: string };
  params: Promise<{ id: string }> | { id: string };
}) {
  const session = await hostRoomSession(typeof searchParams?.room === "string" ? searchParams.room : "");
  if (session?.user?.role !== "SELLER") redirect("/");

  const seller = await prisma.sellerProfile.findUnique({
    where: { userId: session!.user!.id },
  });
  if (!seller) redirect("/");

  const { id } = await Promise.resolve(params);
  const game = await prisma.game.findUnique({ where: { id } });
  if (!game || game.archivedAt || !(await channelMemberIds(seller.id)).includes(game.sellerId)) notFound();

  const run = await prisma.gameRun.findUnique({ where: runKey(seller.id, id) });
  const participantCount = run ? await prisma.gameEntry.count({ where: { roundId: run.roundId } }) : 0;

  let config: Record<string, unknown> | null = null;
  if (game.config) {
    try {
      const v = JSON.parse(game.config);
      config = v && typeof v === "object" ? v : null;
    } catch {
      config = null;
    }
  }

  let result: Record<string, unknown> | null = null;
  if (run?.result) {
    try {
      const v = JSON.parse(run.result);
      result = v && typeof v === "object" ? v : null;
    } catch {
      result = null;
    }
  }

  const serialized = {
    id: game.id,
    type: game.type,
    title: game.title,
    items: parseJsonArray(game.items),
    config,
    result,
    status: run?.status ?? "IDLE",
    owned: game.sellerId === seller.id,
    participantCount,
    createdAt: game.createdAt.toISOString(),
    // 방송 화면 주소에 붙일 열쇠 — 게임 주인에게만 내려간다
    overlayToken: seller.id === game.sellerId ? game.overlayToken : null,
  };

  return (
    <div className="animate-fade-in">
      <SellerGameDetailClient game={serialized} />
    </div>
  );
}
