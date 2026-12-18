"use client";

import BrandLogo from "@/components/shared/BrandLogo";
import MallLogo from "@/components/mall/MallLogo";


import { Icon } from '@/components/shared/Icon';
import { useState, useEffect, useRef, useId } from "react";
import Link from "next/link";
import SidebarNavLinks, { type NavItem } from "./SidebarNavLinks";
import { usePathname } from "next/navigation";
import {Menu, X} from 'lucide-react';
import LogoutButton from "@/components/shared/LogoutButton";
import SafeImage from "@/components/shared/SafeImage";
import NotificationBell from "@/components/shared/NotificationBell";

interface MobileSidebarProps {
  items: NavItem[];
  roleConfig: { label: string; color: string };
  user: { name?: string | null; email?: string | null; nameInitial: string; avatar?: string | null };
  /** 폐쇄몰 계정: 메인 대신 폐쇄몰로 돌아가고, 로그아웃해도 폐쇄몰에 머문다 */
  home?: { href: string; label: string };
}

export default function MobileSidebar({ items, roleConfig, user, home }: MobileSidebarProps) {
  const homeHref = home?.href ?? "/?main=1";
  const homeLabel = home?.label ?? "메인으로";
  const [open, setOpen] = useState(false);
  const dialog = useRef<HTMLDialogElement>(null);
  const trigger = useRef<HTMLButtonElement>(null);
  const dialogId = useId();
  const pathname = usePathname() ?? "";

  useEffect(() => { setOpen(false); }, [pathname]);

  // 메뉴가 열려 있는 동안만 배경 스크롤을 잠근다.
  // ★ 이전 값을 기억했다가 되돌린다. 무조건 "" 로 지우면 모달이 열려 있는 상태에서
  //   메뉴를 닫았을 때 모달 뒤 배경이 같이 스크롤된다.
  useEffect(() => {
    if (!open || !dialog.current) return;
    const panel = dialog.current;
    panel.showModal();
    const prev = document.body.style.overflow;
    document.body.style.overflow = "hidden";
    const wide = window.matchMedia("(min-width: 1024px)");
    const closeOnDesktop = () => { if (wide.matches) setOpen(false); };
    wide.addEventListener("change", closeOnDesktop);
    return () => {
      wide.removeEventListener("change", closeOnDesktop);
      document.body.style.overflow = prev;
      panel.close();
      trigger.current?.focus();
    };
  }, [open]);

  return (
    <>
      {/* Mobile Top Bar */}
      <div className="lg:hidden sticky top-0 z-40 bg-white/95 backdrop-blur-sm border-b border-gray-100">
        <div className="flex items-center justify-between px-4 py-2.5">
          <div className="flex min-w-0 items-center gap-1 sm:gap-2">
            <button
              ref={trigger}
              aria-haspopup="dialog"
              aria-expanded={open}
              aria-controls={dialogId}
              onClick={() => setOpen(true)}
              className="p-1.5 -ml-1.5 text-gray-600 hover:text-gray-900 hover:bg-gray-100 rounded-lg transition-colors"
              aria-label="메뉴 열기"
            >
              <Menu size={20} strokeWidth={1.5} />
            </button>
            <Link href={home?.href ?? "/"} className="flex min-w-0 items-center">
              {home ? <MallLogo className="h-7 min-w-0 max-w-full w-auto object-contain" /> : <BrandLogo seasonal className="h-7 min-w-0 max-w-full w-auto object-contain" />}
            </Link>
            <span className={`shrink-0 whitespace-nowrap text-[9px] font-bold px-1.5 py-0.5 rounded-full ${roleConfig.color}`}>
              {roleConfig.label}
            </span>
          </div>
          <div className="flex shrink-0 items-center">
            <NotificationBell size={18} className="text-gray-400 hover:text-gray-600" buttonClassName="p-2" />
            <Link href={homeHref} className="p-2 text-gray-400 hover:text-gray-600" aria-label={homeLabel}>
              <Icon name="Home" size={18} strokeWidth={1.5} />
            </Link>
          </div>
        </div>
      </div>

      <dialog
        id={dialogId}
        ref={dialog}
        aria-label="관리 메뉴"
        onCancel={() => setOpen(false)}
        onClick={event => {
          if (event.target !== event.currentTarget) return;
          const bounds = event.currentTarget.getBoundingClientRect();
          if (event.clientX < bounds.left || event.clientX >= bounds.right || event.clientY < bounds.top || event.clientY >= bounds.bottom) setOpen(false);
        }}
        className="fixed inset-y-0 left-0 right-auto m-0 w-72 max-w-full max-h-none border-0 p-0 bg-white shadow-2xl backdrop:bg-black/40 backdrop:backdrop-blur-sm open:flex open:flex-col"
        style={{ height: "100dvh" }}
      >
        {/* Header */}
        <div className="flex-none flex items-center justify-between p-4 border-b border-gray-100">
          {home ? <MallLogo className="h-7 w-auto object-contain" /> : <BrandLogo seasonal className="h-7 w-auto object-contain" />}
          <button
            onClick={() => setOpen(false)}
            className="p-1.5 text-gray-400 hover:text-gray-600 hover:bg-gray-100 rounded-lg transition-colors"
            aria-label="메뉴 닫기"
          >
            <X size={18} strokeWidth={1.5} />
          </button>
        </div>

        {/* User Info */}
        <div className="flex-none px-4 py-3 border-b border-gray-100">
          <div className="flex items-center gap-3">
            <div className="w-9 h-9 rounded-lg overflow-hidden flex-shrink-0 shadow-sm">
              <SafeImage
                src={user.avatar}
                alt={user.name || "프로필"}
                width={36}
                height={36}
                fallbackText={user.nameInitial}
              />
            </div>
            <div className="flex-1 min-w-0">
              <p className="text-[13px] font-semibold text-gray-900 truncate">{user.name}</p>
              {user.email ? <p className="text-[10px] text-gray-400 truncate">{user.email}</p> : null}
            </div>
          </div>
        </div>

        <SidebarNavLinks items={items} mobile onNavigate={() => setOpen(false)} />

        {/* Bottom */}
        {/* ★ 아이폰 홈 인디케이터(약 34px) 자리를 비워 둔다. 없으면 로그아웃이 가려진다. */}
        <div
          className="flex-none p-3 border-t border-gray-100 space-y-0.5"
          style={{ paddingBottom: "max(0.75rem, env(safe-area-inset-bottom))" }}
        >
          <Link
            href={homeHref}
            onClick={() => setOpen(false)}
            className="flex items-center gap-2.5 px-3 py-2 text-[13px] text-gray-400 hover:text-gray-700 rounded-lg hover:bg-gray-50 transition-colors"
          >
            <Icon name="Home" size={16} strokeWidth={1.5} />
            {homeLabel}
          </Link>
          <LogoutButton variant="sidebar" redirectTo={home ? "/mall" : "/"} />
        </div>
      </dialog>
    </>
  );
}
