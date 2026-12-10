"use client";

import { Icon } from '@/components/shared/Icon';
import { useEffect, useRef, useState } from "react";
import { getSession, signIn } from "next-auth/react";
import { Loader2 } from "lucide-react";
import { roleHome } from "@/lib/roleHome";

export default function ImpersonatePage() {
  const ran = useRef(false);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    if (ran.current) return;
    ran.current = true;
    const params = new URLSearchParams(window.location.hash.slice(1) || window.location.search);
    const token = params.get("token");
    const targetId = params.get("userId");
    const next = params.get("next");
    window.history.replaceState(window.history.state, "", window.location.pathname);

    if (!token) {
      setError("회원관리에서 임시 로그인을 다시 시작해 주세요.");
      return;
    }

    async function login() {
      try {
        const result = await signIn("impersonate", { token, redirect: false, redirectTo: "/" });
        if (!result?.ok || result.error) {
          setError("임시 로그인에 실패했어요. 관리자 세션과 대상 회원 상태를 확인한 뒤 회원관리에서 다시 시도해 주세요.");
          return;
        }

        const user = (await getSession())?.user;
        if (!user?.id || user.role === "SUPER_ADMIN" || (targetId && user.id !== targetId)) {
          setError("선택한 회원의 로그인 상태를 확인하지 못했어요. 회원관리에서 다시 시도해 주세요.");
          return;
        }

        // 구매자의 셀러 선택 과정을 이 확인 창에서 강제하지 않는다.
        try { sessionStorage.setItem("klb-impersonating", "1"); } catch {}

        const dedicatedHome = user.role === "BUYER" && (next === "/agency" || next === "/mall/my")
          || user.role === "SELLER" && next === "/seller/mall";
        window.location.replace(dedicatedHome && next ? next : roleHome(user.role).href);
      } catch {
        setError("임시 로그인 처리 중 오류가 발생했어요. 회원관리에서 다시 시도해 주세요.");
      }
    }

    void login();
  }, []);

  return (
    <div className="min-h-screen flex items-center justify-center bg-gray-50 px-6">
      <div className="text-center">
        {error ? (
          <>
            <div className="w-14 h-14 mx-auto mb-3 rounded-2xl bg-red-50 flex items-center justify-center">
              <Icon name="Warning" size={26} className="text-red-500" />
            </div>
            <p className="text-sm font-bold text-gray-900">임시 로그인 실패</p>
            <p className="text-xs text-gray-500 mt-1 leading-relaxed max-w-xs">{error}</p>
            <button
              onClick={() => window.close()}
              className="mt-4 text-xs text-gray-400 underline"
            >
              이 창 닫기
            </button>
          </>
        ) : (
          <>
            <Loader2 size={28} className="animate-spin mx-auto text-brand-500 mb-3" />
            <p className="text-sm font-bold text-gray-900">임시 로그인 중…</p>
            <p className="text-xs text-gray-500 mt-1">잠시만 기다려 주세요</p>
          </>
        )}
      </div>
    </div>
  );
}
