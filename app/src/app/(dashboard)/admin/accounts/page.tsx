import { redirect } from "next/navigation";
import { auth } from "@/lib/auth";
import NetworkConsole from "@/components/account/NetworkConsole";

export const dynamic = "force-dynamic";

export default async function AdminAccountsPage({ searchParams }: { searchParams: { tab?: string } }) {
  const session = await auth();
  if (session?.user?.role !== "SUPER_ADMIN") redirect("/");
  if (searchParams.tab === "pending") redirect("/admin/seller-approvals");
  return <NetworkConsole mode="admin" />;
}
