"use client";

import { useSearchParams } from "next/navigation";

// 라이브 구매 창처럼 다른 화면 안에 끼워 넣은 화면(?embedded=true)에서는
// 사이트 공통 떠다니는 버튼(라이브·상담·맨 위로)을 숨긴다(2026-12-17). 상품 정보·구매 버튼을 가리지 않게.
export default function HideWhenEmbedded({ children }: { children: React.ReactNode }) {
  const search = useSearchParams();
  if (search?.get("embedded") === "true") return null;
  return <>{children}</>;
}
