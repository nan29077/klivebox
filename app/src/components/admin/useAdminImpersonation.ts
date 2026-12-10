"use client";

import { useRef, useState } from "react";
import { useAppDialog } from "@/components/shared/AppDialog";

export function useAdminImpersonation() {
  const { appConfirm, appAlert } = useAppDialog();
  const busy = useRef(false);
  const [pendingUserId, setPendingUserId] = useState<string | null>(null);

  async function start(userId: string, name: string) {
    if (busy.current) return;
    busy.current = true;
    let popup: Window | null = null;
    setPendingUserId(userId);
    try {
      const confirmed = await appConfirm({
        message: `${name} 계정으로 새 창에서 임시 로그인할까요?\n같은 브라우저의 관리자 세션도 해당 회원 계정으로 전환됩니다.`,
        type: "warning",
        confirmText: "임시 로그인",
      });
      if (!confirmed) return;

      // 확인 클릭의 브라우저 사용자 활성화가 살아 있을 때 창부터 연다.
      popup = window.open("about:blank", "_blank", "popup");
      if (!popup) throw new Error("새 창이 차단됐어요. 이 사이트의 팝업을 허용한 뒤 다시 시도해 주세요.");
      popup.opener = null;
      popup.document.title = "임시 로그인 중";
      popup.document.body.textContent = "임시 로그인 중입니다. 잠시만 기다려 주세요.";

      const response = await fetch("/api/admin/impersonate", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ userId }),
      });
      const data = await response.json().catch(() => null);
      if (!response.ok || typeof data?.token !== "string" || typeof data?.destination !== "string") {
        throw new Error(typeof data?.error === "string" ? data.error : "임시 로그인 정보를 받지 못했어요.");
      }
      if (popup.closed) return;
      const fragment = new URLSearchParams({ token: data.token, userId, next: data.destination });
      popup.location.replace(`/impersonate#${fragment.toString()}`);
    } catch (error) {
      popup?.close();
      await appAlert({
        message: error instanceof Error && !(error instanceof TypeError) ? error.message : "임시 로그인 중 오류가 발생했어요.",
        type: "warning",
      });
    } finally {
      busy.current = false;
      setPendingUserId(null);
    }
  }

  return { start, pendingUserId };
}
