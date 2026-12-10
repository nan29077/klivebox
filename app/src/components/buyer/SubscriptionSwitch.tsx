"use client";
// 메인 셀러(구독) 바꾸기 (2026-11-28) — K 라이브 박스 마이페이지(/my/seller/change)·K 브랜드몰 쿠폰 안내(/mall/subscribe/switch)에서 같이 쓴다.
//  - ?seller= 가 있으면 바로 확인 화면 "A → B로 바꿔요 · 다음 주문부터 B에게 연결"
//  - 없으면 셀러 고르기 → 확인
//  - 30일 제한 중이면 "○월 ○일부터 바꿀 수 있어요"
//  - 바꾼 뒤 ?return= (사이트 안 주소)로 돌아간다(쿠폰 화면으로 돌아가면 쿠폰이 적용됨)
import { useEffect, useState } from "react";
import { useRouter } from "next/navigation";
import { ArrowRight, CalendarClock } from "lucide-react";
import SellerPicker, { type PickSeller } from "@/components/buyer/SellerPicker";
import { useAppDialog } from "@/components/shared/AppDialog";

type SubState = { loggedIn: boolean; canSubscribe?: boolean; mySeller: { id: string; shopName: string; slug: string } | null; canChangeAt: string | null; canChangeNow: boolean };
const monthDay = (iso: string) => {
  const d = new Date(new Date(iso).getTime() + 9 * 3600_000);
  return `${d.getUTCMonth() + 1}월 ${d.getUTCDate()}일`;
};
const safe = (v: string | null | undefined, fallback: string) => (v && /^\/(?![\/\\])[^\\\r\n]*$/.test(v) ? v : fallback);

export default function SubscriptionSwitch({ sellerId, returnTo, fallback, loginPath, layout = "site" }: { sellerId: string | null; returnTo: string | null; fallback: string; loginPath: string; layout?: "site" | "mall" }) {
  const router = useRouter();
  const { appAlert } = useAppDialog();
  const back = safe(returnTo, fallback);
  const [st, setSt] = useState<SubState | null>(null);
  const [target, setTarget] = useState<PickSeller | null>(null);
  const [busy, setBusy] = useState(false);

  useEffect(() => {
    (async () => {
      const s: SubState = await fetch("/api/subscription", { cache: "no-store" }).then((r) => r.json()).catch(() => ({ loggedIn: false, mySeller: null, canChangeAt: null, canChangeNow: false }));
      if (!s.loggedIn) {
        router.replace(`${loginPath}?callbackUrl=${encodeURIComponent(window.location.pathname + window.location.search)}`);
        return;
      }
      setSt(s);
      if (sellerId) {
        const j = await fetch(`/api/sellers/pickable?take=1&ref=${encodeURIComponent(sellerId)}`, { cache: "no-store" }).then((r) => r.json()).catch(() => null);
        if (j?.selected) setTarget(j.selected);
      }
    })();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  const doSwitch = async (s: PickSeller) => {
    setBusy(true);
    try {
      const r = await fetch("/api/subscription", { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ sellerId: s.id }) });
      const j = await r.json().catch(() => ({}));
      if (!r.ok) throw new Error(j.error || "바꾸지 못했어요. 잠시 후 다시 시도해 주세요.");
      try {
        sessionStorage.removeItem("klb-onb-ok");
      } catch {
        /* ignore */
      }
      await appAlert(`${s.shopName} 셀러로 구독을 바꿨어요. 다음 주문부터 ${s.shopName} 셀러에게 연결돼요.`);
      router.replace(back);
      router.refresh();
    } catch (e) {
      await appAlert((e as Error).message);
      setBusy(false);
    }
  };

  if (!st) return <p className="py-20 text-center text-sm text-gray-400">불러오는 중…</p>;
  if (st.canSubscribe === false)
    return (
      <Box>
        <h1 className="text-lg font-bold text-gray-900">구매 회원만 구독할 수 있어요</h1>
        <p className="mt-2 text-sm text-gray-600">셀러·관리자·에이전시 계정은 셀러를 구독하지 않아요.</p>
        <button onClick={() => router.replace(back)} className="mt-5 h-12 w-full rounded-2xl bg-gray-900 text-sm font-bold text-white" data-strong>돌아가기</button>
      </Box>
    );
  if (st.mySeller && !st.canChangeNow && st.canChangeAt)
    return (
      <Box testid="sub-switch-locked">
        <CalendarClock className="h-9 w-9 text-[#0050c8]" />
        <h1 className="mt-3 text-lg font-bold text-gray-900">{monthDay(st.canChangeAt)}부터 바꿀 수 있어요</h1>
        <p className="mt-2 text-sm leading-relaxed text-gray-600">구독(메인 셀러)은 30일에 한 번 바꿀 수 있어요. 지금 구독 중인 셀러는 <b className="text-gray-900">{st.mySeller.shopName}</b>예요.</p>
        <button onClick={() => router.replace(back)} className="mt-5 h-12 w-full rounded-2xl bg-gray-900 text-sm font-bold text-white" data-strong>확인</button>
      </Box>
    );
  if (target)
    return (
      <Box testid="sub-switch-confirm">
        <h1 className="text-[19px] font-bold tracking-[-0.02em] text-gray-900">메인 셀러를 바꿀까요?</h1>
        <div className="mt-4 flex items-center gap-2 rounded-2xl bg-gray-50 px-4 py-3.5 text-[14px]">
          <span className="min-w-0 flex-1 truncate"><span className="block text-[11px] text-gray-400">지금</span><b className="text-gray-700">{st.mySeller?.shopName ?? "없음"}</b></span>
          <ArrowRight className="h-4 w-4 shrink-0 text-gray-300" />
          <span className="min-w-0 flex-1 truncate text-right"><span className="block text-[11px] text-gray-400">바꿀 셀러</span><b className="text-[#0050c8]">{target.shopName}</b></span>
        </div>
        <ul className="mt-3 space-y-1 text-[13px] leading-relaxed text-gray-600">
          <li>· 다음 주문부터 <b className="text-gray-900">{target.shopName}</b> 셀러에게 연결돼요. 지난 주문은 그대로예요.</li>
          <li>· 바꾼 뒤 30일 동안은 다시 바꿀 수 없어요.</li>
          {st.mySeller && <li>· 이전 셀러에게는 따로 알리지 않아요.</li>}
        </ul>
        <div className="mt-5 grid gap-2">
          <button disabled={busy || target.id === st.mySeller?.id} onClick={() => doSwitch(target)} className="h-[52px] rounded-2xl bg-gray-900 text-[15px] font-bold text-white disabled:opacity-50" data-strong data-testid="sub-switch-do">
            {busy ? "바꾸는 중…" : target.id === st.mySeller?.id ? "이미 구독 중인 셀러예요" : `${target.shopName}로 바꾸기`}
          </button>
          <button onClick={() => (sellerId ? router.replace(back) : setTarget(null))} className="h-12 rounded-2xl bg-gray-100 text-sm font-semibold text-gray-700">{sellerId ? "취소" : "다른 셀러 고르기"}</button>
        </div>
      </Box>
    );
  return (
    <div className="px-4">
      <SellerPicker
        title="메인 셀러 바꾸기"
        subtitle={st.mySeller ? <>지금 구독 중: <b className="text-gray-800">{st.mySeller.shopName}</b> · 바꾸면 다음 주문부터 새 셀러에게 연결돼요.</> : "구독할 셀러 1명을 골라 주세요."}
        currentSellerId={st.mySeller?.id ?? null}
        confirmLabel={(s) => (!s ? "셀러를 선택해 주세요" : s.id === st.mySeller?.id ? "지금 구독 중인 셀러예요" : `${s.shopName}로 바꾸기`)}
        onConfirm={(s) => setTarget(s)}
        layout={layout}
      />
    </div>
  );
}

function Box({ children, testid }: { children: React.ReactNode; testid?: string }) {
  return (
    <div className="flex min-h-[70vh] items-center justify-center px-4 py-10">
      <div className="w-full max-w-[400px] rounded-3xl border border-gray-100 bg-white p-6 shadow-sm" data-testid={testid}>{children}</div>
    </div>
  );
}
