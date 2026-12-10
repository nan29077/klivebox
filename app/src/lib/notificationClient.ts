export type NotificationItem = {
  id: string;
  title: string;
  message: string;
  type: string;
  isRead: boolean;
  linkUrl: string | null;
  createdAt: string;
};

export type NotificationPage = {
  items: NotificationItem[];
  unreadCount: number;
  nextCursor: string | null;
};

export const NOTIFICATIONS_CHANGED = "klivebox:notifications-changed";

export async function loadNotifications(cursor?: string | null): Promise<NotificationPage> {
  const response = await fetch(`/api/notifications${cursor ? `?before=${encodeURIComponent(cursor)}` : ""}`, { cache: "no-store" });
  if (!response.ok) throw new Error("알림을 불러오지 못했어요.");
  return response.json();
}

export async function markNotificationsRead(items: NotificationItem[]) {
  const ids = items.filter((item) => !item.isRead).map((item) => item.id);
  if (!ids.length) return;
  const response = await fetch("/api/notifications/read", {
    method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ ids }),
  });
  if (!response.ok) throw new Error("알림을 읽음 처리하지 못했어요.");
  window.dispatchEvent(new Event(NOTIFICATIONS_CHANGED));
}

export async function deleteNotification(id: string) {
  const response = await fetch(`/api/notifications/${encodeURIComponent(id)}`, { method: "DELETE" });
  if (!response.ok) throw new Error("알림을 삭제하지 못했어요.");
  window.dispatchEvent(new Event(NOTIFICATIONS_CHANGED));
}
