"use client";

import { Icon } from '@/components/shared/Icon';
import { signOut } from "next-auth/react";
import Link from "next/link";
export default function MyPageBottomMenu({ variant = "list" }: { variant?: "list" | "cards" } = {}) {
  const menuItems = [
    { href: "/my/notifications", icon: "Notification", label: "알림", action: null },
    { href: "/my/settings", icon: "Settings", label: "설정", action: null },
    { href: "/support/contact", icon: "CustomerService", label: "고객센터", action: null },
  ];

  const handleLogout = async () => {
    try {
      await signOut({ redirect: false });
    } catch {
      // ignore
    }
    window.location.href = window.location.origin + "/";
  };

  // 2026-12-02 K 라이브 박스 PC 마이페이지: 위 메뉴 카드와 같은 모양의 4칸 카드(모바일은 기존 목록 그대로)
  if (variant === "cards")
    return (
      <div className="grid grid-cols-4 gap-3" data-testid="my-account-cards">
        {menuItems.map((item) => (
          <Link
            key={item.label}
            href={item.href}
            className="flex flex-col items-center gap-2 p-4 bg-white rounded-xl border border-gray-100 hover:border-brand-200 transition-all"
          >
            <div className="w-10 h-10 rounded-xl bg-gray-50 text-gray-600 flex items-center justify-center">
              <Icon name={item.icon} size={20} />
            </div>
            <p className="text-xs font-medium text-gray-800">{item.label}</p>
          </Link>
        ))}
        <button
          type="button"
          onClick={handleLogout}
          className="flex flex-col items-center gap-2 p-4 bg-white rounded-xl border border-gray-100 hover:border-red-200 hover:bg-red-50 transition-all"
        >
          <div className="w-10 h-10 rounded-xl bg-red-50 text-red-500 flex items-center justify-center">
            <Icon name="Logout" size={20} strokeWidth={1.5} />
          </div>
          <p className="text-xs font-medium text-red-500">로그아웃</p>
        </button>
      </div>
    );

  return (
    <div className="px-4">
      <div className="bg-white rounded-xl border border-gray-100 overflow-hidden">
        {menuItems.map((item) => (
          <Link
            key={item.label}
            href={item.href}
            className="flex items-center gap-3 px-4 py-3.5 hover:bg-gray-50 transition-colors border-b border-gray-50"
          >
            <Icon name={item.icon} size={18} className="opacity-70" />
            <span className="text-sm text-gray-700 flex-1">{item.label}</span>
            <Icon name="ChevronDown" size={16} strokeWidth={1.5} className="text-gray-300 -rotate-90" />
          </Link>
        ))}
        <button
          onClick={handleLogout}
          className="w-full flex items-center gap-3 px-4 py-3.5 hover:bg-red-50 transition-colors text-left"
        >
          <Icon name="Logout" size={18} strokeWidth={1.5} className="text-red-400" />
          <span className="text-sm text-red-500 flex-1">로그아웃</span>
          <Icon name="ChevronDown" size={16} strokeWidth={1.5} className="text-gray-300 -rotate-90" />
        </button>
      </div>
    </div>
  );
}
