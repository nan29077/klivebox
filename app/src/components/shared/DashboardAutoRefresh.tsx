"use client";

import { useRouter } from "next/navigation";
import { useEffect } from "react";

const CHECK_MS = 8000;

/**
 * 대시보드 주문 수 자동 갱신(2026-12-26, 셀러·최고관리자).
 * 화면을 보고 있는 동안 주문이 바뀌었는지만 가볍게 묻고, 바뀌었을 때만 숫자를 다시 받아 온다.
 * 새로고침이 아니라 스크롤 위치·열어 둔 메뉴·입력하던 내용은 그대로다.
 */
export default function DashboardAutoRefresh() {
  const router = useRouter();
  useEffect(() => {
    let last: string | null = null;
    let busy = false;
    let stopped = false;
    const check = async () => {
      if (busy || stopped || document.hidden) return;
      busy = true;
      try {
        const res = await fetch("/api/dashboard/order-pulse", { cache: "no-store" });
        if (res.status === 401 || res.status === 403) { stopped = true; return; }
        if (!res.ok) return;
        const { pulse } = await res.json();
        if (stopped || typeof pulse !== "string") return;
        if (last !== null && last !== pulse) router.refresh();
        last = pulse;
      } catch {
        /* 잠깐 끊긴 연결 — 다음 차례에 다시 묻는다 */
      } finally {
        busy = false;
      }
    };
    void check();
    const timer = setInterval(check, CHECK_MS);
    document.addEventListener("visibilitychange", check);
    window.addEventListener("focus", check);
    return () => {
      stopped = true;
      clearInterval(timer);
      document.removeEventListener("visibilitychange", check);
      window.removeEventListener("focus", check);
    };
  }, [router]);
  return null;
}
