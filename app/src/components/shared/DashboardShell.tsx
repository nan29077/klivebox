import Link from "next/link";
import BrandLogo from "@/components/shared/BrandLogo";
import MallLogo from "@/components/mall/MallLogo";
import { Icon } from "@/components/shared/Icon";
import LogoutButton from "@/components/shared/LogoutButton";
import MobileSidebar from "@/components/shared/MobileSidebar";
import NotificationBell from "@/components/shared/NotificationBell";
import SidebarNavLinks, { type NavItem } from "@/components/shared/SidebarNavLinks";

export default function DashboardShell({
  items,
  role,
  user,
  home,
  children,
}: {
  items: NavItem[];
  role: { label: string; labelEn: string; color: string; gradient: string };
  user: { name?: string | null; email?: string | null; avatar?: string | null };
  home?: { href: string; label: string };
  children: React.ReactNode;
}) {
  const nameInitial = user.name?.charAt(0) || "U";
  return (
    <>
      <aside
        className="print:hidden fixed left-0 top-0 h-screen w-[260px] bg-white border-r border-gray-100/80 hidden lg:flex flex-col z-40"
        style={{ height: "100dvh" }}
      >
        <div className="flex-none px-5 py-4 border-b border-gray-100/80 flex items-start justify-between">
          <Link href={home?.href ?? "/"} className="flex flex-col items-start gap-0.5">
            {home ? <MallLogo className="h-8 w-auto object-contain" /> : <BrandLogo seasonal className="h-8 w-auto object-contain" />}
            <p className="text-[9px] text-gray-400 tracking-wide pl-0.5">{role.labelEn}</p>
          </Link>
          <NotificationBell size={20} className="text-gray-500" buttonClassName="p-1.5 -mr-1.5" align="left" />
        </div>

        <div className="flex-none px-4 py-3.5 border-b border-gray-100/80">
          <div className="flex items-center gap-3">
            {user.avatar ? (
              <img
                src={user.avatar}
                alt={user.name || "프로필"}
                className="w-9 h-9 rounded-lg object-cover shadow-sm"
                referrerPolicy="no-referrer"
              />
            ) : (
              <div className={`w-9 h-9 rounded-lg bg-gradient-to-br ${role.gradient} flex items-center justify-center text-white text-sm font-bold shadow-sm`}>
                {nameInitial}
              </div>
            )}
            <div className="flex-1 min-w-0">
              <p className="text-[13px] font-semibold text-gray-900 truncate">{user.name}</p>
              {user.email ? <p className="text-[10px] text-gray-400 truncate">{user.email}</p> : null}
            </div>
          </div>
        </div>

        <SidebarNavLinks items={items} />

        <div
          className="flex-none p-3 border-t border-gray-100/80 space-y-0.5"
          style={{ paddingBottom: "max(0.75rem, env(safe-area-inset-bottom))" }}
        >
          <Link
            href={home?.href ?? "/?main=1"}
            className="flex items-center gap-3 px-3 py-2 text-[13px] text-gray-400 hover:text-gray-700 rounded-lg hover:bg-gray-50 transition-colors"
          >
            <Icon name="Home" size={16} strokeWidth={1.5} />
            {home?.label ?? "메인으로"}
          </Link>
          <LogoutButton variant="sidebar" redirectTo={home ? "/mall" : "/"} />
        </div>
      </aside>

      <div className="print:hidden">
        <MobileSidebar items={items} roleConfig={role} user={{ ...user, nameInitial }} home={home} />
      </div>

      <main className="lg:ml-[260px] print:ml-0 min-h-screen p-4 sm:p-6 lg:p-8 print:p-0">
        {children}
      </main>
    </>
  );
}
