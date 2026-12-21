import { Icon } from "@/components/shared/Icon";
import { notFound, redirect } from "next/navigation";
import Link from "next/link";
import { prisma } from "@/lib/prisma";
import { formatPrice } from "@/lib/utils";
import SellerShopBottomNav from "@/components/shared/SellerShopBottomNav";
import SellerShopHeader from "@/components/shared/SellerShopHeader";
import { getShopSalesPresentation } from "@/lib/shopSalesModeServer";
import ShopLogoutButton from "@/components/shared/ShopLogoutButton";
import { auth } from "@/lib/auth";
import { pickBuyerAvatar } from "@/lib/defaults";
import { isInfluencerShop } from "@/lib/kliveboxGuard";

export const dynamic = "force-dynamic";

/**
 * 셀러샵 내정보 — 메인 마이페이지(/my)와 같은 성격의 화면을, 이 셀러샵 안에서만.
 *
 * 예전에는 여기에 '상담 내역'과 'AI 상담 요약본'이 들어 있었다. K 라이브 박스는
 * 인플루언서 커머스라 상담과는 무관한 내용이었고, 구매자가 자기 정보를 확인하려고
 * 들어온 자리에 엉뚱한 것이 있었다. 지금은 마이페이지에 있어야 할 것만 둔다.
 *
 *   내정보 변경(프로필·알림)   → /shop/{slug}/settings
 *   배송지 관리               → /shop/{slug}/addresses
 *   주문 내역(상품)           → /shop/{slug}/orders
 *   주문서(계좌·카드)          → /shop/{slug}/orders?tab=forms
 *   장바구니                  → /shop/{slug}/cart
 *
 * ★ 어떤 링크도 메인 사이트로 나가지 않는다(scripts/tests/shop-no-escape.test.ts 가 검사).
 */
export default async function ShopMyPage({
  params,
}: {
  params: Promise<{ slug: string }> | { slug: string };
}) {
  const { slug } = await Promise.resolve(params);
  // 셀러샵 판매 방식 — "주문서로 받기" 면 상단 장바구니 아이콘·하단 장바구니 메뉴를 숨긴다
  const { orderFormVisible, displayMode: salesMode } = await getShopSalesPresentation({ slug });

  const seller = await prisma.sellerProfile.findUnique({
    where: { slug },
    select: {
      id: true,
      slug: true,
      shopName: true,
      shopLogo: true,
      isApproved: true,
      user: { select: { name: true } },
    },
  });
  if (!seller || !seller.isApproved) notFound();
  // 인플루언서(셀러 승인 전, 몰 전용)는 공개 셀러샵이 없다 (2026-11-22)
  if (await isInfluencerShop(seller.id)) notFound();

  // 비로그인 → 셀러샵으로 돌아오는 로그인 페이지
  const session = await auth();
  if (!session?.user) {
    redirect(`/auth/login?callbackUrl=${encodeURIComponent(`/shop/${slug}/my`)}`);
  }
  const userId = session.user.id as string;

  const user = await prisma.user.findUnique({
    where: { id: userId },
    select: { id: true, name: true, email: true, avatar: true, gender: true, createdAt: true },
  });
  if (!user) redirect(`/auth/login?callbackUrl=${encodeURIComponent(`/shop/${slug}/my`)}`);

  // ★ 숫자는 모두 "이 셀러샵 것"만 센다.
  //   전체 숫자를 쓰면 "3건이라는데 목록엔 1건뿐" 같은 어긋남이 생긴다.
  const [shopOrderCount, formCount, cartCount, recentOrders] = await Promise.all([
    prisma.order.count({ where: { userId, sellerId: seller.id } }),
    prisma.socialOrder.count({ where: { buyerUserId: userId, sellerId: seller.id } }),
    prisma.cartItem.count({ where: { userId, sellerId: seller.id } }),
    prisma.order.findMany({
      where: { userId, sellerId: seller.id },
      include: { items: true },
      orderBy: { createdAt: "desc" },
      take: 3,
    }),
  ]);

  const shopName = seller.shopName;

  const menuItems = [
    { href: `/shop/${slug}/orders`, icon: "OrderHistory", label: "주문 내역", count: shopOrderCount, color: "bg-blue-50" },
    { href: `/shop/${slug}/orders?tab=forms`, icon: "File", label: "내 주문서", count: formCount, color: "bg-brand-50" },
    { href: `/shop/${slug}/cart`, icon: "Cart", label: "장바구니", count: cartCount, color: "bg-brand-50" },
    { href: `/shop/${slug}/addresses`, icon: "Location", label: "배송지 관리", count: null, color: "bg-purple-50" },
    { href: `/shop/${slug}/settings`, icon: "Settings", label: "내정보 변경", count: null, color: "bg-gray-100" },
    { href: `/shop/${slug}`, icon: "Store", label: `${shopName} 홈`, count: null, color: "bg-rose-50", small: true },
  ];

  return (
    <div className="animate-fade-in pb-24">
      {/* 셀러샵 전용 상단 바 — 항상 화면 맨 위에 붙어 있다 */}
      <SellerShopHeader
        sellerName={seller.shopName}
        sellerLogo={seller.shopLogo}
        sellerSlug={seller.slug}
        sellerId={seller.id}
        mode={salesMode}
      />

      {/* 프로필 카드 */}
      <div className="bg-brand-600 px-4 pt-6 pb-10 text-white">
        <div className="flex items-center gap-3">
          <div className="w-14 h-14 rounded-full bg-black/10 flex items-center justify-center overflow-hidden">
            <img
              src={user.avatar || pickBuyerAvatar(user.id, user.gender)}
              alt={user.name}
              className="w-full h-full object-cover"
              referrerPolicy="no-referrer"
            />
          </div>
          <div className="flex-1 min-w-0">
            <h1 className="text-lg font-bold text-white truncate">{user.name}</h1>
            {/* OAuth 이메일 미동의 시 placeholder(@no-email.local)는 숨긴다 */}
            {user.email && !user.email.endsWith("@no-email.local") && (
              <p className="text-xs text-white truncate">{user.email}</p>
            )}
          </div>
          <Link
            href={`/shop/${slug}/settings`}
            className="rounded-lg p-2 text-white hover:bg-white/10"
            aria-label="내정보 변경"
          >
            <Icon name="Settings" size={20} strokeWidth={1.5} />
          </Link>
        </div>
      </div>

      {/* 통계 — 이 셀러샵 기준 */}
      <div className="mx-4 -mt-6 bg-white rounded-2xl border border-gray-100 p-4 mb-4 shadow-sm">
        <div className="grid grid-cols-3 divide-x divide-gray-100">
          <Link href={`/shop/${slug}/orders`} className="text-center py-1">
            <p className="text-lg font-bold text-gray-900">{shopOrderCount}</p>
            <p className="text-[10px] text-gray-600 truncate px-1">{shopName}샵 주문</p>
          </Link>
          <Link href={`/shop/${slug}/orders?tab=forms`} className="text-center py-1">
            <p className="text-lg font-bold text-gray-900">{formCount}</p>
            <p className="text-[10px] text-gray-600">주문서</p>
          </Link>
          <Link href={`/shop/${slug}/cart`} className="text-center py-1">
            <p className="text-lg font-bold text-gray-900">{cartCount}</p>
            <p className="text-[10px] text-gray-600">장바구니</p>
          </Link>
        </div>
      </div>

      {/* 메뉴 */}
      <div className="px-4 mb-4">
        <div className="grid grid-cols-3 gap-3">
          {menuItems.map((item) => (
            <Link
              key={item.label}
              href={item.href}
              className="relative flex flex-col items-center gap-2 p-4 bg-white rounded-xl border border-gray-100 hover:border-gray-200 transition-colors"
            >
              <div className={`w-10 h-10 rounded-xl ${item.color} flex items-center justify-center`}>
                <Icon name={item.icon} size={20} />
              </div>
              <p
                className={`text-center leading-tight text-gray-800 font-medium truncate w-full ${
                  item.small ? "text-[11px]" : "text-xs"
                }`}
              >
                {item.label}
              </p>
              {item.count ? (
                <span className="absolute top-2 right-2 min-w-[18px] h-[18px] px-1 rounded-full bg-brand-500 text-white text-[10px] font-extrabold flex items-center justify-center">
                  {item.count > 99 ? "99+" : item.count}
                </span>
              ) : null}
            </Link>
          ))}
        </div>
      </div>

      {/* 최근 주문(상품) */}
      <div className="px-4 mb-4">
        <div className="bg-white rounded-xl border border-gray-100 overflow-hidden">
          <div className="flex items-center justify-between px-4 pt-4 pb-2">
            <h2 className="text-sm font-bold text-gray-900 flex items-center gap-1.5">
              <Icon name="Package" size={14} />
              최근 주문
            </h2>
            {shopOrderCount > 0 && (
              <Link href={`/shop/${slug}/orders`} className="text-xs text-brand-600 hover:underline">
                전체보기 ({shopOrderCount})
              </Link>
            )}
          </div>
          {recentOrders.length > 0 ? (
            <div className="px-4 pb-3">
              {recentOrders.map((order) => (
                <div
                  key={order.id}
                  className="flex items-center justify-between py-3 border-b border-gray-50 last:border-0"
                >
                  <div className="min-w-0 flex-1 pr-2">
                    <p className="text-[14px] font-bold text-gray-900 truncate">
                      {order.items[0]?.productName || "주문 상품"}
                      {order.items.length > 1 && (
                        <span className="text-[11px] font-normal text-gray-600">
                          {" "}외 {order.items.length - 1}건
                        </span>
                      )}
                    </p>
                    <p className="text-[10px] text-gray-600 mt-0.5">
                      {new Date(order.createdAt).toLocaleDateString("ko-KR")} · 주문 {order.orderNumber}
                    </p>
                  </div>
                  <p className="text-sm font-semibold text-gray-900 flex-shrink-0">
                    {formatPrice(Number(order.finalAmount))}
                  </p>
                </div>
              ))}
            </div>
          ) : (
            <div className="text-center py-8 text-gray-600 px-4">
              <Icon name="Package" size={36} strokeWidth={1.5} className="mx-auto mb-2 opacity-30" />
              <p className="text-xs">{shopName}에서 주문한 상품이 없습니다.</p>
            </div>
          )}
        </div>
      </div>

      {/* 계정 */}
      <div className="px-4">
        <div className="bg-white rounded-xl border border-gray-100 overflow-hidden">
          <Link
            href={`/shop/${slug}/settings`}
            className="flex items-center gap-3 px-4 py-3.5 hover:bg-gray-50 transition-colors border-b border-gray-50"
          >
            <Icon name="MyPage" size={18} className="opacity-70" />
            <span className="text-sm text-gray-700 flex-1">내정보 변경</span>
            <Icon name="ChevronDown" size={16} strokeWidth={1.5} className="text-gray-300 -rotate-90" />
          </Link>
          <Link
            href={`/shop/${slug}/addresses`}
            className="flex items-center gap-3 px-4 py-3.5 hover:bg-gray-50 transition-colors border-b border-gray-50"
          >
            <Icon name="Location" size={18} className="opacity-70" />
            <span className="text-sm text-gray-700 flex-1">배송지 관리</span>
            <Icon name="ChevronDown" size={16} strokeWidth={1.5} className="text-gray-300 -rotate-90" />
          </Link>
          <ShopLogoutButton sellerSlug={slug} />
        </div>
      </div>

      <SellerShopBottomNav sellerSlug={slug} mode={salesMode} orderFormVisible={orderFormVisible} />
    </div>
  );
}
