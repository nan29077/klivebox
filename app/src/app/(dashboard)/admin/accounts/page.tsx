import { redirect } from "next/navigation";
import { auth } from "@/lib/auth";
import NetworkConsole from "@/components/account/NetworkConsole";

export const dynamic = "force-dynamic";

// 최고관리자 — 가입 승인·소속 구조(총판·파트너·바이어·셀러·인플루언서)·수수료 (2026-11-23)
export default async function AdminAccountsPage() {
  const session = await auth();
  if (session?.user?.role !== "SUPER_ADMIN") redirect("/");
  return <NetworkConsole mode="admin" />;
}
