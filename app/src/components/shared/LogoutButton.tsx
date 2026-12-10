"use client";

import { Icon } from '@/components/shared/Icon';
import { signOut } from "next-auth/react";
import { clearMallContext, markMallContext } from "@/lib/mallContext";
;

interface LogoutButtonProps {
  variant?: "sidebar" | "mobile" | "icon";
  className?: string;
  /** 로그아웃 후 이동할 곳 (폐쇄몰 계정은 "/mall" — 폐쇄몰에 머문다, 2026-11-23) */
  redirectTo?: string;
}

export default function LogoutButton({ variant = "sidebar", className = "", redirectTo = "/" }: LogoutButtonProps) {
  const handleLogout = async () => {
    await signOut({ redirect: false });
    // 폐쇄몰 계정은 폐쇄몰 표시를 남기고(다음 로그인도 몰에서), 본 사이트에서 로그아웃하면 지운다
    if (redirectTo.startsWith("/mall")) markMallContext();
    else clearMallContext();
    window.location.href = window.location.origin + (redirectTo.startsWith("/") ? redirectTo : "/");
  };

  if (variant === "icon") {
    return (
      <button
        onClick={handleLogout}
        className={`p-2 text-gray-400 hover:text-red-500 transition-colors ${className}`}
        title="로그아웃"
        aria-label="로그아웃"
      >
        <Icon name="Logout" size={18} strokeWidth={1.5} />
      </button>
    );
  }

  if (variant === "mobile") {
    return (
      <button
        onClick={handleLogout}
        className={`flex-shrink-0 px-3 py-1.5 text-xs font-medium text-red-500 bg-red-50 rounded-full hover:bg-red-100 transition-colors ${className}`}
      >
        로그아웃
      </button>
    );
  }

  // sidebar variant
  return (
    <button
      onClick={handleLogout}
      className={`flex items-center gap-2 px-3 py-2 mt-1 text-xs text-red-400 hover:text-red-600 rounded-lg hover:bg-red-50 transition-colors w-full ${className}`}
    >
      <Icon name="Logout" size={14} strokeWidth={1.5} />
      로그아웃
    </button>
  );
}
