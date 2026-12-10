import { redirect } from "next/navigation";
import { auth } from "@/lib/auth";
import NotificationInbox from "@/components/shared/NotificationInbox";

export const dynamic = "force-dynamic";

export default async function MallNotificationsPage() {
  const session = await auth();
  if (!session?.user?.id) redirect("/mall/login?callbackUrl=%2Fmall%2Fnotifications");
  return <NotificationInbox backHref="/mall/my" />;
}
