"use client";

// 방문 통계 수집기 — 공개 페이지가 열릴 때마다 /api/track 에 1번 알린다. (화면에는 아무것도 그리지 않음)
//  - 관리 화면(/admin, /seller 등)은 보내지 않는다 (서버에서도 한 번 더 거른다).
//  - 요청을 차례로 보낸다: 첫 방문 때 방문자 쿠키가 생기기 전에 두 건이 동시에 가서
//    방문자가 둘로 잡히는 것을 막기 위함.
//  - gaId 가 설정돼 있을 때만 구글 애널리틱스(GA4)도 함께 켠다. 비어 있으면 아무것도 불러오지 않는다.

import { useEffect, useRef } from "react";
import Script from "next/script";
import { usePathname, useSearchParams } from "next/navigation";
import { isExcludedPath } from "@/lib/analytics/classify";

let queue: Promise<unknown> = Promise.resolve();
let firstHitSent = false;

function send(path: string, search: string) {
  const referrer = firstHitSent ? "" : document.referrer || "";
  firstHitSent = true;
  const body = JSON.stringify({ path, search, referrer });
  queue = queue
    .catch(() => undefined)
    .then(() =>
      fetch("/api/track", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body,
        keepalive: true,
        credentials: "same-origin",
      }).catch(() => undefined),
    );
}

export default function AnalyticsBeacon({ gaId }: { gaId?: string }) {
  const pathname = usePathname() || "/";
  const searchParams = useSearchParams();
  const search = searchParams?.toString() ? `?${searchParams.toString()}` : "";
  const last = useRef<string>("");
  // GA4 는 처음 연 페이지가 관리 화면이 아닐 때만 켠다
  const gaAllowed = useRef<boolean>(!isExcludedPath(pathname));

  useEffect(() => {
    const key = pathname + search;
    if (last.current === key) return; // 같은 주소 중복 방지 (React 개발 모드의 두 번 실행 포함)
    last.current = key;
    const excluded = isExcludedPath(pathname);
    // GA4: 관리 화면으로 넘어가면 그동안 수집을 끈다 (ga-disable-<ID> 는 GA 공식 끄기 스위치)
    if (gaId) (window as any)[`ga-disable-${gaId}`] = excluded;
    if (excluded) return;
    send(pathname, search);
  }, [pathname, search, gaId]);

  if (!gaId || !gaAllowed.current) return null;
  return (
    <>
      <Script src={`https://www.googletagmanager.com/gtag/js?id=${encodeURIComponent(gaId)}`} strategy="afterInteractive" />
      <Script id="ga4-init" strategy="afterInteractive">
        {`window.dataLayer=window.dataLayer||[];function gtag(){dataLayer.push(arguments);}gtag('js',new Date());gtag('config',${JSON.stringify(gaId)});`}
      </Script>
    </>
  );
}
