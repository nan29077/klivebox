import { redirect } from "next/navigation";
import { auth } from "@/lib/auth";
import AdminLiveCostsClient from "@/components/admin/AdminLiveCostsClient";

export const dynamic = "force-dynamic";

// 자체 송출(IVS) 셀러별 비용 — 최고관리자 전용
export default async function AdminLiveCostsPage() {
  const session = await auth();
  if (session?.user?.role !== "SUPER_ADMIN") redirect("/");
  return (
    <div className="animate-fade-in">
      <AdminLiveCostsClient />
    </div>
  );
}
