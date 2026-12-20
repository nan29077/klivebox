"use client";

import { Icon } from "@/components/shared/Icon";
import Link from "next/link";
import { useEffect, useState } from "react";
import { usePathname, useRouter } from "next/navigation";
import { useSession, signOut } from "next-auth/react";
import { cn } from "@/lib/utils";
import { useShopChrome } from "@/components/shared/ShopChromeProvider";
import { SHOP_SALES_MODE, normalizeShopSalesMode } from "@/lib/shopSalesMode";

// 셀러샵 전용 하단 네비.
// - 공통 하단 네비(MobileNav)는 셀러샵에서 숨기고, 구매회원에게 필요한 기능만 노출.
// - ★ 모든 항목이 /shop/{slug}/... 안을 가리켜야 한다.
//   예전에는 장바구니·주문내역·내정보가 메인 사이트(/cart, /my/orders, /my)로 나가서
//   구매자가 셀러샵 밖으로 완전히 빠져나갔다. 셀러샵은 그 셀러만의 공간이어야 한다.
export default function SellerShopBottomNav({
  sellerSlug,
  mode,
  orderFormVisible,
}: {
  sellerSlug: string;
  /**
   * 셀러샵 판매 방식. 페이지가 알고 있으면 넘겨 준다.
   * 넘기지 않으면 셀러샵 쿠키(ShopContextSync 가 저장)에 기억된 값을, 그것도 없으면 "둘 다" 를 쓴다.
   */
  mode?: string;
  orderFormVisible?: boolean;
}) {
  const pathname = usePathname() ?? "";
  const router = useRouter();
  const { data: session } = useSession();
  const shopPath = `/shop/${encodeURIComponent(sellerSlug)}`;

  // 금액이 확정됐는데 아직 입금·결제하지 않은 주문서 건수.
  // 셀러가 금액을 정한 걸 구매자가 못 보고 지나치는 일이 많아 숫자로 알린다.
  const [todo, setTodo] = useState(0);
  useEffect(() => {
    if (!session) {
      setTodo(0);
      return;
    }
    let alive = true;
    fetch(`/api/my/shop-orders/pending?slug=${encodeURIComponent(sellerSlug)}`, { cache: "no-store" })
      .then((r) => (r.ok ? r.json() : null))
      .then((d) => {
        if (alive && d) setTodo(Number(d.count) || 0);
      })
      .catch(() => {});
    return () => {
      alive = false;
    };
  }, [session, pathname, sellerSlug]);
  const loginPath = `/auth/login?callbackUrl=${encodeURIComponent(shopPath)}`;

  // "주문서로 받기" 셀러샵은 홈이 곧 주문서이고 장바구니가 없다.
  const { shop: chromeShop } = useShopChrome();
  const currentShop = chromeShop?.slug === sellerSlug ? chromeShop : null;
  const effectiveMode = normalizeShopSalesMode(mode ?? currentShop?.mode);
  const orderOnly = effectiveMode === SHOP_SALES_MODE.ORDER_FORM;
  const orderFormHome = orderOnly && (orderFormVisible ?? currentShop?.orderFormVisible ?? true);

  const allItems = [
    {
      href: `/shop/${sellerSlug}`,
      icon: orderFormHome ? "File" : "Home",
      label: orderFormHome ? "주문서" : "홈",
      active: pathname === `/shop/${sellerSlug}`,
      key: "home",
    },
    {
      key: "cart",
      href: `${shopPath}/cart`,
      icon: "Cart",
      label: "장바구니",
      active: pathname === `/shop/${sellerSlug}/cart`,
      requiresAuth: true,
    },
    {
      key: "orders",
      href: `${shopPath}/orders`,
      icon: "OrderHistory",
      label: "주문내역",
      active: pathname.startsWith(`/shop/${sellerSlug}/orders`),
      requiresAuth: true,
      badge: todo,
    },
    {
      key: "my",
      href: `${shopPath}/my`,
      icon: "MyPage",
      label: "내정보",
      active: pathname === `/shop/${sellerSlug}/my`,
      requiresAuth: true,
    },
  ];
  const items = orderOnly ? allItems.filter((item) => item.key !== "cart") : allItems;

  const handleLogout = async () => {
    await signOut({ redirect: false });
    window.location.href = shopPath;
  };

  return (
    <>
      {/* 모바일 하단 네비 (md 미만) */}
      <nav
        className="md:hidden fixed bottom-0 left-1/2 -translate-x-1/2 z-[60] bg-white border-t border-gray-100 w-full max-w-[var(--app-w)]"
        style={{
          paddingBottom: "env(safe-area-inset-bottom, 0px)",
          WebkitTransform: "translateX(-50%) translateZ(0)",
        }}
      >
        <div className="flex items-center justify-around h-16 px-1">
          {items.map((item) => (
            <Link
              key={item.label}
              href={item.href}
              prefetch={true}
              onClick={(e) => {
                if (item.requiresAuth && !session) {
                  e.preventDefault();
                  router.push(loginPath);
                }
              }}
              className={cn(
                "relative flex flex-col items-center justify-center gap-1 flex-1 py-1 min-h-[56px]",
                "touch-manipulation select-none active:scale-95 transition-transform duration-75",
                item.active ? "text-brand-800" : "text-gray-600",
              )}
              aria-current={item.active ? "page" : undefined}
              style={{ WebkitTapHighlightColor: "transparent" }}
            >
              <span className="brand-icon-tab relative">
                <Icon name={item.icon} size={20} />
                {item.badge ? (
                  <span className="absolute -top-1 -right-1.5 min-w-[16px] h-4 px-1 rounded-full bg-brand-500 text-white text-[10px] font-extrabold flex items-center justify-center">
                    {item.badge > 99 ? "99+" : item.badge}
                  </span>
                ) : null}
              </span>
              <span
                className={cn(
                  "text-[12px] leading-tight",
                  item.active ? "font-semibold" : "font-normal",
                )}
              >
                {item.label}
              </span>
            </Link>
          ))}
        </div>
      </nav>

      {/* PC 우측 세로 고정 네비 (md+) — 앱 컨테이너 오른쪽 끝 calc(50% + var(--app-half)) 바로 옆 */}
      <nav
        className="hidden md:flex fixed top-1/2 -translate-y-1/2 z-[60] flex-col items-center gap-1 py-4 px-2 bg-white/90 backdrop-blur-sm border border-brand-100 rounded-2xl shadow-md"
        style={{ left: "calc(50% + var(--app-half) + 8px)" }}
      >
        {items.map((item) => (
          <Link
            key={item.label}
            href={item.href}
            prefetch={true}
            title={item.label}
            onClick={(e) => {
              if (item.requiresAuth && !session) {
                e.preventDefault();
                router.push(loginPath);
              }
            }}
            className={cn(
              "flex flex-col items-center justify-center gap-1 w-14 h-14 rounded-xl transition-colors",
              item.active
                ? "bg-brand-50 text-brand-800"
                : "text-gray-600 hover:bg-brand-50 hover:text-brand-800",
            )}
          >
            <span className="relative">
              <Icon name={item.icon} size={24} />
              {item.badge ? (
                <span className="absolute -top-1 -right-1.5 min-w-[15px] h-[15px] px-1 rounded-full bg-brand-500 text-white text-[9.5px] font-extrabold flex items-center justify-center">
                  {item.badge > 99 ? "99+" : item.badge}
                </span>
              ) : null}
            </span>
            <span className="text-[11px] leading-tight font-medium">
              {item.label}
            </span>
          </Link>
        ))}

        <div className="w-6 h-px bg-brand-100 my-1" />

        {session ? (
          <button
            onClick={handleLogout}
            title="로그아웃"
            className="flex flex-col items-center justify-center gap-1 w-14 h-14 rounded-xl text-gray-600 hover:bg-red-50 hover:text-red-700 transition-colors"
          >
            <Icon name="Logout" size={24} strokeWidth={1.5} />
            <span className="text-[11px] leading-tight font-medium">
              로그아웃
            </span>
          </button>
        ) : (
          <Link
            href={loginPath}
            title="로그인"
            className="flex flex-col items-center justify-center gap-1 w-14 h-14 rounded-xl text-gray-600 hover:bg-brand-50 hover:text-brand-600 transition-colors"
          >
            <Icon name="Login" size={24} strokeWidth={1.5} />
            <span className="text-[11px] leading-tight font-medium">
              로그인
            </span>
          </Link>
        )}
      </nav>
    </>
  );
}
