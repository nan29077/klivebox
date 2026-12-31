"use client";

import { useAppDialog } from "@/components/shared/AppDialog";

/**
 * 저장·삭제 요청을 보내고, 실패하면 이유를 안내 창으로 보여 준다(2026-12-31).
 * 예전에는 실패해도 아무 표시가 없거나 "저장됨"으로 보이는 화면이 있었다.
 * 성공하면 응답 내용(없으면 {}), 실패하면 null.
 */
export function useSave() {
  const { appAlert } = useAppDialog();
  return async function save(url: string, method: string, body?: unknown, fallback = "저장하지 못했어요. 잠시 뒤 다시 시도해 주세요."): Promise<any | null> {
    let message = fallback;
    try {
      const res = await fetch(url, { method, ...(body === undefined ? {} : { headers: { "Content-Type": "application/json" }, body: JSON.stringify(body) }) });
      const data = await res.json().catch(() => ({}));
      if (res.ok) return data ?? {};
      if (typeof data?.error === "string") message = data.error;
    } catch { /* 연결 실패 — 아래에서 안내 */ }
    await appAlert({ message, type: "warning" });
    return null;
  };
}
