import { requireBuyerSession } from "@/lib/buyerGuard";
import NotificationInbox from "@/components/shared/NotificationInbox";

export const dynamic = "force-dynamic";

export default async function NotificationsPage() {
  await requireBuyerSession();
  return <NotificationInbox backHref="/my" />;
}
