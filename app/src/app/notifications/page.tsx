import { redirect } from "next/navigation";
import { auth } from "@/lib/auth";
import NotificationInbox from "@/components/shared/NotificationInbox";

export const dynamic = "force-dynamic";

export default async function AccountNotificationsPage() {
  const session = await auth();
  if (!session?.user?.id) redirect("/auth/login?callbackUrl=%2Fnotifications");
  return <NotificationInbox backHref="/" />;
}
