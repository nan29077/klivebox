"use client";
// K 라이브 박스 '구매자로 시작하기' / '셀러로 시작하기' 전용 로그인·회원가입 머리글 (2026-11-28)
// /auth/login?for=buyer · /auth/register?for=buyer → 구매자 전용
// /auth/login?for=business · /auth/register?for=business → 셀러·파트너·에이전시
// ?for 가 없으면 기존 공통 화면(최고관리자·예전 링크) 그대로.
import Link from "next/link";
import { BUSINESS_GROUP_LABEL, BUYER_LABEL } from "@/lib/accountLabels";
import { parseAuthScope, type AuthScope } from "@/lib/authScope";
export { parseAuthScope, type AuthScope } from "@/lib/authScope";

/** 같은 묶음 안에서 로그인 ↔ 회원가입 주소 (돌아갈 곳·셀러 링크는 그대로 넘긴다) */
export function authScopeHref(scope: AuthScope, kind: "login" | "join", keep?: { callbackUrl?: string | null; ref?: string | null }) {
  const q = new URLSearchParams({ for: scope });
  if (keep?.callbackUrl) q.set("callbackUrl", keep.callbackUrl);
  if (keep?.ref) q.set("ref", keep.ref);
  return `${kind === "login" ? "/auth/login" : "/auth/register"}?${q.toString()}`;
}

export const AUTH_SCOPE_TITLE: Record<AuthScope, string> = {
  buyer: BUYER_LABEL,
  business: BUSINESS_GROUP_LABEL,
};

export default function AuthScopeTabs({
  scope,
  active,
  keep,
}: {
  scope: AuthScope;
  active: "login" | "join";
  keep?: { callbackUrl?: string | null; ref?: string | null };
}) {
  const tab = (kind: "login" | "join", label: string) => {
    const on = active === kind;
    return (
      <Link
        href={authScopeHref(scope, kind, keep)}
        replace
        aria-current={on ? "page" : undefined}
        className={`flex h-10 flex-1 items-center justify-center rounded-lg text-[14px] font-semibold transition-colors ${on ? "bg-white text-gray-900 shadow-sm" : "text-gray-500 hover:text-gray-800"}`}
        data-testid={`auth-scope-${kind}`}
      >
        {label}
      </Link>
    );
  };
  return (
    <div className="mb-5" data-testid={`auth-scope-${scope}`}>
      <p className="mb-2 text-center text-[12px] font-semibold tracking-[-0.01em] text-brand-600">
        {scope === "buyer" ? `${BUYER_LABEL} 전용 로그인 · 회원가입` : `${BUSINESS_GROUP_LABEL} 로그인 · 회원가입`}
      </p>
      <div className="flex gap-1 rounded-xl bg-gray-100 p-1">
        {tab("login", "로그인")}
        {tab("join", "회원가입")}
      </div>
      {scope === "business" && (
        <p className="mt-2 text-center text-[11px] text-gray-500">
          처음이라면{" "}
          <Link href="/partners/seller" className="font-semibold text-brand-600 underline-offset-2 hover:underline" data-testid="auth-scope-seller-intro">
            셀러 소개 보기
          </Link>
        </p>
      )}
      {scope === "business" ? (
        <p className="mt-1 text-center text-[11px] text-gray-500">
          쇼핑하러 오셨나요?{" "}
          <Link href={authScopeHref("buyer", active)} className="font-semibold text-gray-700 underline-offset-2 hover:underline" data-testid="auth-scope-to-buyer">
            {BUYER_LABEL}로 시작하기
          </Link>
        </p>
      ) : (
        <p className="mt-2 text-center text-[11px] text-gray-500">
          셀러·파트너·에이전시는{" "}
          <Link href={authScopeHref("business", active)} className="font-semibold text-gray-700 underline-offset-2 hover:underline" data-testid="auth-scope-to-business">
            셀러로 시작하기
          </Link>
        </p>
      )}
    </div>
  );
}

// ─────────────────────────────────────────────
// 2026-12-01 K 라이브 박스: ?for 없이 들어온 로그인 화면(오른쪽 메뉴의 로그인 등)의 탭
//  [구매자 로그인] / [셀러·파트너·에이전시 로그인] — 고른 탭에 맞는 안내·회원가입 링크·테스트 로그인 버튼만 보인다.
//  '구매자로 시작하기'(?for=buyer)·'셀러로 시작하기'(?for=business) 화면에는 이 탭이 나오지 않는다(기존 그대로).
// ─────────────────────────────────────────────

/** 셀러·파트너·에이전시·관리자 화면으로 돌아가는 로그인인지(로그인이 풀려 자동으로 온 경우 그 탭을 먼저 연다) */
const BUSINESS_RETURN = /^\/(seller|middle|admin|agency|node|brand)(\/|\?|#|$)/;

/** 처음 열릴 탭: ?tab=buyer|business 가 있으면 그것, 돌아갈 곳이 셀러·파트너·에이전시·관리자 화면이면 그 탭, 아니면 구매자 */
export function initialAudience(tab: string | null | undefined, callbackUrl: string | null | undefined): AuthScope {
  const fromTab = parseAuthScope(tab);
  if (fromTab) return fromTab;
  let path = (callbackUrl || "").trim();
  if (/^https?:\/\//i.test(path)) {
    try {
      path = new URL(path).pathname;
    } catch {
      path = "";
    }
  }
  return BUSINESS_RETURN.test(path) ? "business" : "buyer";
}

export function AuthAudienceTabs({ value, onChange, disabled }: { value: AuthScope; onChange: (v: AuthScope) => void; disabled?: boolean }) {
  const tab = (v: AuthScope, label: string) => {
    const on = value === v;
    return (
      <button
        type="button"
        role="tab"
        aria-selected={on}
        disabled={disabled}
        onClick={() => !on && onChange(v)}
        className={`flex min-h-[44px] min-w-0 flex-1 items-center justify-center whitespace-nowrap rounded-lg px-1.5 text-center text-[12.5px] font-semibold tracking-[-0.02em] transition-colors sm:text-[14px] ${on ? "bg-white text-gray-900 shadow-sm" : "text-gray-500 hover:text-gray-800"}`}
        data-testid={`auth-audience-${v}`}
      >
        {label}
      </button>
    );
  };
  return (
    <div className="mb-5" data-testid="auth-audience-tabs">
      <div role="tablist" aria-label="로그인 종류" className="flex gap-1 rounded-xl bg-gray-100 p-1">
        {/* 2026-12-02 탭 글자를 한 줄로(두 탭 높이·모양을 맞춘다) — '로그인'은 위 제목에 이미 있다 */}
        {tab("buyer", BUYER_LABEL)}
        {tab("business", "사업자·관리자")}
      </div>
      <p className="mt-2 text-center text-[11px] text-gray-500">
        {value === "buyer" ? "쇼핑·구독한 셀러의 라이브를 이용하는 회원" : `${BUSINESS_GROUP_LABEL}·관리자 계정으로 로그인해요`}
      </p>
    </div>
  );
}
