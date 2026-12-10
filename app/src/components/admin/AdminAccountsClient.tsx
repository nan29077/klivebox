"use client";

// 예전 이름 호환 — 가입 승인·소속 구조 화면은 NetworkConsole 하나로 합쳤다 (2026-11-23)
import NetworkConsole from "@/components/account/NetworkConsole";

export default function AdminAccountsClient() {
  return <NetworkConsole mode="admin" />;
}
