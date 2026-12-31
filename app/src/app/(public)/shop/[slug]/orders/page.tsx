import BackLink from "@/components/shared/BackLink";
import { notFound, redirect } from "next/navigation";
import Link from "next/link";
import { auth } from "@/lib/auth";
import { prisma } from "@/lib/prisma";
import { formatPrice } from "@/lib/utils";
import SafeImage from "@/components/shared/SafeImage";
import SellerShopBottomNav from "@/components/shared/SellerShopBottomNav";
import SellerShopHeader from "@/components/shared/SellerShopHeader";
import BuyerShopOrders from "@/components/shared/BuyerShopOrders";
import { Icon } from "@/components/shared/Icon";
import { NO_IMAGE } from "@/lib/defaults";
import { getShopSalesPresentation } from "@/lib/shopSalesModeServer";
import { SHOP_SALES_MODE } from "@/lib/shopSalesMode";
import { isInfluencerShop } from "@/lib/kliveboxGuard";
import ShowMore, { listLimit } from "@/components/klivebox/ShowMore";
import { courierLabel } from "@/lib/courier";

export const dynamic = "force-dynamic";

/**
 * 셀러샵 주문내역 — 이 셀러샵에서 산 것만 보여준다.
 *
 * 예전에는 셀러샵 하단 메뉴의 주문내역이 메인 사이트(/my/orders)로 나가서
 * 구매자가 셀러샵 밖으로 빠져나갔다. 셀러샵은 그 셀러만의 공간이어야 한다.
 *
 *   상품 주문 — 이 샵에서 산 일반 상품 (Order)
 *   주문서    — 이 샵에서 쓴 계좌·카드 주문서 (SocialOrder)
 *
 * 주문 상세는 아직 셀러샵 안에 없어, 카드에 필요한 내용을 모두 담아
 * 밖으로 나가지 않고도 확인할 수 있게 한다.
 */

const STATUS_MAP: Record<string, { label: string; color: string }> = {
  PENDING: { label: "결제대기", color: "bg-gray-100 text-gray-600" },
  PAID: { label: "결제완료", color: "bg-blue-50 text-blue-600" },
  CONFIRMED: { label: "확인됨", color: "bg-indigo-50 text-indigo-600" },
  SHIPPING: { label: "배송중", color: "bg-cyan-50 text-cyan-600" },
  DELIVERED: { label: "배송완료", color: "bg-green-50 text-green-600" },
  CANCELLED: { label: "취소됨", color: "bg-red-50 text-red-600" },
  REFUND_REQUESTED: { label: "환불요청", color: "bg-orange-50 text-orange-600" },
  REFUNDED: { label: "환불완료", color: "bg-gray-100 text-gray-500" },
};

const DELIVERY_STATUS_MAP: Record<string, { label: string; color: string }> = {
  PAYMENT_COMPLETED: { label: "결제 완료", color: "bg-blue-50 text-blue-600" },
  PREPARING: { label: "배송 준비 중", color: "bg-brand-50 text-brand-700" },
  SHIPPED: { label: "발송 완료", color: "bg-orange-50 text-orange-600" },
  DELIVERING: { label: "배송 중", color: "bg-purple-50 text-purple-600" },
  DELIVERED: { label: "배송 완료", color: "bg-green-50 text-green-700" },
  CANCEL_REQUESTED: { label: "결제취소 요청중", color: "bg-amber-50 text-amber-700" },
  CANCEL_COMPLETED: { label: "결제취소 완료", color: "bg-gray-100 text-gray-500" },
};

export default async function ShopOrdersPage({
  params,
  searchParams,
}: {
  params: Promise<{ slug: string }> | { slug: string };
  searchParams?: Promise<Record<string, string | string[] | undefined>>;
}) {
  const { slug } = await Promise.resolve(params);

  const seller = await prisma.sellerProfile.findUnique({
    where: { slug },
    select: { id: true, slug: true, shopName: true, shopLogo: true },
  });
  if (!seller) notFound();
  // 인플루언서(셀러 승인 전, 몰 전용)는 공개 셀러샵이 없다 (2026-11-22)
  if (await isInfluencerShop(seller.id)) notFound();

  const session = await auth();
  if (!session?.user) {
    redirect(`/auth/login?callbackUrl=${encodeURIComponent(`/shop/${slug}/orders`)}`);
  }
  const userId = session.user.id as string;

  const sp = (await Promise.resolve(searchParams)) ?? {};
  const one = (v: string | string[] | undefined) => (Array.isArray(v) ? v[0] : v);
  // 셀러샵 판매 방식 — "주문서로 받기" 면 주문서 탭이 먼저 열리고 앞에 놓인다.
  const { orderFormVisible, displayMode: salesMode } = await getShopSalesPresentation({ id: seller.id });
  const orderFirstMode = salesMode === SHOP_SALES_MODE.ORDER_FORM;
  const rawTab = one(sp.tab);
  const tab =
    rawTab === "forms" ? "forms" : rawTab === "orders" ? "orders" : orderFirstMode ? "forms" : "orders";
  const focusId = one(sp.focus) || undefined;

  // ★ 이 셀러샵 것만 — sellerId 로 묶는다
  const orderWhere = { userId, sellerId: seller.id }, limit = listLimit(sp.n);
  const [orders, orderCount] = await Promise.all([
    prisma.order.findMany({ where: orderWhere, include: { items: true }, orderBy: { createdAt: "desc" }, take: limit }),
    prisma.order.count({ where: orderWhere }),
  ]);

  const formCount = await prisma.socialOrder.count({
    where: { buyerUserId: userId, sellerId: seller.id },
  });

  const tabBase = `/shop/${slug}/orders`;
  // 판매 방식에서 쓰지 않는 쪽 탭은 지난 기록이 있을 때만 남긴다 (지금 보고 있는 탭은 항상 남긴다)
  const showOrdersTab = salesMode !== SHOP_SALES_MODE.ORDER_FORM || orders.length > 0 || tab === "orders";
  const showFormsTab = salesMode !== SHOP_SALES_MODE.PRODUCTS || formCount > 0 || tab === "forms";

  return (
    <div className="animate-fade-in pb-24">
      {/* 셀러샵 전용 상단 바 — 화면 맨 위에 고정 */}
      <SellerShopHeader
        sellerName={seller.shopName}
        sellerLogo={seller.shopLogo}
        sellerSlug={seller.slug}
        sellerId={seller.id}
        mode={salesMode}
      />

      {/* 제목·탭 — 상단 바(h-14) 바로 아래에 붙는다 */}
      <div className="sticky top-14 z-30 bg-white border-b border-gray-100 px-4 py-3">
        <div className="flex items-center gap-3">
          <BackLink fallback={`/shop/${slug}`} className="text-gray-500 hover:text-gray-900">
            <Icon name="ArrowRight" size={20} strokeWidth={1.5} className="rotate-180" />
          </BackLink>
          <h1 className="text-base font-bold text-gray-900">{seller.shopName} 주문내역</h1>
        </div>

        <div className="flex items-center gap-1 mt-3 bg-brand-50/60 p-1 rounded-xl border border-brand-100 w-fit">
          {showOrdersTab && (
          <Link
            href={orderFirstMode ? `${tabBase}?tab=orders` : tabBase}
            className={`flex items-center gap-1.5 px-3.5 py-1.5 rounded-lg text-[12.5px] font-bold transition-colors ${
              tab === "orders" ? "bg-white text-brand-700 shadow-sm" : "text-gray-500 hover:text-brand-600"
            }`}
          >
            <Icon name="Package" size={13} /> 상품 주문
            <span className="ml-0.5 text-[11px] font-semibold text-gray-400">{orderCount}</span>
          </Link>
          )}
          {showFormsTab && (
          <Link
            href={`${tabBase}?tab=forms`}
            className={`flex items-center gap-1.5 px-3.5 py-1.5 rounded-lg text-[12.5px] font-bold transition-colors ${
              orderFirstMode ? "order-first " : ""
            }${tab === "forms" ? "bg-white text-brand-700 shadow-sm" : "text-gray-500 hover:text-brand-600"}`}
          >
            <Icon name="File" size={13} /> 주문서
            <span className="ml-0.5 text-[11px] font-semibold text-gray-400">{formCount}</span>
          </Link>
          )}
        </div>
      </div>

      {tab === "forms" ? (
        <div className="px-4 pt-4">
          <BuyerShopOrders
            sellerId={seller.id}
            focusId={focusId}
            emptyHint={`${seller.shopName}에서 주문서를 작성하면 여기에서 확인하실 수 있습니다`}
          />
        </div>
      ) : (
        <div className="px-4 pt-4">
          {orders.length === 0 ? (
            <div className="text-center py-20 text-gray-400">
              <Icon name="Package" size={48} strokeWidth={1.5} className="mx-auto mb-3 opacity-30" />
              <p className="text-sm">{seller.shopName}에서 주문한 상품이 없습니다.</p>
              <Link
                href={`/shop/${slug}`}
                className="inline-block mt-5 px-5 py-2.5 rounded-xl bg-brand-500 hover:bg-brand-600 text-white text-[13px] font-bold transition-colors"
              >
                쇼핑하러 가기
              </Link>
            </div>
          ) : (
            <div className="space-y-3">
              {orders.map((order) => {
                const cancelled = ["CANCELLED", "REFUNDED", "REFUND_REQUESTED"].includes(order.status);
                const status = STATUS_MAP[order.status] ?? {
                  label: order.status,
                  color: "bg-gray-100 text-gray-600",
                };
                // 미결제 주문은 배송 상태를 신뢰하지 않는다(옛 데이터 기본값 문제)
                const isPaid = order.paymentStatus === "COMPLETED";
                const ds = isPaid ? ((order as any).deliveryStatus as string | null) : null;
                const isCancelDelivery = ds === "CANCEL_REQUESTED" || ds === "CANCEL_COMPLETED";
                const badge =
                  (isCancelDelivery || !cancelled) && ds && DELIVERY_STATUS_MAP[ds]
                    ? DELIVERY_STATUS_MAP[ds]
                    : status;

                return (
                  <div
                    key={order.id}
                    className="bg-white rounded-xl border border-gray-100 overflow-hidden"
                  >
                    <div className="flex items-center justify-between px-4 py-3 bg-gray-50 border-b border-gray-100">
                      <div className="min-w-0 flex-1 pr-2">
                        <p className="text-[14px] font-bold text-gray-900 truncate">
                          {order.items[0]?.productName || "주문 상품"}
                          {order.items.length > 1 && (
                            <span className="text-[11px] font-normal text-gray-400">
                              {" "}외 {order.items.length - 1}건
                            </span>
                          )}
                        </p>
                        <p className="text-[10px] text-gray-400 mt-0.5">
                          {new Date(order.createdAt).toLocaleDateString("ko-KR")} · 주문 {order.orderNumber}
                        </p>
                      </div>
                      <span
                        className={`text-[10px] font-medium px-2 py-1 rounded-full flex-shrink-0 ${badge.color}`}
                      >
                        {badge.label}
                      </span>
                    </div>

                    <div className="p-4 space-y-2.5">
                      {order.items.slice(0, 3).map((item) => (
                        <div key={item.id} className="flex items-center gap-3">
                          <div className="w-12 h-12 rounded-lg bg-gray-50 overflow-hidden flex-shrink-0">
                            <SafeImage
                              src={(item as any).thumbnail || NO_IMAGE}
                              alt={item.productName}
                              width={48}
                              height={48}
                              className="w-full h-full object-cover"
                            />
                          </div>
                          <div className="min-w-0 flex-1">
                            <p className="text-[13px] text-gray-800 truncate">{item.productName}</p>
                            {item.variantName && (
                              <p className="text-[11px] text-gray-400 truncate">{item.variantName}</p>
                            )}
                          </div>
                          <p className="text-[12px] text-gray-500 flex-shrink-0">{item.quantity}개</p>
                        </div>
                      ))}
                      {order.items.length > 3 && (
                        <p className="text-[11px] text-gray-400">
                          외 {order.items.length - 3}개 상품
                        </p>
                      )}

                      <div className="flex items-center justify-between pt-2.5 border-t border-gray-100">
                        <span className="text-[12px] text-gray-500">결제 금액</span>
                        <span className="text-[15px] font-extrabold text-brand-700">
                          {formatPrice(Number(order.finalAmount))}
                        </span>
                      </div>

                      {order.deliveryTracking && (
                        <p className="text-[11.5px] text-gray-500">
                          운송장 {courierLabel(order.deliveryCourier) ? `${courierLabel(order.deliveryCourier)} ` : ""}
                          {order.deliveryTracking}
                        </p>
                      )}
                    </div>
                  </div>
                );
              })}
              <ShowMore more={orderCount > orders.length} limit={limit} params={{ tab: one(sp.tab) }} />
            </div>
          )}
        </div>
      )}

      <SellerShopBottomNav sellerSlug={slug} mode={salesMode} orderFormVisible={orderFormVisible} />
    </div>
  );
}
