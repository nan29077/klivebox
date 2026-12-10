"use client";

import { Icon } from "@/components/shared/Icon";
import { signOut } from "next-auth/react";

/**
 * 셀러샵 안에서 쓰는 로그아웃 버튼.
 *
 * 메인 마이페이지의 로그아웃은 메인 홈("/")으로 보낸다. 셀러샵에서 그걸 쓰면
 * 구매자가 셀러샵 밖으로 튕겨 나가므로, 로그아웃 후에도 같은 셀러샵으로 돌아온다.
 */
export default function ShopLogoutButton({ sellerSlug }: { sellerSlug: string }) {
  const handleLogout = async () => {
    try {
      await signOut({ redirect: false });
    } catch {
      // 실패해도 셀러샵으로 돌려보낸다
    }
    window.location.href = `/shop/${encodeURIComponent(sellerSlug)}`;
  };

  return (
    <button
      onClick={handleLogout}
      className="w-full flex items-center gap-3 px-4 py-3.5 hover:bg-red-50 transition-colors text-left"
    >
      <Icon name="Logout" size={18} strokeWidth={1.5} className="text-red-400" />
      <span className="text-sm text-red-500 flex-1">로그아웃</span>
      <Icon name="ChevronDown" size={16} strokeWidth={1.5} className="text-gray-300 -rotate-90" />
    </button>
  );
}
