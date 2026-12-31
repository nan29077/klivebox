import { firstParams } from "@/lib/firstParams";
import { notFound, redirect } from "next/navigation";
import { auth } from "@/lib/auth";
import HostRoomWorkspace, { type RoomQuery } from "@/components/live/HostRoomWorkspace";
import HostLiveChannel from "@/components/live/HostLiveChannel";
import { PARTNER_SPLIT_ENABLED } from "@/lib/partnerSplit";

export const dynamic = "force-dynamic";

// 파트너 — 라이브 커머스(파트너 채널 방송실) (K 라이브 박스 2026-12-08)
export default async function MiddleLivePage({ searchParams }: { searchParams: RoomQuery }) {
  searchParams = firstParams(searchParams);
  if (!PARTNER_SPLIT_ENABLED) notFound();
  const session = await auth();
  if (!session?.user || session.user.role !== "MIDDLE_ADMIN") redirect("/");
  if (searchParams.room) return <HostRoomWorkspace hostType="PARTNER" query={searchParams} />;
  return <HostLiveChannel hostType="PARTNER" />;
}
