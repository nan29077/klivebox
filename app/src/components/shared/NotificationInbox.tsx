"use client";

import { useEffect, useState } from "react";
import Link from "next/link";
import { Bell } from "lucide-react";
import BackLink from "@/components/shared/BackLink";
import { loadNotifications, markNotificationsRead, type NotificationItem } from "@/lib/notificationClient";

export default function NotificationInbox({ backHref }: { backHref: string }) {
  const [items, setItems] = useState<NotificationItem[]>([]);
  const [cursor, setCursor] = useState<string | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState("");

  async function load(before?: string) {
    setLoading(true);
    setError("");
    try {
      const page = await loadNotifications(before);
      setItems((previous) => before ? [...previous, ...page.items] : page.items);
      setCursor(page.nextCursor);
      await markNotificationsRead(page.items);
    } catch (err) {
      setError(err instanceof Error ? err.message : "알림을 불러오지 못했어요.");
    } finally {
      setLoading(false);
    }
  }

  useEffect(() => { void load(); }, []);

  return (
    <section className="mx-auto min-h-[45vh] max-w-xl px-4 pb-8 pt-4" aria-label="받은 알림">
      <div className="mb-4 flex items-center gap-3 border-b border-gray-100 pb-3">
        <BackLink fallback={backHref} className="text-sm text-gray-500">뒤로</BackLink>
        <h1 className="text-base font-bold text-gray-900">알림</h1>
      </div>
      {error && (
        <div className="mb-3 flex items-center justify-between gap-2 text-sm text-red-600" role="alert">
          <p>{error}</p>
          <button type="button" disabled={loading} onClick={() => void load()} className="shrink-0 underline">다시 불러오기</button>
        </div>
      )}
      {!loading && !error && items.length === 0 && (
        <div className="py-12 text-center text-gray-500">
          <Bell size={32} className="mx-auto mb-3 text-gray-300" />
          <p className="text-sm">받은 알림이 없어요.</p>
        </div>
      )}
      <ul className="space-y-2">
        {items.map((item) => {
          const content = (
            <>
              <p className="text-sm font-semibold text-gray-900">{item.title}</p>
              <p className="mt-1 whitespace-pre-line text-sm text-gray-600">{item.message}</p>
              <time dateTime={item.createdAt} className="mt-2 block text-xs text-gray-500">
                {new Date(item.createdAt).toLocaleString("ko-KR", { timeZone: "Asia/Seoul" })}
              </time>
            </>
          );
          const style = `block rounded-xl border p-4 ${item.isRead ? "border-gray-100 bg-white" : "border-blue-100 bg-blue-50"}`;
          return <li key={item.id}>{item.linkUrl ? <Link href={item.linkUrl} className={style}>{content}</Link> : <div className={style}>{content}</div>}</li>;
        })}
      </ul>
      {loading && <p role="status" className="py-4 text-center text-sm text-gray-500">알림을 불러오는 중…</p>}
      {cursor && !error && (
        <button type="button" aria-label="이전 알림 더 보기" disabled={loading} onClick={() => void load(cursor)} className="mt-4 w-full rounded-lg border border-gray-200 py-2 text-sm text-gray-700">
          이전 알림 더 보기
        </button>
      )}
    </section>
  );
}
