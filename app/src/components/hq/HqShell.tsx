"use client";

import MainLiveFab from "@/components/shared/MainLiveFab";
import {
  createContext,
  useContext,
  useState,
  useRef,
  useEffect,
  type ReactNode,
} from "react";
import Link from "next/link";
import { X } from "lucide-react";
import { usePathname } from "next/navigation";
import { useSession, signOut } from "next-auth/react";
import type { SiteConfig, Design } from "@/lib/hq/config";
import type { FooterSettings } from "@/lib/settings";
import "./hq.css";
import "./klivebox-brand.css";
import "./brand-theme.css";
import "./official-brand.css";
import FooterPopover from "./FooterPopover";
import { useFeatureFlags } from "@/components/shared/FeatureFlagsProvider";
import BrandLogo from "@/components/shared/BrandLogo";

const SiteContext = createContext<SiteConfig | null>(null);
export function useHq() {
  const value = useContext(SiteContext);
  if (!value) throw new Error("본사 사이트 설정이 필요합니다.");
  return value;
}
export function BrandMark({
  home = false,
  design,
  tone,
}: {
  tone?: "dark" | "light";
  home?: boolean;
  design?: Design;
}) {
  return (
    <Link className="klivebox-wordmark" data-tone={tone ?? "light"} href="/" aria-label="K 라이브 박스 홈">
      <BrandLogo variant={tone ?? "light"} className="h-8 w-auto" />
    </Link>
  );
}
function dashboard(role?: string) {
  const paths: Record<string, string> = {
    SUPER_ADMIN: "/admin",
    SELLER: "/seller",
    BRAND_ADMIN: "/brand",
    MIDDLE_ADMIN: "/middle",
    NODE: "/node",
    BUYER: "/my",
  };
  return paths[role ?? ""] ?? "/my";
}
// 2026-11-23: 라이브·라이브 셀러 메뉴를 폐쇄몰(K 브랜드몰)에서 K 라이브 박스로 옮김. 관리자가 저장한 메뉴에 없어도 항상 붙인다.
// 2026-11-24: '브랜드 상품'은 K 라이브 박스 안의 라이브 커머스 상품(/products) 그대로 — K 브랜드몰로 넘기지 않는다.
const LIVE_MENUS = [
  { label: "라이브", href: "/live", enabled: true },
  { label: "라이브 셀러", href: "/sellers", enabled: true },
];
// 2026-12-07 관리자 기능 설정('라이브', '라이브 셀러 탐색')이 꺼져 있으면 메뉴에서도 뺀다 — 꺼진 페이지(찾는 페이지가 없어요)로 보내지 않게.
function withLiveMenus<T extends { label: string; href: string; enabled: boolean }>(
  items: T[],
  flags: { liveCommerce: boolean; seller: boolean },
): T[] {
  const off = (href: string) => (href === "/live" && !flags.liveCommerce) || (href === "/sellers" && !flags.seller);
  const mapped = items
    .map((item) => (item.href === "/mall/products" ? { ...item, href: "/products" } : item))
    .filter((item) => !off(item.href));
  const missing = LIVE_MENUS.filter((m) => !off(m.href) && !mapped.some((i) => i.href === m.href)) as T[];
  if (!missing.length) return mapped;
  // 상품 메뉴 바로 뒤에 넣는다(없으면 맨 앞)
  const at = mapped.findIndex((i) => i.href === "/products");
  return at < 0 ? [...missing, ...mapped] : [...mapped.slice(0, at + 1), ...missing, ...mapped.slice(at + 1)];
}
function Header({
  home,
  brandMark,
  design,
}: {
  home: boolean;
  brandMark?: ReactNode;
  design: Design;
}) {
  const { data: session } = useSession();
  const pathname = usePathname();
  const dialog = useRef<HTMLDialogElement>(null);
  const [open, setOpen] = useState(false);
  const flags = useFeatureFlags();
  const menu = withLiveMenus(
    useHq().navigation.items.filter((item) => item.enabled),
    flags,
  );
  useEffect(() => {
    window.dispatchEvent(new CustomEvent("hq-menu", { detail: open }));
    return () => {
      window.dispatchEvent(new CustomEvent("hq-menu", { detail: false }));
    };
  }, [open]);
  useEffect(() => {
    dialog.current?.close();
    setOpen(false);
  }, [pathname]);
  // 2026-12-02 에이전시 계정(구매 회원 역할 + 에이전시 연결)의 [대시보드]는 에이전시 화면으로
  const role = session?.user?.role;
  const [isAgency, setIsAgency] = useState(false);
  useEffect(() => {
    if (role !== "BUYER") {
      setIsAgency(false);
      return;
    }
    let alive = true;
    fetch("/api/agency/me", { cache: "no-store" })
      .then((r) => (r.ok ? r.json() : null))
      .then((d) => alive && setIsAgency(Boolean(d?.isAgency)))
      .catch(() => {});
    return () => {
      alive = false;
    };
  }, [role]);
  const account = session?.user ? (
    <>
      {/* 2026-12-02 구매 회원은 [마이페이지], 셀러·파트너·에이전시·관리자는 [대시보드] */}
      <Link href={isAgency ? "/agency" : dashboard(session.user.role)}>
        {session.user.role === "BUYER" && !isAgency ? "마이페이지" : "대시보드"}
      </Link>
      <button type="button" onClick={() => signOut({ callbackUrl: "/" })}>
        로그아웃
      </button>
    </>
  ) : (
    <>
      <Link href={`/auth/login?design=${design}`}>로그인</Link>
      <Link className="button primary compact" href="/partners/seller">
        셀러 가입
      </Link>
    </>
  );
  return (
    <>
      <header className="header">
        {brandMark ?? <BrandMark home={home} design={design} />}
        <nav className="desktop-nav" aria-label="주 메뉴">
          {menu.map((item, index) => (
            <Link
              key={index}
              href={item.href}
              aria-current={
                !item.href.includes("#") && pathname === item.href
                  ? "page"
                  : undefined
              }
            >
              {item.label}
            </Link>
          ))}
        </nav>
        <div className="desktop-account">{account}</div>
        <button
          type="button"
          className="menu-toggle"
          aria-label="메뉴 열기"
          aria-haspopup="dialog"
          aria-expanded={open}
          aria-controls="hq-menu"
          onClick={() => {
            dialog.current?.showModal();
            setOpen(true);
          }}
        >
          <i />
          <i />
        </button>
      </header>
      <dialog
        id="hq-menu"
        ref={dialog}
        className="dialog"
        data-mode="menu"
        aria-labelledby="hq-menu-title"
        onClose={() => setOpen(false)}
        onClick={(event) => {
          if (event.target === event.currentTarget) {
            const r = event.currentTarget.getBoundingClientRect();
            if (
              event.clientX < r.left ||
              event.clientX > r.right ||
              event.clientY < r.top ||
              event.clientY > r.bottom
            )
              dialog.current?.close();
          }
        }}
      >
        <form method="dialog">
          <button className="dialog-close" aria-label="닫기">
            <X size={18} strokeWidth={2} aria-hidden="true" />
          </button>
        </form>
        <h2 id="hq-menu-title">메뉴</h2>
        <nav className="dialog-menu" aria-label="모바일 메뉴">
          <div className="menu-pages">
            <Link
              href="/"
              aria-current={pathname === "/" ? "page" : undefined}
              onClick={() => {
                dialog.current?.close();
                setOpen(false);
              }}
            >
              홈
            </Link>
            {menu.map((item, index) => (
              <Link
                key={index}
                href={item.href}
                aria-current={
                  !item.href.includes("#") && pathname === item.href
                    ? "page"
                    : undefined
                }
                onClick={() => {
                  dialog.current?.close();
                  setOpen(false);
                }}
              >
                {item.label}
              </Link>
            ))}
          </div>
          <div className="menu-account">{account}</div>
        </nav>
      </dialog>
    </>
  );
}
export function SiteFooter({
  business,
  compact = false,
}: {
  business: FooterSettings;
  compact?: boolean;
}) {
  const config = useHq();
  return <FooterPopover business={business} config={config.footer} />;
}
export default function HqShell({
  config,
  business,
  children,
  home = false,
  design,
  brandMark,
  hideLiveFab = false,
  hideFooter = false,
}: {
  config: SiteConfig;
  business: FooterSettings;
  children: React.ReactNode;
  home?: boolean;
  design?: Design;
  brandMark?: ReactNode;
  /** 2026-12-02 구매 회원 마이페이지 등 떠 있는 [라이브] 버튼을 두지 않는 화면 */
  hideLiveFab?: boolean;
  hideFooter?: boolean;
}) {

  return (
    <SiteContext.Provider value={config}>
      <div
        className={`hq-site ${home ? "hq-home" : "hq-sub"}`}
        data-concept={design ?? config.design}
        data-brand="hq"
      >
        <Header
          home={home}
          brandMark={brandMark}
          design={design ?? config.design}
        />
        {children}
        {!home && !hideFooter && <SiteFooter business={business} />}
        {/* 메인(home)은 시작 버튼 줄 안에 [라이브] 버튼이 있어 떠 있는 버튼을 두지 않는다 */}
        {!home && !hideLiveFab && <MainLiveFab />}
      </div>
    </SiteContext.Provider>
  );
}
