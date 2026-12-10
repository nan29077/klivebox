import { redirect } from "next/navigation";
import { auth } from "@/lib/auth";
import NetworkConsole from "@/components/account/NetworkConsole";

export const dynamic = "force-dynamic";

// 총판 관리 — 하위 소속·승인·수수료 배정·수익률별 실적 (2026-11-23)
export default async function DistributorPage() {
  const session = await auth();
  if (!session) redirect("/auth/login");
  if (session.user.role !== "NODE") redirect("/");
  return <NetworkConsole mode="upline" />;
}
