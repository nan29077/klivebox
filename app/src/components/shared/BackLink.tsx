"use client";

import { useEffect, useRef, type ReactNode } from "react";
import { usePathname, useRouter } from "next/navigation";

const NAV_KEY = "klb_in_app_nav";

/** 이 탭에서 앱 안 이동이 있었는지 기록한다 (루트 레이아웃에 한 번 넣는다) */
export function BackNavTracker() {
  const pathname = usePathname();
  const first = useRef(true);
  useEffect(() => {
    if (first.current) {
      first.current = false;
      return;
    }
    try {
      sessionStorage.setItem(NAV_KEY, "1");
    } catch {}
  }, [pathname]);
  return null;
}

/** 직전 기록이 우리 사이트 안의 페이지인지 */
function hasInAppHistory() {
  if (typeof window === "undefined" || window.history.length <= 1) return false;
  try {
    if (sessionStorage.getItem(NAV_KEY) === "1") return true;
  } catch {}
  try {
    return !!document.referrer && new URL(document.referrer).origin === window.location.origin;
  } catch {
    return false;
  }
}

// 뒤로 가기 버튼 (2026-11-24): 바로 직전 페이지로 돌아간다.
// 이 탭에 이전 기록이 없을 때(주소로 바로 들어온 경우 등)만 fallback 주소로 이동한다.
// 링크(<a href>)로 만들면 화면 준비(하이드레이션)가 끝나기 전에 누를 때 href(메인 등)로 가 버리므로
// 주소가 없는 버튼으로 만든다 (2026-11-25).
// 직전 페이지가 우리 사이트 안이면 그 페이지로, 아니면(주소로 바로 들어온 경우 등) fallback 으로
export function goBack(router: ReturnType<typeof useRouter>, fallback: string) {
  if (hasInAppHistory()) router.back();
  else router.push(fallback);
}

export default function BackLink({
  fallback = "/",
  className,
  children,
  "aria-label": ariaLabel = "뒤로 가기",
  title,
}: {
  fallback?: string;
  className?: string;
  children?: ReactNode;
  "aria-label"?: string;
  title?: string;
}) {
  const router = useRouter();
  return (
    <button
      type="button"
      onClick={() => goBack(router, fallback)}
      className={className}
      aria-label={ariaLabel}
      title={title}
      data-testid="back-link"
    >
      {children}
    </button>
  );
}
