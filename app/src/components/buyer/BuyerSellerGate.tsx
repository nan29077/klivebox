"use client";
// 메인 셀러(구독)가 없는 구매 회원은 K 라이브 박스 화면에 들어올 때 '셀러 선택' 가입 단계(/welcome)로 보낸다 (2026-11-28)
//  - 구매 회원(BUYER)만, 에이전시 계정 제외. 셀러·관리자·비로그인은 그대로.
//  - 결제·주문서·폐쇄몰(K 브랜드몰)·로그인·관리 화면 등은 건드리지 않는다(진행 중인 결제가 끊기지 않게).
//  - 구독 표가 없거나(SQL 실행 전) 읽기 전용 미리보기면 서버가 needsSeller=false 를 줘서 강제하지 않는다.
//  - 한 번 확인해 셀러가 있으면 이 브라우저 세션 동안 다시 묻지 않는다.
//  - 2026-12-15 셀러 링크로 들어온 구매자(entrySeller)는 /welcome 에서 셀러 선택 없이 그 셀러로 자동 구독된다.
//    대문(/)은 원래 강제하지 않지만, 셀러 링크로 들어왔다가 대문에서 로그인한 경우에는 바로 자동 구독으로 보낸다.
import { useEffect } from "react";
import { usePathname, useRouter } from "next/navigation";
import { useSession } from "next-auth/react";

const SKIP = ["/main-preview", "/business-info", "/find-sellers", "/group", "/welcome", "/auth", "/mall", "/agency", "/api", "/pay", "/payment", "/payment-test", "/checkout", "/o/", "/s/", "/guest", "/overlay", "/game", "/impersonate", "/hq-preview", "/site-preview", "/live-code", "/admin", "/seller", "/middle", "/node", "/brand", "/support", "/content", "/docs"];
const KEY = "klb-onb-ok";

export default function BuyerSellerGate() {
  const { data, status } = useSession();
  const pathname = usePathname() || "/";
  const router = useRouter();
  const role = (data?.user as { role?: string } | undefined)?.role;
  const uid = (data?.user as { id?: string } | undefined)?.id;

  useEffect(() => {
    if (status !== "authenticated" || role !== "BUYER" || !uid) return;
    const home = pathname === "/";
    if (SKIP.some((p) => pathname === p.replace(/\/$/, "") || pathname.startsWith(p.endsWith("/") ? p : `${p}/`) || pathname === p)) return;
    try {
      if (sessionStorage.getItem(KEY) === uid) return;
      // 최고관리자 임시 로그인 탭이면 강제하지 않는다
      if (sessionStorage.getItem("klb-impersonating") === "1") return;
    } catch {
      /* ignore */
    }
    let alive = true;
    fetch("/api/me/onboarding", { cache: "no-store" })
      .then((r) => (r.ok ? r.json() : null))
      .then((j) => {
        if (!alive || !j) return;
        if (j.needsSeller) {
          // 대문은 셀러 링크로 들어온 경우에만(자동 구독 뒤 대문으로 돌아온다)
          if (home && !j.entrySeller) return;
          const qs = new URLSearchParams();
          const shop = pathname.match(/^\/shop\/([^/?#]+)/)?.[1];
          if (shop) qs.set("seller", decodeURIComponent(shop));
          else if (j.entrySeller?.slug) qs.set("seller", j.entrySeller.slug);
          const here = pathname + (typeof window !== "undefined" ? window.location.search : "");
          if (here && (here !== "/" || j.entrySeller)) qs.set("next", here);
          router.replace(`/welcome${qs.toString() ? `?${qs}` : ""}`);
        } else {
          try {
            sessionStorage.setItem(KEY, uid);
          } catch {
            /* ignore */
          }
        }
      })
      .catch(() => {});
    return () => {
      alive = false;
    };
  }, [status, role, uid, pathname, router]);

  return null;
}
