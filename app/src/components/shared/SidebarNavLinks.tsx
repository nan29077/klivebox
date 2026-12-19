"use client";

import Link from "next/link";
import { activeSidebarHref } from "./activeSidebarHref";
import { usePathname, useSearchParams } from "next/navigation";
import { Icon } from "@/components/shared/Icon";

export interface NavItem {
  href: string;
  iconName: string;
  label: string;
  group?: string;
  // 메뉴 옆 숫자 배지 (예: 문의 관리 > 가입 상담 신규 건수). 0/없으면 표시 안 함
  badge?: number;
  // 실제 이동 주소(쿼리 포함). 없으면 href. 활성 표시는 href 기준
  linkHref?: string;
}

export default function SidebarNavLinks({
  items,
  mobile = false,
  onNavigate,
}: {
  items: NavItem[];
  mobile?: boolean;
  onNavigate?: () => void;
}) {
  const pathname = usePathname() ?? "";
  const search = useSearchParams();
  const selected = activeSidebarHref(items, pathname, search);
  const groups: { name: string; items: NavItem[] }[] = [];
  items.forEach((item) => {
    const groupName = item.group || "";
    const existing = groups.find((g) => g.name === groupName);
    if (existing) {
      existing.items.push(item);
    } else {
      groups.push({ name: groupName, items: [item] });
    }
  });

  return (
    <nav
      aria-label="관리자 메뉴"
      className="min-h-0 flex-1 overflow-y-auto px-3 py-3"
    >
      {groups.map((group, index) => (
        <section
          key={group.name}
          aria-label={group.name || undefined}
          className={index ? "mt-4" : undefined}
        >
          {group.name && (
            <h2 className="mb-1.5 px-3 text-[11px] font-bold text-gray-500">
              {group.name}
            </h2>
          )}
          <div className={group.name ? "space-y-0.5 pl-2" : "space-y-0.5"}>
            {group.items.map((item) => {
              const isActive = item.href === selected;

              return (
                <Link
                  key={item.href}
                  href={item.linkHref || item.href}
                  aria-current={isActive ? "page" : undefined}
                  onClick={onNavigate}
                  className={`flex items-center gap-2.5 rounded-lg px-3 py-2 text-sm leading-5 transition-colors ${
                    isActive
                      ? `bg-brand-600 text-white font-bold tone-on${mobile ? "" : " shadow-sm"}`
                      : mobile
                        ? "text-gray-600 hover:bg-gray-50 hover:text-gray-800"
                        : "text-gray-600 hover:bg-brand-50 hover:text-brand-700"
                  }`}
                >
                  <Icon
                    name={item.iconName}
                    size={16}
                    className={isActive ? "shrink-0" : "shrink-0 opacity-60"}
                  />
                  {item.label}
                  {!!item.badge && item.badge > 0 && (
                    <NavBadge count={item.badge} />
                  )}
                </Link>
              );
            })}
          </div>
        </section>
      ))}
    </nav>
  );
}

function NavBadge({ count }: { count: number }) {
  return (
    <span
      className="ml-auto min-w-5 rounded-full bg-red-700 px-1.5 text-center text-[11px] font-bold leading-5 tabular-nums text-[#fff]"
      aria-label={`신규 ${count}건`}
    >
      {count > 99 ? "99+" : count}
    </span>
  );
}
