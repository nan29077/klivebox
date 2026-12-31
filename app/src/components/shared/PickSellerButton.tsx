"use client";

// 셀러 [구독] · [알림] 버튼 (2026-11-23 — PICK 폐지, 구독·알림으로 개편)
// - 구독: 회원 1명당 셀러 1명. 구독한 셀러가 폐쇄몰 캡틴(구매 적립)이 된다. 해지는 없고 다른 셀러로 '변경'만(30일에 1번, 다음 주문부터).
// - 알림: 라이브 알림. 여러 셀러를 동시에 켤 수 있다(seller_followers).
// 예전 이름(PickSellerButton)과 props 를 그대로 두어 쓰는 곳은 바꾸지 않아도 된다.
import { useCallback, useEffect, useState } from "react";
import { Bell, BellRing, Check, UserPlus } from "lucide-react";
import { useSession } from "next-auth/react";
import { usePathname, useRouter } from "next/navigation";
import { useAppDialog } from "@/components/shared/AppDialog";
import { MALL_NAME } from "@/lib/accountLabels";

interface PickSellerButtonProps {
  sellerId: string;
  sellerName: string;
  /** 예전 PICK 팝업용(채널 인증 안내) — 2026-11-23 채널 인증 폐지로 쓰지 않는다 */
  sellerChannels?: Record<string, string | null | undefined>;
  /** subscribe-chip: 구독 버튼만 작게(라이브 대문·시청 화면 머리줄) */
  variant?: "default" | "icon" | "large" | "subscribe-chip";
  className?: string;
}

type State = {
  loggedIn: boolean;
  canSubscribe?: boolean;
  subscribed: boolean;
  alert: boolean;
  mySeller?: { id: string; shopName: string } | null;
  canChangeAt?: string | null;
  canChangeNow?: boolean;
};

const ymd = (iso?: string | null) => {
  if (!iso) return "";
  const d = new Date(iso);
  return `${d.getFullYear()}.${d.getMonth() + 1}.${d.getDate()}`;
};

export default function PickSellerButton({ sellerId, sellerName, variant = "default", className = "" }: PickSellerButtonProps) {
  const { appConfirm, appAlert } = useAppDialog();
  const { data: session } = useSession();
  const router = useRouter();
  const pathname = usePathname() ?? "/";
  const [st, setSt] = useState<State>({ loggedIn: false, subscribed: false, alert: false });
  const [busy, setBusy] = useState<"" | "sub" | "alert">("");

  const load = useCallback(async () => {
    try {
      const r = await fetch(`/api/subscription?sellerId=${encodeURIComponent(sellerId)}`, { cache: "no-store" });
      setSt(await r.json());
    } catch {
      /* 표시만 기본값 */
    }
  }, [sellerId]);
  useEffect(() => {
    if (session) load();
  }, [session, load]);

  const needLogin = () => {
    router.push(`/auth/login?callbackUrl=${encodeURIComponent(pathname)}`);
  };

  const subscribe = async () => {
    if (!session) return needLogin();
    if (st.subscribed) {
      await appAlert({
        title: "구독 중이에요",
        message: `${sellerName} 셀러를 구독하고 있어요.\n구독은 해지할 수 없고, 다른 셀러를 구독하면 그 셀러로 바뀌어요.`,
        type: "success",
      });
      return;
    }
    if (st.canSubscribe === false) {
      await appAlert({ message: "셀러·관리자 계정은 구독할 수 없어요. 구매 회원 계정으로 이용해 주세요.", type: "warning" });
      return;
    }
    if (st.mySeller && st.canChangeNow === false) {
      await appAlert({
        title: "아직 바꿀 수 없어요",
        message: `지금 ${st.mySeller.shopName} 셀러를 구독 중이에요.\n구독 셀러는 30일에 한 번만 바꿀 수 있어요. ${ymd(st.canChangeAt)}부터 바꿀 수 있어요.`,
        type: "warning",
      });
      return;
    }
    const ok = await appConfirm(
      st.mySeller
        ? {
            title: "구독 셀러를 바꿀까요?",
            message: `지금 ${st.mySeller.shopName} 셀러를 구독 중이에요.\n${sellerName}(으)로 바꾸면 다음 주문부터 ${sellerName}이(가) 내 셀러가 되고, 바꾼 뒤 30일 동안은 다시 바꿀 수 없어요.`,
            confirmText: "바꾸기",
          }
        : {
            title: `${sellerName} 구독`,
            message: `구독은 한 셀러만 할 수 있어요. 구독한 셀러가 ${MALL_NAME} 쇼핑의 내 셀러가 돼요.\n구독은 해지할 수 없고, 30일에 한 번 다른 셀러로 바꿀 수 있어요.`,
            confirmText: "구독하기",
          },
    );
    if (!ok) return;
    setBusy("sub");
    try {
      const r = await fetch("/api/subscription", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ sellerId }),
      });
      const d = await r.json();
      if (!r.ok) {
        await appAlert({ message: d.error || "구독하지 못했어요.", type: "warning" });
        return;
      }
      await load();
      router.refresh();
    } finally {
      setBusy("");
    }
  };

  const toggleAlert = async () => {
    if (!session) return needLogin();
    if (st.alert && !(await appConfirm({ message: `${sellerName} 라이브 알림을 끌까요?`, confirmText: "알림 끄기" }))) return;
    setBusy("alert");
    try {
      const r = await fetch("/api/sellers/pick", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ sellerId }),
      });
      const d = await r.json();
      if (r.ok && typeof d.picked === "boolean") setSt((s) => ({ ...s, alert: d.picked }));
      else await appAlert({ message: d.error || "알림 설정을 바꾸지 못했어요.", type: "warning" });
    } catch {
      await appAlert({ message: "알림 설정을 바꾸지 못했어요. 잠시 뒤 다시 시도해 주세요.", type: "warning" });
    } finally {
      setBusy("");
    }
  };

  const subLabel = st.subscribed ? "구독 중" : st.mySeller ? "구독 바꾸기" : "구독";
  const alertLabel = st.alert ? "알림 받는 중" : "알림 받기"; // 2026-12-05 상태가 버튼 이름처럼 읽히지 않게

  if (variant === "icon") {
    return (
      <button
        type="button"
        onClick={toggleAlert}
        disabled={busy !== ""}
        className={`p-2 rounded-full transition-all ${st.alert ? "bg-brand-50 text-brand-600" : "bg-white/80 text-gray-400 hover:text-brand-500"} ${className}`}
        title={st.alert ? "라이브 알림 끄기" : `${sellerName} 라이브 알림 받기`}
        aria-pressed={st.alert}
      >
        {st.alert ? <BellRing size={20} strokeWidth={1.6} /> : <Bell size={20} strokeWidth={1.5} />}
      </button>
    );
  }

  if (variant === "subscribe-chip") {
    return (
      <button
        type="button"
        onClick={(e) => {
          e.preventDefault();
          e.stopPropagation();
          subscribe();
        }}
        disabled={busy !== ""}
        aria-pressed={st.subscribed}
        className={`flex-shrink-0 inline-flex items-center gap-1 px-3 py-1.5 rounded-full text-[12px] font-bold transition-all border shadow-sm disabled:opacity-60 ${st.subscribed ? "bg-brand-600 border-brand-600 text-white tone-on" : "bg-white border-brand-200 text-brand-700"} ${className}`}
        data-testid="subscribe-button"
      >
        {st.subscribed ? <Check size={13} strokeWidth={2.4} /> : <UserPlus size={13} strokeWidth={2} />}
        {busy === "sub" ? "처리 중…" : subLabel}
      </button>
    );
  }

  const large = variant === "large";
  const base = large
    ? "flex-1 flex items-center justify-center gap-1.5 py-3 rounded-xl font-semibold text-sm transition-all border disabled:opacity-60"
    : "inline-flex items-center gap-1.5 px-4 py-2 rounded-full text-sm font-semibold transition-all border disabled:opacity-60";
  return (
    <div className={`${large ? "flex w-full gap-2" : "inline-flex gap-1.5"} ${className}`} data-testid="subscribe-alert">
      <button
        type="button"
        onClick={(e) => {
          e.preventDefault();
          e.stopPropagation();
          subscribe();
        }}
        disabled={busy !== ""}
        aria-pressed={st.subscribed}
        className={`${base} ${st.subscribed ? "bg-brand-600 border-brand-600 text-white shadow-sm tone-on" : "bg-white border-brand-200 text-brand-700 hover:bg-brand-50"}`}
        data-testid="subscribe-button"
      >
        {st.subscribed ? <Check size={16} strokeWidth={2.2} /> : <UserPlus size={16} strokeWidth={1.8} />}
        {busy === "sub" ? "처리 중…" : subLabel}
      </button>
      <button
        type="button"
        onClick={(e) => {
          e.preventDefault();
          e.stopPropagation();
          toggleAlert();
        }}
        disabled={busy !== ""}
        aria-pressed={st.alert}
        className={`${base} ${st.alert ? "bg-brand-50 border-brand-300 text-brand-700" : "bg-white border-gray-200 text-gray-600 hover:border-brand-300 hover:text-brand-600"}`}
        data-testid="alert-button"
      >
        {st.alert ? <BellRing size={16} strokeWidth={1.8} /> : <Bell size={16} strokeWidth={1.6} />}
        {busy === "alert" ? "처리 중…" : alertLabel}
      </button>
    </div>
  );
}
