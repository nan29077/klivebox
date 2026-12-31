import { firstParams } from "@/lib/firstParams";
import { redirect } from "next/navigation";
import { auth } from "@/lib/auth";
import HostRoomWorkspace, { type RoomQuery } from "@/components/live/HostRoomWorkspace";
import AgencyApp from "@/components/agency/AgencyApp";

export const dynamic = "force-dynamic";

// 에이전시 화면 — 로그인한 에이전시 계정만(승인 대기·반려면 상태 화면)
export default async function AgencyPage({ searchParams }: { searchParams: RoomQuery }) {
  searchParams = firstParams(searchParams);
  const session = await auth();
  if (!session?.user?.id) redirect("/auth/login?callbackUrl=%2Fagency");
  return <AgencyApp user={{ name: session.user.name, email: session.user.email, avatar: session.user.image }}>
    {searchParams.tab === "live" && searchParams.room && <HostRoomWorkspace hostType="AGENCY" query={searchParams} />}
  </AgencyApp>;
}
