"use client";

import { Icon } from '@/components/shared/Icon';
import Link from "next/link";
import { useSession } from "next-auth/react";
import { useEffect, useState, useCallback, useRef } from "react";
import { usePathname, useRouter } from "next/navigation";
import { Radio, Package, ShieldCheck, Megaphone, Wallet, X } from "lucide-react";
import { deleteNotification, loadNotifications, markNotificationsRead, NOTIFICATIONS_CHANGED, type NotificationItem } from "@/lib/notificationClient";

const TYPE_META: Record<string, { icon: any; color: string; bg: string }> = {
  live_start: { icon: Radio, color: "text-rose-500", bg: "bg-rose-50" },
  order: { icon: Package, color: "text-blue-500", bg: "bg-blue-50" },
  channel: { icon: ShieldCheck, color: "text-emerald-500", bg: "bg-emerald-50" },
  payout_approved: { icon: Wallet, color: "text-blue-500", bg: "bg-blue-50" },
  payout_rejected: { icon: Wallet, color: "text-red-500", bg: "bg-red-50" },
  payout_paid: { icon: Wallet, color: "text-emerald-500", bg: "bg-emerald-50" },
  // 취소 요청·승인·반려 — 부분취소도 같은 색으로 묶는다
  cancel_request: { icon: Package, color: "text-orange-500", bg: "bg-orange-50" },
  partial_cancel_request: { icon: Package, color: "text-orange-500", bg: "bg-orange-50" },
  system: { icon: Megaphone, color: "text-gray-500", bg: "bg-gray-100" },
};

// 데스크톱·모바일 벨이 함께 마운트될 때 같은 계정의 요청을 공유한다.
const countRequests = new Map<string, Promise<number>>();
function fetchUnreadCount(userId: string): Promise<number> {
  const current = countRequests.get(userId);
  if (current) return current;
  const pending = fetch("/api/notifications?count=1", { cache: "no-store" })
    .then(async (response) => {
      if (!response.ok) throw new Error("미읽음 수 조회 실패");
      return Number((await response.json()).unreadCount) || 0;
    })
    .finally(() => { countRequests.delete(userId); });
  countRequests.set(userId, pending);
  return pending;
}

function timeAgo(iso: string): string {
  const diff = Date.now() - new Date(iso).getTime();
  const min = Math.floor(diff / 60000);
  if (min < 1) return "방금 전";
  if (min < 60) return `${min}분 전`;
  const hr = Math.floor(min / 60);
  if (hr < 24) return `${hr}시간 전`;
  const day = Math.floor(hr / 24);
  if (day < 7) return `${day}일 전`;
  return new Date(iso).toLocaleDateString("ko-KR");
}

// 우측 상단 알림 버튼 + 카드형 화이트 드롭다운 팝업.
export default function NotificationBell({ className = "", size = 20, buttonClassName = "", allHref = "/notifications", align = "right", inlineBadge = false }: { className?: string; size?: number; buttonClassName?: string; allHref?: string | null; align?: "left" | "right"; inlineBadge?: boolean }) {
  const { data: session } = useSession();
  const router = useRouter();
  const pathname = usePathname() ?? "";
  const [unread, setUnread] = useState(0);
  const [open, setOpen] = useState(false);
  const [items, setItems] = useState<NotificationItem[]>([]);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState("");
  const activeUser = useRef<string | null>(null);
  const wrapRef = useRef<HTMLDivElement>(null);

  // 의존성은 반드시 원시값(userId)으로 둔다. session.user 객체를 그대로 쓰면
  // 세션이 확정될 때마다 참조가 바뀌어 loadCount 가 새로 만들어지고 아래 effect 가
  // 다시 돌아 같은 요청이 한 번 더 나간다.
  const userId = (session?.user as { id?: string } | undefined)?.id ?? null;

  const loadCount = useCallback(() => {
    if (!userId || document.visibilityState !== "visible") return;
    void fetchUnreadCount(userId).then((count) => {
      if (activeUser.current === userId) setUnread(count);
    }).catch(() => {});
  }, [userId]);

  useEffect(() => {
    activeUser.current = userId;
    setUnread(0);
    setItems([]);
    setError("");
    setOpen(false);
    loadCount();
    const interval = window.setInterval(loadCount, 20_000);
    document.addEventListener("visibilitychange", loadCount);
    window.addEventListener("focus", loadCount);
    window.addEventListener(NOTIFICATIONS_CHANGED, loadCount);
    return () => {
      activeUser.current = null;
      window.clearInterval(interval);
      document.removeEventListener("visibilitychange", loadCount);
      window.removeEventListener("focus", loadCount);
      window.removeEventListener(NOTIFICATIONS_CHANGED, loadCount);
    };
  }, [loadCount, userId]);

  useEffect(() => { loadCount(); setOpen(false); }, [loadCount, pathname]);

  // 바깥 클릭 시 닫기
  useEffect(() => {
    if (!open) return;
    const onDown = (e: MouseEvent) => {
      if (wrapRef.current && !wrapRef.current.contains(e.target as Node)) setOpen(false);
    };
    document.addEventListener("mousedown", onDown);
    return () => document.removeEventListener("mousedown", onDown);
  }, [open]);

  const openPanel = useCallback(async () => {
    setOpen(true);
    setLoading(true);
    setError("");
    try {
      const data = await loadNotifications();
      if (activeUser.current !== userId) return;
      setItems(data.items);
      setUnread(data.unreadCount);
      await markNotificationsRead(data.items);
      if (activeUser.current === userId) {
        setItems((items) => items.map((item) => ({ ...item, isRead: true })));
        loadCount();
      }
    } catch (err) {
      if (activeUser.current === userId) setError(err instanceof Error ? err.message : "알림을 불러오지 못했어요.");
    } finally {
      if (activeUser.current === userId) setLoading(false);
    }
  }, [loadCount, userId]);

  const handleDelete = useCallback(async (event: React.MouseEvent, id: string) => {
    event.preventDefault();
    event.stopPropagation();
    setError("");
    try {
      await deleteNotification(id);
      if (activeUser.current !== userId) return;
      setItems((items) => items.filter((item) => item.id !== id));
      loadCount();
    } catch {
      if (activeUser.current === userId) setError("알림을 삭제하지 못했어요. 다시 시도해 주세요.");
    }
  }, [loadCount, userId]);

  const handleClick = useCallback((e: React.MouseEvent) => {
    e.preventDefault();
    if (!session?.user) {
      // 로그인 후 현재 페이지로 복귀 (셀러샵에 머무르도록)
      router.push(`/auth/login?callbackUrl=${encodeURIComponent(pathname || "/")}`);
      return;
    }
    if (open) setOpen(false);
    else openPanel();
  }, [session?.user, open, openPanel, router, pathname]);

  return (
    <div className={inlineBadge ? undefined : "relative"} ref={wrapRef}>
      <button
        type="button"
        onClick={handleClick}
        aria-label="알림"
        aria-expanded={open}
        aria-description={unread > 0 ? `읽지 않은 알림 ${unread}개` : undefined}
        data-unread={unread > 0 ? "true" : undefined}
        className={`relative hover:opacity-60 transition-opacity ${buttonClassName || "p-2"} ${className || "text-gray-900"}`}
      >
        <Icon name="Notification" size={size} strokeWidth={1.5} />
        {unread > 0 && (
          <span aria-hidden="true" className={`${inlineBadge ? "shrink-0 bg-[#a5294b] tabular-nums" : "absolute top-1 right-1 bg-rose-500"} min-w-[16px] h-4 px-1 rounded-full text-white text-[9px] font-bold flex items-center justify-center leading-none`}>
            {unread > 99 ? "99+" : unread}
          </span>
        )}
      </button>

      {open && (
        <>
          {/* 화면 어디든 클릭 시 닫히도록 (모바일 터치 대응) */}
          <div className="fixed inset-0 z-[90]" onClick={() => setOpen(false)} />
          <div className={`absolute ${align === "left" ? "left-0" : "right-0"} top-[calc(100%+8px)] z-[100] w-[300px] max-w-[88vw] rounded-2xl bg-white shadow-[0_8px_40px_rgba(0,0,0,0.14)] border border-gray-100 overflow-hidden`}>
            {/* 헤더 */}
            <div className="flex items-center justify-between px-4 py-3 border-b border-gray-50">
              <p className="text-[14px] font-extrabold text-gray-900">알림</p>
              {allHref && (
                <Link
                  href={allHref}
                  onClick={() => setOpen(false)}
                  className="text-[11px] text-gray-400 hover:text-gray-600"
                >
                  전체 보기
                </Link>
              )}
            </div>

            {error && <p role="alert" className="px-4 py-2 text-xs text-red-600">{error}</p>}
            {/* 목록 */}
            <div className="max-h-[60vh] overflow-y-auto">
              {loading ? (
                <div className="py-10 text-center text-[12px] text-gray-400">불러오는 중…</div>
              ) : items.length === 0 ? (
                <div className="py-12 text-center text-gray-400">
                  <Icon name="Notification" size={30} strokeWidth={1.5} className="mx-auto mb-2 opacity-30" />
                  <p className="text-[12px]">받은 알림이 없어요</p>
                </div>
              ) : (
                <ul className="p-2 space-y-1.5">
                  {items.map((n) => {
                    const meta = TYPE_META[n.type] || TYPE_META.system;
                    const Icon = meta.icon;
                    const inner = (
                      <div className={`flex items-start gap-2.5 rounded-xl p-2.5 pr-8 transition-colors ${n.isRead ? "bg-white hover:bg-gray-50" : "bg-brand-50/50 hover:bg-brand-50"}`}>
                        <div className={`w-8 h-8 rounded-lg ${meta.bg} flex items-center justify-center flex-shrink-0`}>
                          <Icon size={15} strokeWidth={1.8} className={meta.color} />
                        </div>
                        <div className="flex-1 min-w-0">
                          <p className="text-[12px] font-bold text-gray-900 truncate">{n.title}</p>
                          <p className="text-[11px] text-gray-500 leading-snug line-clamp-2 mt-0.5">{n.message}</p>
                          <p className="text-[10px] text-gray-300 mt-1">{timeAgo(n.createdAt)}</p>
                        </div>
                      </div>
                    );
                    return (
                      <li key={n.id} className="relative">
                        {n.linkUrl ? (
                          <Link href={n.linkUrl} onClick={() => setOpen(false)} className="block">
                            {inner}
                          </Link>
                        ) : inner}
                        <button
                          type="button"
                          onClick={(e) => void handleDelete(e, n.id)}
                          aria-label="알림 삭제"
                          className="absolute top-1 right-1 p-1 rounded-md text-gray-300 hover:text-gray-500 hover:bg-gray-100 transition-colors"
                        >
                          <X size={14} strokeWidth={1.8} />
                        </button>
                      </li>
                    );
                  })}
                </ul>
              )}
            </div>
          </div>
        </>
      )}
    </div>
  );
}
