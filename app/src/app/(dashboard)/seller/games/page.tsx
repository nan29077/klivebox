import { redirect } from "next/navigation";
import { hostRoomSession } from "@/lib/live/hostRoom";
import { prisma } from "@/lib/prisma";
import { parseJsonArray } from "@/lib/utils";
import { getSellerVisibleTypes } from "@/lib/gameSettings";
import SellerGamesClient from "@/components/shared/SellerGamesClient";

export const dynamic = "force-dynamic";

function safeParse(raw: string): Record<string, unknown> | null {
  try {
    const v = JSON.parse(raw);
    return v && typeof v === "object" ? v : null;
  } catch {
    return null;
  }
}

export default async function SellerGamesPage({ searchParams }: { searchParams?: { room?: string } }) {
  const session = await hostRoomSession(typeof searchParams?.room === "string" ? searchParams.room : "");
  if (session?.user?.role !== "SELLER") redirect("/");

  const seller = await prisma.sellerProfile.findUnique({
    where: { userId: session!.user!.id },
  });
  if (!seller) redirect("/");

  const games = await prisma.game.findMany({
    where: { sellerId: seller.id },
    orderBy: { createdAt: "desc" },
  });

  // 최고관리자가 "셀러 노출"을 켠 게임 타입만 생성 가능
  const visibleTypes = await getSellerVisibleTypes();

  const serialized = games.map((g) => ({
    id: g.id,
    type: g.type,
    title: g.title,
    items: parseJsonArray(g.items),
    config: g.config ? safeParse(g.config) : null,
    status: g.status,
    createdAt: g.createdAt.toISOString(),
    // 방송 화면 주소에 붙일 열쇠 — 게임 주인에게만 내려간다 (상세 페이지와 동일)
    overlayToken: g.overlayToken ?? null,
  }));

  return (
    <div className="animate-fade-in">
      <SellerGamesClient games={serialized} visibleTypes={visibleTypes} />
    </div>
  );
}
