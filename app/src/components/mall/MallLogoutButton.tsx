"use client";

// 폐쇄몰 로그아웃 — 로그아웃해도 폐쇄몰(/mall)에 그대로 머문다 (2026-11-23)
import { signOut } from "next-auth/react";
import { useState } from "react";

export default function MallLogoutButton({ className = "", children = "로그아웃" }: { className?: string; children?: React.ReactNode }) {
  const [busy, setBusy] = useState(false);
  return (
    <button
      type="button"
      className={className}
      disabled={busy}
      data-testid="mall-logout"
      onClick={async () => {
        setBusy(true);
        await signOut({ redirect: false }).catch(() => undefined);
        window.location.href = window.location.origin + "/mall";
      }}
    >
      {children}
    </button>
  );
}
