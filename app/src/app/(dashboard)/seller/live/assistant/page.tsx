"use client";

import dynamic from "next/dynamic";
import { useRouter } from "next/navigation";

// 마이크·방송 영상을 쓰는 화면이라 브라우저에서만 그린다
const LiveAssistantScreen = dynamic(() => import("@/components/seller/live/LiveAssistantScreen"), { ssr: false });

/** AI 비서 — 말로 등록 화면(라이브 셀러) */
export default function LiveAssistantPage() {
  const router = useRouter();
  return (
    <LiveAssistantScreen
      onClose={() => router.push("/seller/live?tab=assistant")}
      onManage={() => router.push("/seller/live?tab=assistant#live-only-products")}
    />
  );
}
