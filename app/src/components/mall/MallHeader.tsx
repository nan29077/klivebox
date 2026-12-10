"use client";
import NotificationBell from "@/components/shared/NotificationBell";
import Link from "next/link";
import MallLogoutButton from "./MallLogoutButton";
import { usePathname, useRouter, useSearchParams } from "next/navigation";
import { useEffect, useRef, useState } from "react";
import {
  ChevronRight,
  Gift,
  Home,
  LayoutGrid,
  LockKeyhole,
  Menu,
  Clapperboard,
  Search,
  ShoppingBag,
  UserRound,
  X,
} from "lucide-react";
import MallLogo from "@/components/mall/MallLogo";
import MallCategoryIcon from "./MallCategoryIcon";
import "./mall-nav-2row.css";
import { useMallCart } from "@/lib/mall/cart";
import type { MallCategoryView } from "@/lib/mall/types";

export default function MallHeader({
  categories,
  loggedIn,
  memberLabel,
  discountRate,
  demo,
  captain = false,
}: {
  categories: MallCategoryView[];
  loggedIn: boolean;
  memberLabel: string | null;
  discountRate: number;
  demo: boolean;
  /** 캡틴(셀러) 계정이면 마이페이지 → 관리자 대시보드 */
  captain?: boolean;
}) {
  const myHref = captain ? "/seller/mall" : "/mall/my";
  const { count } = useMallCart();
  const router = useRouter(),
    pathname = usePathname(),
    sp = useSearchParams();
  const [q, setQ] = useState(sp?.get("q") ?? "");
  const dialog = useRef<HTMLDialogElement>(null);
  const roots = categories.filter((c) => !c.parentId);
  // 폐쇄몰 계정 표시는 몰 로그인·가입 화면에서만 붙인다(2026-11-24).
  // 예전에는 표시가 없는 로그인 계정이 몰을 둘러보기만 해도 여기서 '몰에서 로그인'으로 표시해, 본 사이트에서 로그인한
  // 관리자 화면에 몰 로고·몰 바로가기가 보였다 → 둘러보기로는 표시하지 않는다(표시가 없으면 관리 화면이 계정 유형으로 정함).
  useEffect(() => {
    dialog.current?.close();
    setQ(sp?.get("q") ?? "");
  }, [pathname, sp]);
  const openCategories = () => {
    const drawer = dialog.current;
    if (!drawer) return;
    drawer.showModal();
    drawer.querySelector<HTMLElement>("#mall-category-title")?.focus({
      preventScroll: true,
    });
  };
  const nav = [
    { label: "홈", href: "/mall", active: pathname === "/mall" },
    {
      label: "전체 상품",
      href: "/mall/products",
      active: pathname === "/mall/products" && !sp?.get("sort"),
    },
    {
      label: "에디터 추천",
      href: "/mall/editors",
      active: pathname === "/mall/editors",
    },
    {
      label: "브랜드 셀렉션",
      href: "/mall/brands",
      active: pathname?.startsWith("/mall/brands") ?? false,
    },
    {
      label: "숏폼",
      href: "/mall/shorts",
      active: pathname === "/mall/shorts",
    },
    {
      label: "크루 혜택",
      href: "/mall/join",
      active: pathname === "/mall/join",
    },
    // 라이브·라이브 셀러 메뉴는 2026-11-23 본 사이트(K 라이브 박스)로 옮겼다
  ];
  return (
    <>
      <a className="mall-skip" href="#mall-main">
        본문 바로가기
      </a>
      <header className="mall-header">
        {demo && (
          <div className="mall-preview">
            PREVIEW · 실제 브랜드 상품으로 구성한 미리보기입니다. 가격·혜택은
            예시입니다.
          </div>
        )}
        <div className="mall-container mall-header-top">
          <span>
            <LockKeyhole size={12} /> K 브랜드몰 크루를 위한 프라이빗
            셀렉트숍
          </span>
          <div>
            <Link
              href={loggedIn ? myHref : "/mall/login?callbackUrl=/mall"}
            >
              {loggedIn ? "마이페이지" : "로그인"}
            </Link>
            <Link href="/mall/join">초대 코드 등록</Link>
            <Link href="/mall/my?tab=cs">고객센터</Link>
            {loggedIn && <MallLogoutButton className="mall-header-logout">로그아웃</MallLogoutButton>}
          </div>
        </div>
        <div className="mall-container mall-header-main">
          <button
            type="button"
            className="mall-mobile-toggle"
            onClick={openCategories}
            aria-label="카테고리 열기"
          >
            <Menu />
          </button>
          <Link
            href="/mall"
            className="mall-logo"
            aria-label="K 브랜드몰 홈"
          >
            <MallLogo className="w-auto" />
            <span>
              MEMBERS
              <br />
              SELECT SHOP
            </span>
          </Link>
          <form
            role="search"
            className="mall-search"
            onSubmit={(e) => {
              e.preventDefault();
              router.push(
                q.trim()
                  ? "/mall/products?q=" + encodeURIComponent(q.trim())
                  : "/mall/products",
              );
            }}
          >
            <input
              aria-label="상품 검색"
              value={q}
              onChange={(e) => setQ(e.target.value)}
              placeholder="오늘의 일상에 필요한 좋은 선택"
              maxLength={50}
            />
            <button aria-label="검색" type="submit">
              <Search />
            </button>
          </form>
          <div className="mall-header-actions">
            <Link
              href="/mall/products?focus=search"
              className="mall-mobile-search"
              aria-label="상품 검색"
            >
              <Search />
            </Link>
            <Link href="/mall/join" className="mall-benefit-action">
              <Gift />
              <span>크루 혜택</span>
            </Link>
            <Link
              href={loggedIn ? myHref : "/mall/login?callbackUrl=/mall/my"}
              aria-label="마이페이지"
            >
              <UserRound />
              <span>마이페이지</span>
            </Link>
            <Link
              href="/mall/cart"
              aria-label={"장바구니" + (count ? " " + count + "개" : "")}
            >
              <ShoppingBag />
              <span>장바구니</span>
              {count > 0 && (
                <b className="mall-cart-count">{count > 99 ? "99+" : count}</b>
              )}
            </Link>
            {loggedIn && <NotificationBell allHref="/mall/notifications" buttonClassName="p-1" className="text-gray-700" />}
          </div>
        </div>
        <nav className="mall-container mall-nav mall-nav-2row" aria-label="몰 주 메뉴">
          {nav.map((n) => (
            <Link
              key={n.label}
              href={n.href}
              className={n.active ? "active" : ""}
              aria-current={n.active ? "page" : undefined}
            >
              {n.label}
            </Link>
          ))}
          <Link href="/mall/join" className="mall-nav-member">
            <LockKeyhole />
            {memberLabel
              ? memberLabel +
                (discountRate > 0 ? " · " + discountRate + "% 회원가" : "")
              : "크루만의 특별한 쇼핑"}
          </Link>
        </nav>
        {/* 두 번째 줄: 카테고리 바로가기(PC) — 모바일은 메뉴 6개를 3칸 × 2줄로 보여 주고 카테고리는 왼쪽 위 메뉴에 있다 */}
        {roots.length > 0 && (
          <nav className="mall-container mall-nav-cats" aria-label="카테고리 바로가기">
            {roots.slice(0, 10).map((c) => {
              const on = pathname === "/mall/products" && sp?.get("cat") === c.id;
              return (
                <Link key={c.id} href={"/mall/products?cat=" + c.id} className={on ? "active" : ""} aria-current={on ? "page" : undefined}>
                  {c.name}
                </Link>
              );
            })}
          </nav>
        )}
      </header>
      <dialog
        className="mall-drawer"
        ref={dialog}
        aria-labelledby="mall-category-title"
        onClick={(e) => {
          if (e.target !== e.currentTarget) return;
          const r = e.currentTarget.getBoundingClientRect();
          if (
            e.clientX < r.left ||
            e.clientX > r.right ||
            e.clientY < r.top ||
            e.clientY > r.bottom
          )
            dialog.current?.close();
        }}
      >
        <div className="mall-drawer-top">
          <h2 id="mall-category-title" tabIndex={-1}>
            전체 카테고리
          </h2>
          <button
            type="button"
            onClick={() => dialog.current?.close()}
            aria-label="카테고리 닫기"
          >
            <X />
          </button>
        </div>
        <div className="mall-drawer-welcome">
          <p>
            {memberLabel
              ? memberLabel + "님, 반가워요."
              : "좋은 취향을 나누는 크루의 쇼핑 공간"}
            <br />
            나만의 회원 혜택을 만나보세요.
          </p>
          <Link
            href="/mall/join"
            onClick={() => dialog.current?.close()}
            className="mall-btn"
          >
            {memberLabel ? "내 혜택 확인" : "초대 코드 등록하기"}
          </Link>
        </div>
        <Link
          className="mall-drawer-item"
          href="/mall/products"
          onClick={() => dialog.current?.close()}
        >
          <LayoutGrid size={22} />
          <span>전체 상품</span>
          <ChevronRight />
        </Link>
        {roots.map((c) => (
          <div key={c.id}>
            <Link
              className="mall-drawer-item"
              href={"/mall/products?cat=" + c.id}
              onClick={() => dialog.current?.close()}
            >
              <MallCategoryIcon category={c} />
              <span>{c.name}</span>
              <ChevronRight />
            </Link>
            {categories.some((k) => k.parentId === c.id) && (
              <div className="mall-drawer-sub">
                {categories
                  .filter((k) => k.parentId === c.id)
                  .map((k) => (
                    <Link
                      key={k.id}
                      href={"/mall/products?cat=" + k.id}
                      onClick={() => dialog.current?.close()}
                    >
                      {k.name}
                    </Link>
                  ))}
              </div>
            )}
          </div>
        ))}
      </dialog>
      {!/^\/mall\/products\/[^/]+$/.test(pathname ?? "") &&
        pathname !== "/mall/checkout" && (
          <nav className="mall-mobile-nav" aria-label="몰 하단 메뉴">
            <Link href="/mall" className={pathname === "/mall" ? "active" : ""}>
              <Home />
              <span>홈</span>
            </Link>
            {/* 하단 메뉴: 홈 · 전체 상품 · 숏폼 · 크루 혜택 · 마이 (2026-11-23 라이브 메뉴는 본 사이트로 이동)
                (카테고리는 왼쪽 위 메뉴 버튼, 장바구니는 오른쪽 위 아이콘에 있다) */}
            <Link
              href="/mall/products"
              className={pathname === "/mall/products" ? "active" : ""}
            >
              <LayoutGrid />
              <span>전체 상품</span>
            </Link>
            <Link
              href="/mall/shorts"
              className={pathname === "/mall/shorts" ? "active" : ""}
            >
              <Clapperboard />
              <span>숏폼</span>
            </Link>
            <Link
              href="/mall/join"
              className={pathname === "/mall/join" ? "active" : ""}
            >
              <Gift />
              <span>크루 혜택</span>
            </Link>
            <Link
              href={myHref}
              className={pathname?.startsWith("/mall/my") ? "active" : ""}
            >
              <UserRound />
              <span>마이</span>
            </Link>
          </nav>
        )}
    </>
  );
}
