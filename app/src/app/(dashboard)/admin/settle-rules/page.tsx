import { notFound, redirect } from "next/navigation";
import { auth } from "@/lib/auth";
import AdminSettleRulesClient from "@/components/admin/AdminSettleRulesClient";
import { PARTNER_SPLIT_ENABLED } from "@/lib/partnerSplit";

export const dynamic = "force-dynamic";

export default async function AdminSettleRulesPage() {
  if (!PARTNER_SPLIT_ENABLED) notFound();
  const session = await auth();
  if (!session?.user || session.user.role !== "SUPER_ADMIN") redirect("/");
  return <AdminSettleRulesClient />;
}
