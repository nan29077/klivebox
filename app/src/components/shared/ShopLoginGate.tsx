"use client";

import { Icon } from "@/components/shared/Icon";
import { useEffect, useState } from "react";
import { useSession, signIn, getProviders } from "next-auth/react";
import Link from "next/link";
import { Loader2 } from "lucide-react";

/**
 * 셀러샵 간편로그인 게이트.
 * 셀러샵은 로그인한 뒤에만 이용할 수 있다. 비로그인 방문자에게는 첫 접속 시
 * 카카오/네이버 3초 로그인 팝업을 띄우고 화면 조작을 막는다.
 *
 * 문구는 "회원가입 / 필수 / 인증" 같은 부담되는 단어 대신
 * "3초 / 터치 한 번 / 시작하기" 로 통일한다.
 */
export default function ShopLoginGate({
  sellerName,
  sellerSlug,
  callbackPath,
  clearBackdrop = false,
}: {
  sellerName?: string;
  sellerSlug?: string;
  /** 로그인 뒤 돌아갈 내부 경로(없으면 지금 화면). 시청 링크로 왔다가 대문으로 온 경우 시청 화면으로 돌려보낸다(2026-12-16) */
  callbackPath?: string;
  clearBackdrop?: boolean;
}) {
  const { status } = useSession();
  const [providers, setProviders] = useState<Record<string, unknown> | null>(null);
  const [pending, setPending] = useState<string | null>(null);

  useEffect(() => {
    if (status !== "unauthenticated") return;
    let alive = true;
    getProviders()
      .then((p) => {
        if (alive) setProviders((p as Record<string, unknown>) ?? {});
      })
      .catch(() => {
        if (alive) setProviders({});
      });
    return () => {
      alive = false;
    };
  }, [status]);

  // 로그인 확인 중이거나 이미 로그인한 경우에는 아무것도 막지 않는다.
  if (status !== "unauthenticated") return null;

  const safePath = callbackPath && callbackPath.startsWith("/") && !callbackPath.startsWith("//") ? callbackPath : null;
  const callbackUrl = typeof window !== "undefined" ? (safePath ? `${window.location.origin}${safePath}` : window.location.href) : "/";
  // /auth/login 은 절대 URL 형태의 callbackUrl 을 무시하므로(내부 경로만 허용)
  // 이메일 로그인 링크에는 경로 형태로 넘긴다.
  const internalCallbackUrl = safePath ??
    (typeof window !== "undefined"
      ? `${window.location.pathname}${window.location.search}`
      : "/");
  const loginHref = `/auth/login?for=buyer&callbackUrl=${encodeURIComponent(internalCallbackUrl)}`;
  const registerHref = sellerSlug
    ? `/auth/register?for=buyer&ref=${encodeURIComponent(sellerSlug)}`
    : "/auth/register";
  const start = (provider: string) => {
    setPending(provider);
    signIn(provider, { callbackUrl });
  };

  const hasKakao = !providers || Boolean((providers as any).kakao);
  const hasNaver = !providers || Boolean((providers as any).naver);
  const hasSocial = hasKakao || hasNaver;

  return (
    <div className="fixed inset-0 z-[120] flex items-end sm:items-center justify-center">
      {/* 닫기 없음 — 로그인해야 셀러샵을 이용할 수 있다 */}
      <div className={clearBackdrop ? "absolute inset-0 bg-slate-950/40" : "absolute inset-0 bg-black/55 backdrop-blur-[2px]"} />

      <div className="relative w-full sm:max-w-[360px] bg-white rounded-t-3xl sm:rounded-3xl shadow-2xl overflow-hidden animate-gate-up">
        <div className="px-6 pt-8 pb-6 text-center">
          {/* 브랜드 육각형 + 체크 — "간단히 끝난다"는 인상을 주는 아이콘 */}
          <div className="w-14 h-14 mx-auto mb-3.5 rounded-full bg-brand-50 border-2 border-brand-200 flex items-center justify-center">
            <Icon name="Certified" size={30} className="text-gray-900" />
          </div>
          <h2 className="text-[20px] font-extrabold text-gray-900">3초면 끝나요</h2>
          <p className="text-[13.5px] text-gray-500 mt-2 leading-relaxed">
            가입 절차 없이
            <br />
            터치 한 번으로 시작합니다
          </p>

          {sellerName && (
            <p className="mt-3 inline-block px-3 py-1 rounded-full bg-brand-50 border border-brand-100 text-[12px] font-semibold text-brand-700">
              {sellerName}
            </p>
          )}

          <div className="mt-6 space-y-2.5">
            {hasKakao && (
              <button
                onClick={() => start("kakao")}
                disabled={pending !== null}
                className="w-full h-[52px] rounded-full bg-[#FEE500] hover:brightness-95 disabled:opacity-70 text-[#3C1E1E] text-[15px] font-extrabold transition-all flex items-center justify-center gap-2"
              >
                {pending === "kakao" ? <Loader2 size={17} className="animate-spin" /> : null}
                카카오로 3초 만에 시작하기
              </button>
            )}
            {hasNaver && (
              <button
                onClick={() => start("naver")}
                disabled={pending !== null}
                className="w-full h-[52px] rounded-full bg-[#03C75A] hover:brightness-95 disabled:opacity-70 text-white text-[15px] font-extrabold transition-all flex items-center justify-center gap-2"
              >
                {pending === "naver" ? <Loader2 size={17} className="animate-spin" /> : null}
                네이버로 3초 만에 시작하기
              </button>
            )}

            {/* 소셜 로그인 키가 설정되지 않은 환경에서도 이용이 막히지 않도록,
                이메일 계정을 쓰는 방문자를 위해서도 아래 두 경로를 항상 열어둔다. */}
            {hasSocial && (
              <div className="flex items-center gap-3 pt-1.5 pb-0.5">
                <span className="flex-1 h-px bg-gray-100" />
                <span className="text-[11.5px] text-gray-400">또는</span>
                <span className="flex-1 h-px bg-gray-100" />
              </div>
            )}

            <div className="grid grid-cols-2 gap-2.5">
              <Link
                href={registerHref}
                className="flex items-center justify-center h-[48px] rounded-full bg-brand-500 hover:bg-brand-600 text-white text-[14px] font-extrabold transition-colors"
              >
                회원가입
              </Link>
              <Link
                href={loginHref}
                className="flex items-center justify-center h-[48px] rounded-full bg-white border border-gray-200 hover:bg-gray-50 text-gray-700 text-[14px] font-extrabold transition-colors"
              >
                일반 로그인
              </Link>
            </div>
          </div>

          <p className="text-[11.5px] text-gray-400 mt-5 leading-relaxed">
            복잡한 가입·비밀번호 없이
            <br />
            이용하실 수 있어요
          </p>
        </div>
      </div>

      <style jsx>{`
        @keyframes gate-up {
          0% { opacity: 0; transform: translateY(28px); }
          100% { opacity: 1; transform: translateY(0); }
        }
        .animate-gate-up { animation: gate-up 0.28s ease-out; }
      `}</style>
    </div>
  );
}
