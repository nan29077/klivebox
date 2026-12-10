import { redirect } from "next/navigation";
import { auth } from "@/lib/auth";
import AdminStatsClient from "./AdminStatsClient";

export const dynamic = "force-dynamic";

// 최고관리자 > 방문 통계
export default async function AdminStatsPage() {
  const session = await auth();
  if (session?.user?.role !== "SUPER_ADMIN") redirect("/");
  return <AdminStatsClient />;
}
