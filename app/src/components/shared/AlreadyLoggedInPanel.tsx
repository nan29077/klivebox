"use client";

import Link from "next/link";
import { useEffect, useState } from "react";
import { signOut, useSession } from "next-auth/react";
import { CheckCircle2, Loader2 } from "lucide-react";

/**
 * 이미 로그인한 사람이 로그인·회원가입 화면에 들어왔을 때 보여 주는 안내.
 * 예전에는 로그인 상태여도 로그인 창·가입 화면이 그대로 떠서, 다시 로그인하라는 것처럼 보였다.
 */

import { roleHome } from "@/lib/roleHome";

/**
 * 이 화면에 "들어올 때" 이미 로그인돼 있었는지 한 번만 판단한다.
 * 화면 안에서 로그인에 성공한 경우(세션이 나중에 생김)에는 안내로 바뀌지 않도록, 처음 확인한 값만 쓴다.
 *  - "pending": 아직 확인 중 / "in": 들어올 때 로그인 상태 / "out": 로그인 안 함
 */
export function useLoggedInOnArrival(bypass = false): ["pending" | "in" | "out", (v: "out") => void] {
  const { data: session, status } = useSession();
  const [state, setState] = useState<"pending" | "in" | "out">("pending");
  useEffect(() => {
    if (state === "pending" && status !== "loading") {
      // 최고관리자 OTP 인증 대기 세션(mfaRequired)이나 오류 안내로 들어온 경우엔 로그인 폼을 그대로 보여 준다
      const mfaPending = Boolean((session?.user as any)?.mfaRequired);
      setState(status === "authenticated" && !bypass && !mfaPending ? "in" : "out");
    }
  }, [status, state, bypass, session]);
  return [state, setState as (v: "out") => void];
}

export default function AlreadyLoggedInPanel({
  onContinue,
  continueLabel,
  switchLabel = "다른 계정으로 로그인",
  onSwitched,
  extra,
}: {
  /** [계속하기] — 넘기지 않으면 역할별 첫 화면으로 이동하는 링크 */
  onContinue?: () => void;
  continueLabel?: string;
  /** 로그아웃 버튼 글자 */
  switchLabel?: string;
  /** 로그아웃이 끝난 뒤 (이 화면의 원래 폼을 보여 줄 때) */
  onSwitched: () => void;
  /** 카드 아래에 덧붙일 내용 (개발 서버의 테스트 계정 바로 바꾸기 등) */
  extra?: React.ReactNode;
}) {
  const { data: session } = useSession();
  const [signingOut, setSigningOut] = useState(false);
  const role = (session?.user as any)?.role;
  const home = roleHome(role);
  const name = session?.user?.name || session?.user?.email || "회원";

  const switchAccount = async () => {
    setSigningOut(true);
    try {
      await signOut({ redirect: false });
      onSwitched();
    } finally {
      setSigningOut(false);
    }
  };

  return (
    // 2026-12-13: 로그인·가입 화면 머리글에 이미 로고가 있으므로 카드 안 로고는 뺐고,
    //  화면 높이를 머리글 아래에서 다시 잡아 위가 크게 비던 것을 위쪽 정렬로 바꿨다.
    <div className="flex flex-col items-center bg-gray-50 px-5 pt-10 pb-12 sm:pt-16">
      <div className="w-full max-w-sm rounded-2xl border border-gray-100 bg-white p-6 text-center shadow-sm">
        <div className="mx-auto mb-3 flex h-12 w-12 items-center justify-center rounded-2xl bg-brand-50">
          <CheckCircle2 size={26} className="text-brand-600" aria-hidden />
        </div>
        <p className="text-[16px] font-bold text-gray-900">이미 로그인되어 있어요</p>
        <p className="mt-1.5 text-[13px] leading-relaxed text-gray-500">
          <b className="font-semibold text-gray-800">{name}</b>님 ({home.label}) 계정으로 로그인 중이에요.
        </p>

        {onContinue ? (
          <button
            type="button"
            onClick={onContinue}
            className="mt-5 flex h-12 w-full items-center justify-center rounded-xl bg-brand-600 text-[15px] font-bold text-white hover:bg-brand-700 transition-colors"
          >
            {continueLabel ?? home.cta}
          </button>
        ) : (
          <Link
            href={home.href}
            className="mt-5 flex h-12 w-full items-center justify-center rounded-xl bg-brand-600 text-[15px] font-bold text-white hover:bg-brand-700 transition-colors"
          >
            {continueLabel ?? home.cta}
          </Link>
        )}
        <button
          type="button"
          onClick={switchAccount}
          disabled={signingOut}
          className="mt-2 flex h-11 w-full items-center justify-center gap-1.5 rounded-xl border border-gray-200 bg-white text-[13.5px] font-semibold text-gray-600 hover:bg-gray-50 disabled:opacity-60 transition-colors"
        >
          {signingOut && <Loader2 size={14} className="animate-spin" aria-hidden />}
          {switchLabel}
        </button>
      </div>
      {extra && <div className="w-full max-w-sm">{extra}</div>}
    </div>
  );
}
