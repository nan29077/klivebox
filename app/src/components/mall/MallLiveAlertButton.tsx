"use client";
// 폐쇄몰 '방송 알림 받기' 버튼 (2026-11-23)
// - 누르면 그 셀러를 구독(팔로우·PICK)하고, 셀러가 방송을 시작하면 카카오 알림톡·앱 알림을 받는다.
// - 구독은 폐쇄몰 소속(캡틴)과 별개 — 여러 셀러를 구독해도 소속·할인·적립은 바뀌지 않는다.
// - 비로그인이면 몰 로그인으로 보낸다. 카드 링크 안에서 눌려도 카드로 이동하지 않게 막는다.
import { useState } from "react";
import { useRouter } from "next/navigation";
import { Bell, BellRing } from "lucide-react";

type Props = {
  sellerId: string;
  sellerName: string;
  on: boolean;
  loggedIn: boolean;
  optIn: boolean;
  onChange: (sellerId: string, on: boolean) => void;
  onOptIn: () => void;
};

export default function MallLiveAlertButton({ sellerId, sellerName, on, loggedIn, optIn, onChange, onOptIn }: Props) {
  const router = useRouter();
  const [busy, setBusy] = useState(false);
  const [toast, setToast] = useState<string | null>(null);
  const show = (m: string) => {
    setToast(m);
    window.setTimeout(() => setToast(null), 2600);
  };

  const toggle = async (e: React.MouseEvent) => {
    e.preventDefault();
    e.stopPropagation();
    if (busy) return;
    if (!loggedIn) {
      router.push(`/mall/login?callbackUrl=${encodeURIComponent(window.location.pathname + window.location.search)}`);
      return;
    }
    setBusy(true);
    try {
      const res = await fetch("/api/sellers/pick", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ sellerId }),
      });
      const data = await res.json().catch(() => ({}));
      if (!res.ok) {
        show(data?.error || "잠시 후 다시 시도해 주세요.");
        return;
      }
      if (data.needVerification) {
        show(data.message || "채널 구독 인증이 필요해요.");
        onChange(sellerId, false);
        return;
      }
      const next = !!data.picked;
      onChange(sellerId, next);
      if (next && !optIn) {
        // 방송 알림을 켠 것은 알림 수신 의사 표시 — 꺼져 있던 알림톡 수신 동의를 켠다
        const r = await fetch("/api/buyer/notification-settings", {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({ liveAlimtalkOptIn: true }),
        }).catch(() => null);
        if (r?.ok) onOptIn();
        show(r?.ok ? "방송 알림을 켰어요 · 카카오 알림톡 수신도 켰어요" : "방송 알림을 켰어요 · 알림톡 수신은 마이페이지에서 켜 주세요");
      } else {
        show(next ? `${sellerName} 방송이 시작되면 알려 드릴게요` : "방송 알림을 껐어요");
      }
    } catch {
      show("잠시 후 다시 시도해 주세요.");
    } finally {
      setBusy(false);
    }
  };

  return (
    <>
      <button
        type="button"
        className="mall-live-alert"
        data-on={on}
        aria-pressed={on}
        aria-label={on ? `${sellerName} 방송 알림 끄기` : `${sellerName} 방송 알림 받기`}
        title={on ? "방송 알림 받는 중 · 누르면 꺼요" : "방송 알림 받기"}
        disabled={busy}
        onClick={toggle}
        data-testid="mall-live-alert"
      >
        {on ? <BellRing size={14} /> : <Bell size={14} />}
        <span>{on ? "알림 받는 중" : "방송 알림"}</span>
      </button>
      {toast && (
        <span className="mall-live-alert-toast" role="status">
          {toast}
        </span>
      )}
    </>
  );
}
