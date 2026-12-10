import BackLink from "@/components/shared/BackLink";
import { Icon } from "@/components/shared/Icon";
import { redirect } from "next/navigation";
import Link from "next/link";
import { auth } from "@/lib/auth";
import { prisma } from "@/lib/prisma";
import { getShopAwareLoginPath } from "@/lib/shopLoginRedirect";
import { formatPrice } from "@/lib/utils";
import {} from "lucide-react";
import BuyerShopOrders from "@/components/shared/BuyerShopOrders";
import { BUYER_ORDER_STEPS, buyerOrderStep } from "@/lib/buyerOrderStep";

export const dynamic = "force-dynamic";

const STATUS_MAP: Record<string, { label: string; color: string }> = {
  PENDING: { label: "결제대기", color: "bg-gray-100 text-gray-600" },
  PAID: { label: "결제완료", color: "bg-blue-50 text-blue-600" },
  CONFIRMED: { label: "확인됨", color: "bg-indigo-50 text-indigo-600" },
  SHIPPING: { label: "배송중", color: "bg-cyan-50 text-cyan-600" },
  DELIVERED: { label: "배송완료", color: "bg-green-50 text-green-600" },
  CANCELLED: { label: "취소됨", color: "bg-red-50 text-red-600" },
  REFUND_REQUESTED: {
    label: "환불요청",
    color: "bg-orange-50 text-orange-600",
  },
  REFUNDED: { label: "환불완료", color: "bg-gray-100 text-gray-500" },
};

const MALL_STATUS: Record<string, [string, string]> = {
  PAID: ["결제 완료", "bg-blue-50 text-blue-600"],
  PREPARING: ["상품 준비", "bg-brand-50 text-brand-600"],
  SHIPPING: ["배송 중", "bg-cyan-50 text-cyan-600"],
  DELIVERED: ["배송 완료", "bg-green-50 text-green-600"],
  CONFIRMED: ["구매 확정", "bg-green-50 text-green-700"],
  CANCELLED: ["취소", "bg-red-50 text-red-600"],
  RETURNED: ["반품 완료", "bg-gray-100 text-gray-500"],
};

const DELIVERY_STATUS_MAP: Record<string, { label: string; color: string }> = {
  PAYMENT_COMPLETED: { label: "결제 완료", color: "bg-blue-50 text-blue-600" },
  PREPARING: { label: "배송 준비 중", color: "bg-brand-50 text-brand-600" },
  SHIPPED: { label: "발송 완료", color: "bg-orange-50 text-orange-600" },
  DELIVERING: { label: "배송 중", color: "bg-purple-50 text-purple-600" },
  DELIVERED: { label: "배송 완료", color: "bg-green-50 text-green-700" },
  CANCEL_REQUESTED: {
    label: "결제취소 요청중",
    color: "bg-brand-50 text-brand-700",
  },
  CANCEL_COMPLETED: {
    label: "결제취소 완료",
    color: "bg-gray-100 text-gray-500",
  },
};

// 주문내역은 역할과 무관하게 모든 로그인 사용자가 본인 구매 내역을 볼 수 있어야 함
export default async function MyOrdersPage({
  searchParams,
}: {
  searchParams?: Promise<Record<string, string | string[] | undefined>>;
}) {
  const session = await auth();
  if (!session?.user) redirect(getShopAwareLoginPath());

  // 탭은 주소로 구분한다 — 알림에서 바로 주문서 탭으로 올 수 있어야 하기 때문이다.
  const sp = (await Promise.resolve(searchParams)) ?? {};
  const one = (v: string | string[] | undefined) => (Array.isArray(v) ? v[0] : v);
  // 2026-11-28 구매 상품 관리: 상품 주문 / 주문서 / K 브랜드몰 탭 + 상태·기간 거르기
  const tabRaw = one(sp.tab);
  const tab = tabRaw === "forms" ? "forms" : tabRaw === "mall" ? "mall" : "orders";
  const statusKey = one(sp.status) ?? "";
  const periodKey = one(sp.period) ?? "";
  const periodFrom = periodKey === "1m" ? new Date(Date.now() - 31 * 86400_000) : periodKey === "3m" ? new Date(Date.now() - 92 * 86400_000) : periodKey === "6m" ? new Date(Date.now() - 183 * 86400_000) : null;
  const focusId = one(sp.focus) || undefined;

  // 주문서 건수 — 탭 옆에 숫자를 보여준다
  const formCount = await prisma.socialOrder.count({
    where: { buyerUserId: session.user!.id },
  });

  const mallCount = await prisma.mallOrder.count({ where: { userId: session.user!.id, NOT: { status: "PENDING" } } });
  const pageSize = 100;
  const requestedPage = Number(one(sp.page) || 1);
  const mallWhere = { userId: session.user!.id, NOT: { status: "PENDING" as const }, ...(periodFrom ? { createdAt: { gte: periodFrom } } : {}) };
  const filteredCount = tab === "mall" && periodFrom ? await prisma.mallOrder.count({ where: mallWhere }) : mallCount;
  const pages = Math.max(1, Math.ceil(filteredCount / pageSize));
  const page = Number.isSafeInteger(requestedPage) ? Math.min(pages, Math.max(1, requestedPage)) : 1;
  const pageHref = (p: number) => `/my/orders?${new URLSearchParams({ tab: "mall", page: String(p), ...(periodKey ? { period: periodKey } : {}) })}`;
  const mallOrders = tab === "mall"
    ? await prisma.mallOrder.findMany({ where: mallWhere, include: { items: true }, orderBy: [{ createdAt: "desc" }, { id: "desc" }], take: pageSize, skip: (page - 1) * pageSize })
    : [];
  const allOrders = tab === "orders" ? await prisma.order.findMany({
    where: {
      userId: session.user!.id,
      ...(periodFrom ? { createdAt: { gte: periodFrom } } : {}),
    },
    include: {
      seller: true,
      items: {
        include: { variant: true },
      },
    },
    orderBy: { createdAt: "desc" },
  }) : [];
  // 상태 거르기: status + deliveryStatus 를 함께 본 단계 기준(마이페이지 주문 현황과 같은 숫자)
  const isStep = BUYER_ORDER_STEPS.some((x) => x.key === statusKey);
  const orders = isStep ? allOrders.filter((o) => buyerOrderStep(o as any) === statusKey) : allOrders;

  return (
    <div className="animate-fade-in pb-4">
      <div className="sticky top-12 z-30 bg-white border-b border-gray-100 px-4 py-3">
        <div className="flex items-center gap-3">
          <BackLink fallback="/my" className="text-gray-500 hover:text-gray-900">
            <Icon
              name="ArrowRight"
              size={20}
              strokeWidth={1.5}
              className="rotate-180"
            />
          </BackLink>
          <h1 className="text-base font-bold text-gray-900">구매 상품 관리</h1>
        </div>

        {/* 상품 주문 / 주문서 — 셀러샵 주문서는 상품 주문과 흐름이 달라 나눠 본다 */}
        <div className="flex items-center gap-1 mt-3 bg-brand-50/60 p-1 rounded-xl border border-brand-100 w-fit">
          <Link
            href="/my/orders"
            className={`flex items-center gap-1.5 px-3.5 py-1.5 rounded-lg text-[12.5px] font-bold transition-colors ${
              tab === "orders" ? "bg-white text-brand-700 shadow-sm" : "text-gray-500 hover:text-brand-600"
            }`}
          >
            <Icon name="Package" size={13} /> 상품 주문
            <span className="ml-0.5 text-[11px] font-semibold text-gray-400">{allOrders.length}</span>
          </Link>
          <Link
            href="/my/orders?tab=forms"
            className={`flex items-center gap-1.5 px-3.5 py-1.5 rounded-lg text-[12.5px] font-bold transition-colors ${
              tab === "forms" ? "bg-white text-brand-700 shadow-sm" : "text-gray-500 hover:text-brand-600"
            }`}
          >
            <Icon name="File" size={13} /> 주문서
            <span className="ml-0.5 text-[11px] font-semibold text-gray-400">{formCount}</span>
          </Link>
          {mallCount > 0 && (
            <Link
              href="/my/orders?tab=mall"
              className={`flex items-center gap-1.5 px-3.5 py-1.5 rounded-lg text-[12.5px] font-bold transition-colors ${
                tab === "mall" ? "bg-white text-brand-700 shadow-sm" : "text-gray-500 hover:text-brand-600"
              }`}
            >
              <Icon name="Official" size={13} /> K 브랜드몰
              <span className="ml-0.5 text-[11px] font-semibold text-gray-400">{mallCount}</span>
            </Link>
          )}
        </div>
        {tab !== "forms" && (
          <div className="mt-2.5 -mx-4 px-4 flex gap-1.5 overflow-x-auto scrollbar-hide" data-testid="my-orders-filters">
            {(tab === "orders"
              ? [["", "전체"], ["paid", "결제 완료"], ["preparing", "상품 준비"], ["shipping", "배송 중"], ["delivered", "배송 완료"], ["cancel", "취소·반품"]]
              : [["", "전체"]]
            ).map(([k, l]) => (
              <Link
                key={k || "all"}
                href={`/my/orders?${new URLSearchParams({ ...(tab === "mall" ? { tab: "mall" } : {}), ...(k ? { status: k } : {}), ...(periodKey ? { period: periodKey } : {}) })}`}
                className={`shrink-0 rounded-full px-3 py-1.5 text-[12px] font-semibold ${statusKey === k ? "bg-gray-900 text-white" : "bg-white text-gray-600 ring-1 ring-gray-200"}`}
              >
                {l}
              </Link>
            ))}
            <span className="mx-1 w-px shrink-0 bg-gray-200" />
            {[["", "전체 기간"], ["1m", "1개월"], ["3m", "3개월"], ["6m", "6개월"]].map(([k, l]) => (
              <Link
                key={k || "allp"}
                href={`/my/orders?${new URLSearchParams({ ...(tab === "mall" ? { tab: "mall" } : {}), ...(statusKey ? { status: statusKey } : {}), ...(k ? { period: k } : {}) })}`}
                className={`shrink-0 rounded-full px-3 py-1.5 text-[12px] font-semibold ${periodKey === k ? "bg-brand-500 text-white" : "bg-white text-gray-500 ring-1 ring-gray-200"}`}
              >
                {l}
              </Link>
            ))}
          </div>
        )}
      </div>

      {tab === "forms" ? (
        <div className="px-4 pt-4">
          <BuyerShopOrders focusId={focusId} />
        </div>
      ) : tab === "mall" ? (
        <div className="px-4 pt-4 space-y-3" data-testid="my-orders-mall">
          {mallOrders.length === 0 ? (
            <p className="text-center py-20 text-sm text-gray-400">K 브랜드몰 주문이 없습니다.</p>
          ) : (
            mallOrders.map((o: any) => (
              <Link key={o.id} href={`/mall/my/orders/${o.id}`} className="block bg-white rounded-xl border border-gray-100 overflow-hidden">
                <div className="flex items-center justify-between px-4 py-3 bg-gray-50 border-b border-gray-100">
                  <div className="min-w-0 flex-1 pr-2">
                    <p className="text-[14px] font-bold text-gray-900 truncate">
                      {o.items[0]?.productName || "주문 상품"}
                      {o.items.length > 1 && <span className="text-[11px] font-normal text-gray-400"> 외 {o.items.length - 1}건</span>}
                    </p>
                    <p className="text-[10px] text-gray-400 mt-0.5">{new Date(o.createdAt).toLocaleDateString("ko-KR")} · 주문 {o.orderNumber}</p>
                  </div>
                  <span className={`text-[10px] font-medium px-2 py-1 rounded-full flex-shrink-0 ${MALL_STATUS[o.status]?.[1] ?? "bg-gray-100 text-gray-600"}`}>{MALL_STATUS[o.status]?.[0] ?? o.status}</span>
                </div>
                <div className="px-4 py-3 flex items-center justify-between text-sm">
                  <span className="text-gray-500">{o.trackingNo ? `${o.courier ?? "택배"} ${o.trackingNo}` : "K 브랜드몰 주문"}</span>
                  <b>{formatPrice(Number(o.finalAmount))}</b>
                </div>
              </Link>
            ))
          )}
          {pages > 1 && (
            <nav aria-label="K 브랜드몰 주문 페이지" className="flex items-center justify-center gap-5 py-3 text-sm">
              {page > 1 && <Link href={pageHref(page - 1)}>이전</Link>}
              <span>{page} / {pages}</span>
              {page < pages && <Link href={pageHref(page + 1)}>다음</Link>}
            </nav>
          )}
          <p className="text-center text-[11px] text-gray-400">구매 확정·교환·반품은 주문을 눌러 K 브랜드몰 주문 상세에서 할 수 있어요.</p>
        </div>
      ) : (
      <div className="px-4 pt-4">
        {orders.length === 0 ? (
          <div className="text-center py-20 text-gray-400">
            <Icon
              name="Package"
              size={48}
              strokeWidth={1.5}
              className="mx-auto mb-3 opacity-30"
            />
            <p className="text-sm">주문 내역이 없습니다.</p>
          </div>
        ) : (
          <div className="space-y-3">
            {orders.map((order) => {
              const isCancelledOrRefunded = [
                "CANCELLED",
                "REFUNDED",
                "REFUND_REQUESTED",
              ].includes(order.status);
              const status = STATUS_MAP[order.status] || {
                label: order.status,
                color: "bg-gray-100 text-gray-600",
              };
              // 미결제 주문은 deliveryStatus 를 신뢰하지 않는다.
              // (기본값이 PAYMENT_COMPLETED 였던 과거 주문이 남아 있어, 결제 안 한 주문이
              //  "결제 완료"로 표시되던 버그가 있었다. 실제 결제된 주문만 배송 상태를 배지로 쓴다.)
              const isPaid = order.paymentStatus === "COMPLETED";
              const ds = isPaid
                ? ((order as any).deliveryStatus as string | null | undefined)
                : null;
              // CANCEL_REQUESTED / CANCEL_COMPLETED는 취소 상태에서도 표시
              const isCancelDelivery =
                ds === "CANCEL_REQUESTED" || ds === "CANCEL_COMPLETED";
              const badge =
                (isCancelDelivery || !isCancelledOrRefunded) &&
                ds &&
                DELIVERY_STATUS_MAP[ds]
                  ? DELIVERY_STATUS_MAP[ds]
                  : status;
              return (
                <Link
                  key={order.id}
                  href={`/my/orders/${order.id}`}
                  className="block bg-white rounded-xl border border-gray-100 overflow-hidden active:scale-[0.98] transition-all"
                >
                  <div className="flex items-center justify-between px-4 py-3 bg-gray-50 border-b border-gray-100">
                    <div className="min-w-0 flex-1 pr-2">
                      {/* 상품명을 크게 강조, 주문번호·날짜는 작게 */}
                      <p className="text-[14px] font-bold text-gray-900 truncate">
                        {order.items[0]?.productName || "주문 상품"}
                        {order.items.length > 1 && (
                          <span className="text-[11px] font-normal text-gray-400">
                            {" "}
                            외 {order.items.length - 1}건
                          </span>
                        )}
                      </p>
                      <p className="text-[10px] text-gray-400 mt-0.5">
                        {new Date(order.createdAt).toLocaleDateString("ko-KR")}{" "}
                        · 주문 {order.orderNumber}
                      </p>
                    </div>
                    <span
                      className={`text-[10px] font-medium px-2 py-1 rounded-full flex-shrink-0 ${badge.color}`}
                    >
                      {badge.label}
                    </span>
                  </div>
                  <div className="p-4">
                    <p className="text-[11px] text-gray-400 mb-2">
                      {order.seller.shopName}
                    </p>
                    {order.items.map((item) => (
                      <div
                        key={item.id}
                        className="flex items-center justify-between gap-2 py-1.5"
                      >
                        <div className="min-w-0 flex-1">
                          <p className="text-sm text-gray-800 truncate">
                            {item.productName}
                          </p>
                          {item.variantName && (
                            <p className="text-[11px] text-gray-400 truncate">
                              {item.variantName}
                            </p>
                          )}
                        </div>
                        <div className="text-right flex-shrink-0">
                          <p className="text-sm font-medium">
                            {formatPrice(Number(item.totalPrice))}
                          </p>
                          <p className="text-[10px] text-gray-400">
                            {item.quantity}개
                          </p>
                        </div>
                      </div>
                    ))}
                  </div>
                </Link>
              );
            })}
          </div>
        )}
      </div>
      )}
    </div>
  );
}