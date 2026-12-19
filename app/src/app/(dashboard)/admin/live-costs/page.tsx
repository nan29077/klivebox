import { redirect } from "next/navigation";
import { auth } from "@/lib/auth";
import { prisma } from "@/lib/prisma";
import AdminLiveCostsClient from "@/components/admin/AdminLiveCostsClient";
import LivePointChargeHistory from "@/components/admin/LivePointChargeHistory";
import { Tabs } from "@/components/ui/Tabs";

export const dynamic = "force-dynamic";

// 자체 송출(IVS) 셀러별 비용 — 최고관리자 전용
// 2026-12-20: '충전 요청·결제 내역' 탭(모든 셀러의 충전 요청·카드 결제·본사 지급)
export default async function AdminLiveCostsPage({ searchParams }: { searchParams?: { tab?: string } }) {
  const session = await auth();
  if (session?.user?.role !== "SUPER_ADMIN") redirect("/");
  const tab = searchParams?.tab === "charges" ? "charges" : "costs";
  const openRequests = await prisma.livePointCharge.count({ where: { kind: "REQUEST", status: "REQUESTED" } }).catch(() => 0);
  return (
    <div className="animate-fade-in">
      <Tabs
        items={[{ key: "costs", label: "포인트·비용" }, { key: "charges", label: "충전 요청·결제 내역", alert: openRequests || undefined }]}
        value={tab}
        hrefs={{ costs: "/admin/live-costs", charges: "/admin/live-costs?tab=charges" }}
        ariaLabel="자체 송출 포인트"
        className="mb-5"
      />
      {tab === "charges" ? <LivePointChargeHistory /> : <AdminLiveCostsClient />}
    </div>
  );
}
