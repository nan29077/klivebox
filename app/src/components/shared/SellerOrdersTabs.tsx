"use client";

import { roomFetch } from "@/lib/live/roomClient";
import NoImagePlaceholder from "@/components/shared/NoImagePlaceholder";
import { Icon } from '@/components/shared/Icon';
import { useEffect, useMemo, useRef, useState } from "react";
import {Sparkles, Printer, Loader2, X, Phone, MapPin, Landmark, List, PackagePlus, Trash2, SlidersHorizontal, AlertTriangle, MessageSquare, Check as CheckIcon, Hourglass, Truck, CreditCard, Smartphone, Ban, RotateCcw, Clock, CalendarDays, ArrowUpDown, ExternalLink, Bell} from 'lucide-react';
import { cancelStatusLabel, canSellerRequestCardCancel, canSellerWithdrawCancel } from "@/lib/socialOrderCancel";
import OrderManagementClient, { type DeliveryUpdate } from "@/components/shared/OrderManagementClient";
import InstallmentNotice from "@/components/shared/InstallmentNotice";
import { PageHeader } from "@/components/ui/PageHeader";
import { Button, buttonClass } from "@/components/ui/Button";
import { Switch } from "@/components/ui/Switch";
import { Tabs, type TabItem } from "@/components/ui/Tabs";
import { Modal, ModalActions } from "@/components/ui/Modal";
import { StatusBadge, STATUS_TONE_CLASS } from "@/components/ui/StatusBadge";
import { EmptyState, ErrorState, LoadingState } from "@/components/ui/States";
import { useToast } from "@/components/ui/Toast";
import { getSocialOrderStatus, getSocialOrderCancelStatus } from "@/lib/statusLabels";
import { useAppDialog } from "@/components/shared/AppDialog";
import CancelImpactNote from "@/components/shared/CancelImpactNote";
import { useCancelImpactGate, fetchCancelImpactMessage, withImpactNote } from "@/lib/cancelImpactClient";
import Pagination, { usePagination } from "@/components/shared/Pagination";
import {
  FilterPanel,
  FilterSearchInput,
  FilterRow,
  FilterPill,
  FilterPillGroup,
  FilterResetButton,
  NoFilterResult,
  BrandDateInput,
} from "@/components/shared/OrderFilterBar";
import ShopOrderManageModal from "@/components/shared/ShopOrderManageModal";
import QuickProductModal from "@/components/shared/QuickProductModal";
import {
  MO_ORDER_LABEL,
  ORDER_TYPE,
  SHIPPING_STATUS_AWAITING,
  SHIPPING_STATUS_OPTIONS,
  isAutoOnlyShippingStatus,
  isMoOrder,
  shippingStatusLabel,
} from "@/lib/shopOrderForm";
import { estimateCost, summarizeTargets } from "@/lib/shopOrderAlimtalk";
import {
  ORDER_STATUS_CANCELLED,
  ORDER_STATUS_FILTERS,
  AMOUNT_FILTERS,
  AMOUNT_FILTER_ANY,
  WAITING_FILTERS,
  WAITING_FILTER_ANY,
  WAITING_FILTER_ONLY,
  WAITING_LABEL,
  type AmountFilter,
  type WaitingFilter,
  canChooseDeliveryStage,
  filterShopOrders,
  hasActiveFilter,
  hasAmountEntered,
  hasSellerMemo,
  isWaitingOrder,
  orderStatusFilterLabel,
  orderStatusOf,
} from "@/lib/shopOrderFilter";
import { formatPrice, fmtDateTime, fmtPhone as formatPhone } from "@/lib/format";
import { COURIERS, COURIER_OTHER, courierLabel, courierTrackUrl, findCourier, normalizeTracking } from "@/lib/courier";
import { accountDepositToday, summarizeAccountDeposits } from "@/lib/shopOrderSettlement";
import PartialCancelSummary, { NetAmount } from "@/components/shared/PartialCancelSummary";
import { summarizePartialCancel, partialCancelLine } from "@/lib/partialCancelDisplay";
import {
  ORDER_SORT_OPTIONS,
  DEFAULT_ORDER_SORT,
  sortShopOrders,
  type OrderSort,
} from "@/lib/shopOrderSort";

/* ── 부분취소 표시 — 관리자·구매자 화면과 같은 계산을 쓴다 ── */
function pcSource(o: {
  amount?: number | null;
  price?: number | null;
  productId?: string | null;
  partialCancelledAmount?: number | null;
  pendingPartialCancel?: { amount: number } | null;
}) {
  return {
    amount: o.amount != null && o.amount > 0 ? o.amount : o.productId ? o.price : o.amount,
    partialCancelledAmount: o.partialCancelledAmount ?? 0,
    pendingAmount: o.pendingPartialCancel?.amount ?? null,
  };
}
function pcLine(o: Parameters<typeof pcSource>[0]): string {
  return partialCancelLine(summarizePartialCancel(pcSource(o)));
}



interface CartItem {
  id: string;
  userId: string;
  userName: string;
  userEmail: string;
  productName: string;
  variantName: string | null;
  quantity: number;
  price?: number;
  thumbnail?: string | null;
  createdAt: string;
}

// 장바구니/소셜주문서 탭 공용 상품 상세 미니 모달
interface MiniProduct {
  productName: string;
  variantName?: string | null;
  price?: number | null;
  quantity?: number | null;
  thumbnail?: string | null;
}

function ProductMiniModal({ product, onClose }: { product: MiniProduct; onClose: () => void }) {
  return (
    <Modal
      open
      onClose={onClose}
      title="상품 상세"
      size="sm"
      closeOnBackdrop
      footer={<Button variant="secondary" size="lg" fullWidth onClick={onClose}>닫기</Button>}
    >
      <div className="flex items-start gap-3">
        <div className="w-20 h-20 rounded-xl bg-gray-50 border border-gray-100 overflow-hidden flex-shrink-0 flex items-center justify-center">
          {product.thumbnail ? (
            // eslint-disable-next-line @next/next/no-img-element
            <img src={product.thumbnail} alt="" className="w-full h-full object-cover" />
          ) : (
            <NoImagePlaceholder />
          )}
        </div>
        <div className="flex-1 min-w-0 space-y-1.5">
          <p className="text-[14px] font-bold text-gray-900 break-words">{product.productName}</p>
          {product.variantName && (
            <p className="text-[12px] text-gray-500">옵션 · {product.variantName}</p>
          )}
          {product.price != null && product.price > 0 && (
            <p className="text-[13px] font-semibold text-brand-700">{won(product.price)}</p>
          )}
          {product.quantity != null && (
            <p className="text-[12px] text-gray-500">수량 {product.quantity}개</p>
          )}
        </div>
      </div>
    </Modal>
  );
}

interface Props {
  orders: any[];
  sellerId: string;
  sellerName: string;
  cartItems: CartItem[];
  orderFormAvailable: boolean;
  orderFormVisible: boolean;
  // 카드결제 주문서(SocialOrder PAID) 매출 합산용 (주문관리 상단 집계 카드에 반영)
  socialSales?: { amount: number; paidAt: string }[];
  /** 셀러샵 주문서 — 송장을 처음 저장할 때 구매자에게 배송 시작 알림톡을 보내는지 (SellerProfile.shippingAlimtalkEnabled) */
  shippingAlimtalkEnabled?: boolean;
  /** 구매자 결제 완료 시 셀러 본인에게 주문 접수 알림톡을 보내는지 (SellerProfile.orderPlacedAlimtalkEnabled) */
  orderPlacedAlimtalkEnabled?: boolean;
  /** 처음 열 탭 — 대시보드 '최근 주문'에서 카드 주문서를 눌러 들어오면 card */
  initialTab?: string;
  /** 처음 열 때 검색어 (주문번호·주문서 이름) */
  initialQuery?: string;
  /** 2026-12-09 채널 방송실 — 셀러 개인 샵용 '주문서 설정' 버튼을 숨기고 방송실 주문으로 안내한다 */
  channelRoom?: boolean;
}

// 날짜·시각 표기 — 공용 형식("2026.10.08 15:30", KST)
const formatDateTime = (d: string) => fmtDateTime(d);

type OrdersTabKey = "orders" | "cart" | "account" | "card";

const ORDERS_TAB_KEYS: OrdersTabKey[] = ["orders", "cart", "account", "card"];

export default function SellerOrdersTabs({
  orders,
  sellerId,
  sellerName,
  cartItems,
  orderFormAvailable,
  orderFormVisible,
  socialSales = [],
  shippingAlimtalkEnabled = false,
  orderPlacedAlimtalkEnabled = true,
  initialTab,
  initialQuery = "",
  channelRoom = false,
}: Props) {
  const { appAlert } = useAppDialog();
  const toast = useToast();
  // 2026-12-09 채널 방송실은 주문서(계좌 입금·카드 결제)를 만들 수 없어 그 두 탭을 두지 않는다(장바구니 탭은 둔다)
  const roomTabs: OrdersTabKey[] = ["orders", "cart"];
  const allowedTabs = channelRoom ? roomTabs : ORDERS_TAB_KEYS;
  const startTab: OrdersTabKey = allowedTabs.includes(initialTab as OrdersTabKey) ? (initialTab as OrdersTabKey) : "orders";
  const [tab, setTab] = useState<OrdersTabKey>(startTab);
  // 배송 시작 알림톡 스위치 — 주문관리·계좌·카드 탭이 같은 값을 쓰므로 탭 바깥(공통 영역)에 둔다
  const [shipAlimtalk, setShipAlimtalk] = useState<boolean>(shippingAlimtalkEnabled);
  const [shipAlimtalkBusy, setShipAlimtalkBusy] = useState(false);
  // 주문 접수 알림톡 스위치 — 결제 완료 시 셀러 본인에게 보내는 알림 (셀러 크레딧 차감)
  const [orderAlimtalk, setOrderAlimtalk] = useState<boolean>(orderPlacedAlimtalkEnabled);
  const [orderAlimtalkBusy, setOrderAlimtalkBusy] = useState(false);
  // 간편 상품 등록방식 선택 — 페이지로 나가지 않고 이 화면 위에 띄운다
  const [quickProductOpen, setQuickProductOpen] = useState(false);

  /* ── 알림톡 스위치 — 셀러 설정(SellerProfile)에 저장. 실패하면 스위치를 되돌린다 ── */
  const saveAlimtalkSwitch = async (
    field: "shippingAlimtalkEnabled" | "orderPlacedAlimtalkEnabled",
    next: boolean,
    setValue: (v: boolean) => void,
    setBusy: (v: boolean) => void,
    successMessage: string,
  ) => {
    setValue(next);
    setBusy(true);
    try {
      const res = await roomFetch("/api/seller/settings", {
        method: "PUT",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ [field]: next }),
      });
      if (!res.ok) {
        const d = await res.json().catch(() => ({}));
        throw new Error(d.error || "설정을 저장하지 못했습니다.");
      }
      toast.success(successMessage);
    } catch (e: any) {
      setValue(!next);
      await appAlert({ type: "warning", title: "설정을 저장하지 못했습니다", message: e.message });
    } finally {
      setBusy(false);
    }
  };

  const toggleShipAlimtalk = (next: boolean) => {
    if (shipAlimtalkBusy) return;
    return saveAlimtalkSwitch(
      "shippingAlimtalkEnabled", next, setShipAlimtalk, setShipAlimtalkBusy,
      next
        ? "송장을 넣고 처음 배송중이 될 때 구매자에게 배송 시작 알림톡을 보냅니다."
        : "배송 시작 알림톡을 보내지 않습니다.",
    );
  };

  const toggleOrderAlimtalk = (next: boolean) => {
    if (orderAlimtalkBusy) return;
    return saveAlimtalkSwitch(
      "orderPlacedAlimtalkEnabled", next, setOrderAlimtalk, setOrderAlimtalkBusy,
      next ? "결제가 완료되면 주문 접수 알림톡을 받습니다." : "주문 접수 알림톡을 받지 않습니다.",
    );
  };

  // 장바구니 (삭제 시 목록·탭 건수 반영 위해 로컬 상태로 관리)
  const [cartList, setCartList] = useState<CartItem[]>(cartItems);
  useEffect(() => setCartList(cartItems), [cartItems]);

  // 소셜주문서 (탭 건수 표시 위해 부모에서 조회)
  const [socialOrders, setSocialOrders] = useState<SocialOrder[]>([]);
  const [socialLoading, setSocialLoading] = useState(true);
  const [socialErr, setSocialErr] = useState<string | null>(null);
  const [socialReload, setSocialReload] = useState(0);

  // 주문서 갱신(금액 입력·상태 변경 등)을 목록에 즉시 반영
  const patchSocialOrder = (id: string, patch: Partial<SocialOrder>) =>
    setSocialOrders((prev) => prev.map((o) => (o.id === id ? { ...o, ...patch } : o)));

  const accountOrders = useMemo(
    () => socialOrders.filter((o) => (o.orderType || ORDER_TYPE.ACCOUNT) !== ORDER_TYPE.CARD),
    [socialOrders],
  );
  const cardOrders = useMemo(
    () => socialOrders.filter((o) => o.orderType === ORDER_TYPE.CARD),
    [socialOrders],
  );

  useEffect(() => {
    let alive = true;
    setSocialLoading(true);
    setSocialErr(null);
    (async () => {
      try {
        const res = await roomFetch(`/api/social-orders?sellerId=${encodeURIComponent(sellerId)}`);
        const data = await res.json().catch(() => ({}));
        if (!res.ok) throw new Error(data.error || "조회에 실패했습니다.");
        if (alive) setSocialOrders(data.orders || []);
      } catch (e: any) {
        if (alive) setSocialErr(e.message || "조회에 실패했습니다.");
      } finally {
        if (alive) setSocialLoading(false);
      }
    })();
    return () => {
      alive = false;
    };
  }, [sellerId, socialReload]);

  // 주문관리 탭에서 배송 처리한 결과를 탭 이동 후에도 목록에 반영한다.
  const [deliveryOverrides, setDeliveryOverrides] = useState<Record<string, DeliveryUpdate>>({});
  const ordersWithDelivery = useMemo(
    () => orders.map((o) => (o && deliveryOverrides[o.id] ? { ...o, ...deliveryOverrides[o.id] } : o)),
    [orders, deliveryOverrides],
  );

  // 계좌이체 주문서로 입금 확인된 금액 (모니터링 전용).
  // ★ 정산·출금과 무관한 돈이라 매출 카드와는 분리해서 보여준다.
  const accountDeposit = useMemo(() => {
    const sum = summarizeAccountDeposits(socialOrders as any);
    return { total: sum.total, count: sum.count, today: accountDepositToday(socialOrders as any) };
  }, [socialOrders]);

  const allTabItems: TabItem<OrdersTabKey>[] = [
    { key: "orders", label: "주문관리", icon: <Icon name="File" size={15} />, count: orders.length },
    { key: "cart", label: "장바구니", icon: <Icon name="Cart" size={15} />, count: cartList.length },
    {
      key: "account",
      label: "계좌 입금 주문서",
      icon: <Icon name="SnsDm_icon" size={15} />,
      count: socialLoading ? undefined : accountOrders.length,
    },
    {
      key: "card",
      label: "카드 결제 주문서",
      icon: <Icon name="CreditCard_icon" size={15} />,
      count: socialLoading ? undefined : cardOrders.length,
    },
  ];
  const tabItems = allTabItems.filter((t) => allowedTabs.includes(t.key));

  return (
    <div>
      <PageHeader
        title="주문 관리"
        description={channelRoom ? "이 방송실 방송에서 들어온 주문을 확인하고 배송·취소를 처리해요" : "일반 주문·장바구니·셀러샵 주문서를 한 곳에서 확인하고 처리해요"}
        actions={
          // 페이지로 나가지 않고 이 자리에서 연다 — PC 는 가운데 팝업, 모바일은 아래에서 올라오는 시트
          channelRoom ? undefined : <Button variant="secondary" icon={<PackagePlus size={16} strokeWidth={1.8} />} onClick={() => setQuickProductOpen(true)}>
            주문서 설정
          </Button>
        }
      />

      {/* 배송 시작 알림톡 스위치 — 주문관리·계좌·카드 탭 공통 설정 (처음 배송중이 될 때 한 번) */}
      <div className="flex items-center justify-between gap-3 rounded-xl border border-gray-100 bg-white px-4 py-2.5 mb-2">
        <div className="min-w-0">
          <p className="flex items-center gap-1.5 text-[13px] font-bold text-gray-700">
            <Truck size={14} className="text-brand-500 shrink-0" /> 배송 시작 알림톡 보내기
          </p>
          <p className="text-[11px] text-gray-400 mt-0.5 leading-relaxed">
            송장을 넣고 처음 &apos;배송중&apos; 이 될 때 구매자에게 알림톡을 한 번 보냅니다(일반 주문·주문서 공통). 건당 알림톡 요금이 듭니다.
          </p>
        </div>
        <Switch
          checked={shipAlimtalk}
          loading={shipAlimtalkBusy}
          label="배송 시작 알림톡 보내기"
          onChange={toggleShipAlimtalk}
        />
      </div>

      {/* 주문 접수 알림톡 스위치 — 결제 완료 시 셀러 본인에게 보내는 알림 (셀러 크레딧 차감) */}
      <div className="flex items-center justify-between gap-3 rounded-xl border border-gray-100 bg-white px-4 py-2.5 mb-4">
        <div className="min-w-0">
          <p className="flex items-center gap-1.5 text-[13px] font-bold text-gray-700">
            <Bell size={14} className="text-brand-500 shrink-0" /> 주문 접수 알림톡 받기
          </p>
          <p className="text-[11px] text-gray-400 mt-0.5 leading-relaxed">
            구매자가 결제를 마치면 내 휴대폰으로 알림톡을 보냅니다. 건당 알림톡 요금이 듭니다.
          </p>
        </div>
        <Switch
          checked={orderAlimtalk}
          loading={orderAlimtalkBusy}
          label="주문 접수 알림톡 받기"
          onChange={toggleOrderAlimtalk}
        />
      </div>

      {/* 탭 4개 — 공용 밑줄형 탭. 숫자는 각 탭의 전체 건수 */}
      <Tabs<OrdersTabKey> className="mb-5" ariaLabel="주문 구분" value={tab} onChange={setTab} items={tabItems} />

      {tab === "orders" ? (
        <OrderManagementClient
          orders={ordersWithDelivery}
          role="SELLER"
          sellers={[{ id: sellerId, name: sellerName }]}
          brands={[]}
          canManageDelivery={true}
          // 채널 방송실은 계좌이체 주문서가 없어 '계좌이체 주문 매출' 칸을 숨긴다
          accountDeposit={channelRoom ? null : accountDeposit}
          accountDepositLoading={socialLoading}
          socialSales={socialSales}
          embedded
          initialSearch={startTab === "orders" ? initialQuery : ""}
          shippingAlimtalkEnabled={shipAlimtalk}
          onDeliveryChange={(id, update) => setDeliveryOverrides((prev) => ({ ...prev, [id]: update }))}
        />
      ) : tab === "cart" ? (
        <CartPanel
          cartItems={cartList}
          sellerName={sellerName}
          onDeleted={(ids) => setCartList((prev) => prev.filter((c) => !ids.includes(c.id)))}
        />
      ) : (
        <SocialOrderPanel
          key={tab}
          orderType={tab === "card" ? ORDER_TYPE.CARD : ORDER_TYPE.ACCOUNT}
          orders={tab === "card" ? cardOrders : accountOrders}
          loading={socialLoading}
          err={socialErr}
          onRetry={() => setSocialReload((n) => n + 1)}
          sellerName={sellerName}
          onDeleted={(ids) => setSocialOrders((prev) => prev.filter((o) => !ids.includes(o.id)))}
          onPatched={patchSocialOrder}
          shippingAlimtalkEnabled={shipAlimtalk}
          initialQuery={tab === startTab ? initialQuery : ""}
        />
      )}

      {/* 간편 상품 등록방식 선택 — PC 팝업 / 모바일 바텀시트 */}
      <QuickProductModal
        open={quickProductOpen}
        onClose={() => setQuickProductOpen(false)}
        orderFormAvailable={orderFormAvailable}
        initialOrderFormVisible={orderFormVisible}
      />
    </div>
  );
}

/* ───────────────── 소셜주문서 패널 ───────────────── */
interface SnsAccount {
  platform: string;
  handle: string;
}
interface SocialOrder {
  id: string;
  productId: string | null;
  productName: string;
  price: number;
  // 셀러샵 주문서 (계좌 입금 / 카드 결제)
  title?: string | null;
  orderType?: string | null;
  amount?: number | null;
  paymentStatus?: string | null;
  shippingStatus?: string | null;
  /** 택배사 — 코드표(lib/courier) 코드 또는 '기타' 로 직접 적은 이름 */
  deliveryCourier?: string | null;
  /** 운송장 번호 */
  deliveryTracking?: string | null;
  /** 송장을 처음 넣은 시각 = 발송일 */
  shippedAt?: string | null;
  payToken?: string | null;
  /** 결제창 연동 — 구매자가 주문서 작성 직후 직접 결제할 수 있는 건 */
  payEnabled?: boolean | null;
  /** 유입 경로 — "MO" 면 평생번호 구매링크(문자 회신)로 들어온 주문서 */
  orderChannel?: string | null;
  /** 셀러 메모(주문 내역) — 카드는 구매자 결제창에, 계좌는 구매자 주문서(입금 안내)에 보인다 */
  sellerMemo?: string | null;
  paidAt?: string | null;
  cancelStatus?: string | null;
  cancelReason?: string | null;
  cancelRejectReason?: string | null;
  /** 대기 중인 부분취소 요청 (카드결제 주문서 전용) */
  pendingPartialCancel?: { id: string; amount: number; reason: string; status: string } | null;
  /** 부분취소 누적액 (카드결제 주문서 전용 — 0이면 부분취소 없음) */
  partialCancelledAmount?: number | null;
  /** 할부개월 (카드결제 주문서 전용, 일시불 0, 모르면 null) — 할부 건은 부분취소가 거절될 수 있다 */
  installmentMonths?: number | null;
  name: string;
  depositorName?: string;
  address: string;
  phone: string;
  /** 주문서를 작성한 구매자 계정 — 없으면 알림톡을 보낼 수 없다 */
  buyerUserId?: string | null;
  snsAccounts: SnsAccount[];
  snsPlatform?: string | null;
  snsHandle?: string | null;
  snsNickname?: string | null;
  /** QUICK 모드 — 구매자가 고른 간편 상품 (주문 시점 스냅샷) */
  quickProductItems?: {
    id: string;
    name: string;
    price: number;
    quantity: number;
    selectedOptions?: { name: string; label: string; addPrice: number }[];
  }[] | null;
  /** 대기 주문서 — 재고 마감 상태에서 접수만 된 건 (재고를 잡고 있지 않다) */
  isWaiting?: boolean | null;
  /** TEXT 모드 — 구매자가 직접 적은 상품명 */
  productNameText?: string | null;
  status?: string | null;
  quantity?: number | null;
  /** 알림톡을 마지막으로 보낸 시각·횟수 (반복 발송 방지) */
  alimtalkSentAt?: string | null;
  alimtalkSentCount?: number | null;
  createdAt: string;
}

const won = (n: number) => formatPrice(Number(n) || 0);

/** 표의 작은 상태 글자색 (StatusBadge tone 과 같은 계열) */
const STAGE_TEXT_TONE: Record<string, string> = {
  success: "font-semibold text-emerald-600",
  pending: "font-semibold text-brand-700",
  info: "font-semibold text-sky-600",
  danger: "font-semibold text-red-500",
  neutral: "text-gray-400",
  live: "font-semibold text-red-500",
};

/**
 * 셀러가 직접 고를 수 있는 배송 단계 (배송 대기 → 배송 준비중 → 배송중 → 배송 완료).
 * '결제 대기'·'결제 완료' 는 결과로만 정해지므로 여기서 뺀다 — 개별 주문서보기와 같은 규칙.
 */
const DELIVERY_STAGE_OPTIONS = SHIPPING_STATUS_OPTIONS.filter(
  (s) => !isAutoOnlyShippingStatus(s.value),
);

function formatSns(accounts: SnsAccount[]): string {
  if (!accounts || accounts.length === 0) return "-";
  return accounts.map((a) => `${a.platform}: ${a.handle}`).join(" / ");
}

/**
 * 목록에 '택배사 · 송장번호' 를 보여 줄 건인가.
 * 배송중·배송 완료이면서 송장이 있을 때만. 판정은 목록 배지와 같은 orderStatusOf 를 쓴다
 * (미결제 건은 저장값이 어떻든 배송 단계로 인정하지 않으므로 송장도 숨긴다).
 */
function hasVisibleTracking(o: SocialOrder): boolean {
  if (!String(o.deliveryTracking ?? "").trim()) return false;
  const stage = orderStatusOf(o as any);
  return stage === "SHIPPING" || stage === "DELIVERED";
}

/**
 * 삭제해도 되는 주문서인가.
 * 결제·입금이 끝났거나, 배송이 진행됐거나, 취소(부분취소) 요청이 처리 중인 건은
 * 지우면 정산·환불 기록이 끊기므로 목록에서 삭제 버튼을 숨기고 선택 삭제에서도 뺀다.
 */
const SHIPPING_PROGRESSED = ["PREPARING", "SHIPPING", "DELIVERED"];
function canDeleteSocialOrder(o: {
  paymentStatus?: string | null;
  status?: string | null;
  shippingStatus?: string | null;
  cancelStatus?: string | null;
  pendingPartialCancel?: unknown;
}): boolean {
  if (o.paymentStatus === "PAID") return false;
  // 계좌 입금 주문서는 입금 확인 시 status 가 CONFIRMED 가 된다 (취소 완료된 건은 제외)
  if (o.status === "CONFIRMED" && o.cancelStatus !== "COMPLETED") return false;
  if (SHIPPING_PROGRESSED.includes(String(o.shippingStatus ?? ""))) return false;
  if (o.cancelStatus === "REQUESTED") return false;
  // 취소 완료 건은 취소 시점에 이미 재고가 복원됐다. 삭제 API 가 재고를 한 번 더
  // 복원하므로(이중 복원) 화면에서 삭제를 막는다.
  if (o.cancelStatus === "COMPLETED") return false;
  if (o.pendingPartialCancel) return false;
  return true;
}

/** 카드 결제 주문서 진행상태 필터 (결제 + 취소 + 부분취소 통합) */
const PG_STATUS_FILTERS = [
  { value: "", label: "전체" },
  { value: "PAID", label: "결제 완료" },
  { value: "REFUNDED", label: "환불됨" },
  { value: "cancel_requesting", label: "취소 요청중" },
  { value: "cancel_completed", label: "취소 완료" },
  { value: "partial_requesting", label: "부분취소 요청중" },
  { value: "partial_completed", label: "부분취소 완료" },
];

function SocialOrderPanel({
  orders,
  loading,
  err,
  sellerName,
  onDeleted,
  orderType,
  onPatched,
  shippingAlimtalkEnabled,
  onRetry,
  initialQuery = "",
}: {
  orders: SocialOrder[];
  loading: boolean;
  err: string | null;
  sellerName: string;
  onDeleted: (ids: string[]) => void;
  orderType: string;
  onPatched: (id: string, patch: Partial<SocialOrder>) => void;
  /** 송장 저장 시 구매자 배송 시작 알림톡 발송 여부 (주문 관리 상단 공통 스위치 — 상세 모달 안내 문구용) */
  shippingAlimtalkEnabled: boolean;
  /** 목록을 못 불러왔을 때 [다시 시도] */
  onRetry?: () => void;
  /** 처음 열 때 검색어 — 대시보드 '최근 주문'에서 눌러 들어온 주문서 이름 */
  initialQuery?: string;
}) {
  const isCard = orderType === ORDER_TYPE.CARD;
  const LABEL = isCard ? "카드 결제 주문서" : "계좌 입금 주문서";
  const { appConfirm, appAlert, appPrompt } = useAppDialog();
  const [detail, setDetail] = useState<SocialOrder | null>(null);
  const [miniProduct, setMiniProduct] = useState<MiniProduct | null>(null);
  const [showCollect, setShowCollect] = useState(false);

  // ── 알림톡 ────────────────────────────────────────────
  // 카카오 템플릿이 승인·매핑되기 전에는 버튼을 회색 '준비중' 으로 둔다.
  // 관리자가 매핑하고 활성화하면 자동으로 켜진다(코드 수정 불필요).
  const [alimtalk, setAlimtalk] = useState<{
    ready: boolean;
    message: string;
    balance: number;
    costPerMessage: number;
    /** 이 탭에서 실제로 나가는 알림톡 이름 (계좌 탭은 "입금 요청 안내") */
    purposeLabel: string;
  } | null>(null);
  const [sending, setSending] = useState(false);

  useEffect(() => {
    let alive = true;
    // 탭마다 쓰는 템플릿이 다르다 — 계좌 입금 주문서는 입금 요청 안내를 보낸다.
    roomFetch(`/api/seller/shop-orders/alimtalk?orderType=${encodeURIComponent(orderType)}`, {
      cache: "no-store",
    })
      .then((r) => (r.ok ? r.json() : null))
      .then((d) => {
        if (alive && d) {
          setAlimtalk({
            ready: Boolean(d.ready),
            message: String(d.message || ""),
            balance: Number(d.balance) || 0,
            costPerMessage: Number(d.costPerMessage) || 15,
            purposeLabel: String(d.purposeLabel || "주문서 발송"),
          });
        }
      })
      .catch(() => {});
    return () => {
      alive = false;
    };
  }, [orderType]);

  const alimtalkReady = Boolean(alimtalk?.ready);

  /** 준비 안 됐을 때 안내 */
  const showNotReady = async () => {
    await appAlert({
      type: "highlight",
      title: "알림톡 발송 준비 중입니다",
      message:
        (alimtalk?.message ||
          "카카오 템플릿 승인 후 이용하실 수 있습니다.") +
        "\n\n승인이 완료되면 관리자 설정에서 활성화됩니다.",
      confirmText: "알겠습니다",
    });
  };

  /** 알림톡 발송 (개별·일괄 공용) */
  const sendAlimtalk = async (list: SocialOrder[]) => {
    if (sending) return;
    if (!alimtalkReady) {
      await showNotReady();
      return;
    }
    // 입금 안내에는 계좌가 들어간다 — 계좌가 없으면 보낼 내용이 성립하지 않는다
    if (!isCard && bankMissing) {
      await appAlert({
        type: "warning",
        title: "입금 계좌를 먼저 등록해 주세요",
        message:
          "입금 안내 알림톡에는 은행·계좌번호·예금주가 함께 나갑니다.\n" +
          "셀러 설정에서 계좌를 등록한 뒤 다시 보내주세요.",
        confirmText: "알겠습니다",
      });
      return;
    }

    const { sendable, blocked, recentlySent } = summarizeTargets(list as any);
    if (sendable.length === 0) {
      await appAlert({
        type: "warning",
        title: "보낼 수 있는 주문서가 없습니다",
        message:
          blocked.length > 0
            ? blocked.slice(0, 5).map((b) => `· ${b.reason}`).join("\n") +
              (blocked.length > 5 ? `\n· 외 ${blocked.length - 5}건` : "")
            : "금액이 확정된 결제 대기 주문서만 보낼 수 있습니다.",
      });
      return;
    }

    const cost = estimateCost(sendable.length);
    const balance = alimtalk?.balance ?? 0;
    const lines = [
      isCard
        ? `${sendable.length}건에 주문서 알림톡을 보냅니다.`
        : `${sendable.length}건에 입금 안내 알림톡을 보냅니다.`,
      ...(isCard ? [] : ["(등록하신 입금 계좌와 금액이 함께 나갑니다)"]),
      `예상 비용 ${cost.toLocaleString("ko-KR")}원 (건당 ${(alimtalk?.costPerMessage ?? 15)}원)`,
      `남은 크레딧 ${balance.toLocaleString("ko-KR")}건`,
    ];
    if (blocked.length > 0) lines.push("", `${blocked.length}건은 보낼 수 없어 제외됩니다.`);
    if (recentlySent.length > 0) {
      lines.push("", `${recentlySent.length}건은 최근에 이미 보냈습니다. 다시 보낼까요?`);
    }

    const okToSend = await appConfirm({
      title: "알림톡을 발송할까요?",
      message: lines.join("\n"),
      type: "confirm",
      confirmText: "발송",
      cancelText: "취소",
    });
    if (!okToSend) return;

    setSending(true);
    try {
      const res = await roomFetch("/api/seller/shop-orders/alimtalk", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ ids: sendable.map((o) => o.id) }),
      });
      const data = await res.json().catch(() => ({}));

      if (data?.notReady) {
        await showNotReady();
        return;
      }
      if (data?.insufficientBalance) {
        await appAlert({
          type: "warning",
          title: "크레딧이 부족합니다",
          message: String(data.message || "충전 후 다시 보내주세요."),
          confirmText: "확인",
        });
        return;
      }
      if (!res.ok) throw new Error(data.error || "발송에 실패했습니다.");

      // 보낸 건은 목록에도 바로 반영
      const now = new Date().toISOString();
      const okIds = sendable
        .map((o) => o.id)
        .filter((id) => !(data.failed ?? []).some((f: any) => f.id === id));
      for (const id of okIds) {
        const prev = list.find((o) => o.id === id);
        onPatched(id, {
          alimtalkSentAt: now,
          alimtalkSentCount: (prev?.alimtalkSentCount ?? 0) + 1,
        } as Partial<SocialOrder>);
      }

      setAlimtalk((p) =>
        p ? { ...p, balance: Math.max(0, p.balance - (data.sentCount ?? 0)) } : p,
      );
      showToast(String(data.message || "발송했습니다."));
    } catch (e: any) {
      await appAlert({ type: "warning", title: "발송하지 못했습니다", message: e.message });
    } finally {
      setSending(false);
    }
  };

  // 계좌 입금 주문서인데 입금 계좌가 등록돼 있지 않으면 구매자가 돈을 보낼 수 없다.
  // 주문서가 쌓이기 전에 셀러가 알아채도록 경고한다.
  const [bankMissing, setBankMissing] = useState(false);
  useEffect(() => {
    if (isCard) return;
    let alive = true;
    roomFetch("/api/seller/bank-account", { cache: "no-store" })
      .then((r) => (r.ok ? r.json() : null))
      .then((d) => {
        if (alive) setBankMissing(Boolean(d) && !d.bankAccount);
      })
      .catch(() => {});
    return () => {
      alive = false;
    };
  }, [isCard]);

  // 선택 삭제
  const [selected, setSelected] = useState<Set<string>>(new Set());
  const [deleting, setDeleting] = useState(false);
  const [cancelBusy, setCancelBusy] = useState<string | null>(null);

  // 처리 결과 알림 — 공용 토스트(상단 가운데)
  const toast = useToast();
  const showToast = (msg: string) => toast.success(msg);

  /* ── 카드 결제 주문서 취소 요청 (셀러 → 관리자 승인 후 PG 취소) ── */
  const handleCancelRequest = async (o: SocialOrder) => {
    // 출금 가능 금액이 모자라지는 경우 안내만 덧붙인다(취소는 막지 않음)
    const impactNote = await fetchCancelImpactMessage("SOCIAL", o.id);
    const reason = await appPrompt({
      title: "결제 취소를 요청할까요?",
      message: withImpactNote(
        `주문서: ${o.title || o.productName}\n결제 금액: ${won(o.amount ?? o.price)}\n\n관리자 승인 후 환불됩니다. 승인 전까지는 요청을 철회할 수 있습니다.\n요청 즉시 이 금액은 출금 가능 금액에서 제외되며(취소 진행중), 승인 후에도 출금 가능 금액은 더 바뀌지 않습니다.`,
        impactNote,
      ),
      placeholder: "취소 사유 (예: 고객 요청, 상품 품절 등)",
      required: true,
      type: "warning",
      confirmText: "취소 요청",
      cancelText: "닫기",
    });
    if (!reason) return;
    setCancelBusy(o.id);
    try {
      const res = await roomFetch(`/api/social-orders/${encodeURIComponent(o.id)}/cancel`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ action: "request", reason }),
      });
      const data = await res.json().catch(() => ({}));
      if (!res.ok) throw new Error(data.error || "취소 요청에 실패했습니다.");
      onPatched(o.id, { cancelStatus: data.cancelStatus ?? "REQUESTED" });
      showToast("취소 요청이 접수되었습니다. 관리자 승인 후 환불이 진행되며, 취소분은 지금부터 출금 가능 금액에서 제외됩니다.");
    } catch (e: any) {
      await appAlert({ type: "warning", title: "취소 요청 실패", message: e.message });
    } finally {
      setCancelBusy(null);
    }
  };

  /* ── 카드 결제 주문서 취소 요청 철회 (관리자 처리 전에만) ── */
  const handleCancelWithdraw = async (o: SocialOrder) => {
    const ok = await appConfirm({
      title: "취소 요청을 철회하시겠습니까?",
      message: "철회 후에는 필요 시 다시 취소를 요청하실 수 있습니다.",
      type: "warning",
      confirmText: "철회",
      cancelText: "닫기",
    });
    if (!ok) return;
    setCancelBusy(o.id);
    try {
      const res = await roomFetch(`/api/social-orders/${encodeURIComponent(o.id)}/cancel`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ action: "withdraw" }),
      });
      const data = await res.json().catch(() => ({}));
      if (!res.ok) throw new Error(data.error || "철회에 실패했습니다.");
      onPatched(o.id, { cancelStatus: null });
      showToast("취소 요청이 철회되었습니다.");
    } catch (e: any) {
      await appAlert({ type: "warning", title: "철회 실패", message: e.message });
    } finally {
      setCancelBusy(null);
    }
  };

  /* ── 카드 결제 주문서 부분취소 요청 — 금액·사유를 한 화면에서 받는다(주문관리 탭의 부분취소 요청과 같은 폼) ── */
  const [partialTarget, setPartialTarget] = useState<SocialOrder | null>(null);
  const handlePartialCancelRequest = async (o: SocialOrder) => {
    // 이미 승인된 부분취소를 뺀 잔액 기준으로 검사한다 (서버도 같은 기준으로 막는다)
    const remaining = summarizePartialCancel(pcSource(o)).net;
    if (remaining <= 0) {
      await appAlert({ type: "warning", title: "취소할 수 있는 금액이 없습니다", message: "이미 결제 금액 전액이 부분취소되었습니다." });
      return;
    }
    setPartialTarget(o);
  };
  /** 부분취소 요청 전송 — 실패하면 오류 문구를 돌려준다(모달 안에 표시) */
  const submitPartialCancel = async (o: SocialOrder, partialAmount: number, reason: string): Promise<string | null> => {
    setCancelBusy(o.id);
    try {
      const res = await roomFetch(`/api/social-orders/${encodeURIComponent(o.id)}/cancel`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ action: "partial-request", partialAmount, reason }),
      });
      const data = await res.json().catch(() => ({}));
      if (!res.ok) return data.error || "부분취소 요청에 실패했습니다.";
      onPatched(o.id, { pendingPartialCancel: { id: data.request?.id ?? "", amount: partialAmount, reason, status: "REQUESTED" } } as any);
      showToast("부분취소 요청이 접수되었습니다. 관리자 승인 후 환불이 진행됩니다.");
      return null;
    } catch {
      return "부분취소 요청 중 오류가 발생했습니다.";
    } finally {
      setCancelBusy(null);
    }
  };

  /* ── 카드 결제 주문서 부분취소 요청 철회 ── */
  const handlePartialCancelWithdraw = async (o: SocialOrder) => {
    const ok = await appConfirm({
      title: "부분취소 요청을 철회하시겠습니까?",
      message: "철회 후에는 필요 시 다시 부분취소를 요청하실 수 있습니다.",
      type: "warning",
      confirmText: "철회",
      cancelText: "닫기",
    });
    if (!ok) return;
    setCancelBusy(o.id);
    try {
      const res = await roomFetch(`/api/social-orders/${encodeURIComponent(o.id)}/cancel`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ action: "partial-withdraw" }),
      });
      const data = await res.json().catch(() => ({}));
      if (!res.ok) throw new Error(data.error || "철회에 실패했습니다.");
      onPatched(o.id, { pendingPartialCancel: null } as any);
      showToast("부분취소 요청이 철회되었습니다.");
    } catch (e: any) {
      await appAlert({ type: "warning", title: "부분취소 철회 실패", message: e.message });
    } finally {
      setCancelBusy(null);
    }
  };

  // 검색·필터 — 주문서가 쌓이면 목록만으로는 특정 건을 찾을 수 없다.
  const [query, setQuery] = useState(initialQuery);
  // 진행 상태는 한 칸만 고른다 (결제 대기 → … → 배송 완료, 그리고 취소됨)
  const [statusFilter, setStatusFilter] = useState<string>("ALL");
  // 품절주문대기·금액 입력 여부는 진행 상태가 아니라 '성질' 이라 따로 켜고 끈다
  const [waitingFilter, setWaitingFilter] = useState<WaitingFilter>(WAITING_FILTER_ANY);
  const [amountFilter, setAmountFilter] = useState<AmountFilter>(AMOUNT_FILTER_ANY);
  // 진행상태 필터 — 카드 결제 주문서 전용 (결제+취소+부분취소 통합)
  const [pgStatusFilter, setPgStatusFilter] = useState("");
  // 목록 정렬 — 기본은 예전과 같은 '주문완료(접수) 최신순'
  const [sortBy, setSortBy] = useState<OrderSort>(DEFAULT_ORDER_SORT);
  // 기간(접수일 기준) — 주문관리 탭과 같이 날짜를 고른 뒤 '적용' 을 눌러야 걸린다
  const [dateFrom, setDateFrom] = useState("");
  const [dateTo, setDateTo] = useState("");
  const [pendingDateFrom, setPendingDateFrom] = useState("");
  const [pendingDateTo, setPendingDateTo] = useState("");
  const filterOn = hasActiveFilter({
    query,
    status: statusFilter,
    waiting: waitingFilter,
    amount: amountFilter,
    dateFrom,
    dateTo,
  }) || pgStatusFilter !== "";
  // 초기화 버튼은 정렬만 바꿨을 때도 보여 준다 (정렬은 '검색 결과' 문구에는 영향 없음)
  const resetVisible = filterOn || sortBy !== DEFAULT_ORDER_SORT;
  // 모바일에서 접어 둔 필터 패널에 몇 개가 켜져 있는지 (검색어 제외 — 검색창은 늘 보인다)
  const activeFilterCount =
    (statusFilter !== "ALL" ? 1 : 0) +
    (waitingFilter !== WAITING_FILTER_ANY ? 1 : 0) +
    (amountFilter !== AMOUNT_FILTER_ANY ? 1 : 0) +
    (pgStatusFilter !== "" ? 1 : 0) +
    (dateFrom || dateTo ? 1 : 0) +
    (sortBy !== DEFAULT_ORDER_SORT ? 1 : 0);
  const [mobileFiltersOpen, setMobileFiltersOpen] = useState(false);
  // 기간: 고른 날짜가 아직 적용되지 않았는가
  const dateDirty = pendingDateFrom !== dateFrom || pendingDateTo !== dateTo;

  // 목록 배지 — 필터와 똑같은 판정(orderStatusOf)을 써서 둘이 어긋나지 않게 한다
  const stageLabel = (o: SocialOrder) => {
    // 품절주문대기는 진행 상태가 아니라 별도 배지로 보여준다(주문서 칸)
    const v = orderStatusOf(o as any);
    if (v === ORDER_STATUS_CANCELLED) return "취소됨";
    return shippingStatusLabel(v, isCard);
  };
  // 배지 색 — lib/statusLabels 의 주문서 진행 단계 tone 을 그대로 쓴다(공용 StatusBadge 와 같은 색)
  const stageToneKey = (o: SocialOrder) => {
    const v = orderStatusOf(o as any);
    if (v === ORDER_STATUS_CANCELLED) return "neutral" as const;
    return getSocialOrderStatus(v, isCard).tone;
  };
  const stageTone = (o: SocialOrder) => {
    const t = stageToneKey(o);
    return { text: STAGE_TEXT_TONE[t], chip: STATUS_TONE_CLASS[t] };
  };
  const resetFilters = () => {
    setQuery("");
    setStatusFilter("ALL");
    setWaitingFilter(WAITING_FILTER_ANY);
    setAmountFilter(AMOUNT_FILTER_ANY);
    setPgStatusFilter("");
    setSortBy(DEFAULT_ORDER_SORT);
    setDateFrom(""); setDateTo("");
    setPendingDateFrom(""); setPendingDateTo("");
  };

  // 화면·엑셀·PDF 모두 걸러진 목록을 쓴다 (보이는 것과 내려받는 것이 같아야 한다)
  const visibleUnsorted = useMemo(() => {
    const base = filterShopOrders(orders, {
      query,
      status: statusFilter,
      waiting: waitingFilter,
      amount: amountFilter,
      dateFrom,
      dateTo,
    });
    if (pgStatusFilter === "partial_requesting") return base.filter((o) => !!o.pendingPartialCancel);
    if (pgStatusFilter === "partial_completed") return base.filter((o) => (o.partialCancelledAmount ?? 0) > 0);
    if (pgStatusFilter === "cancel_requesting") return base.filter((o) => o.cancelStatus === "REQUESTED");
    if (pgStatusFilter === "cancel_completed") return base.filter((o) => o.cancelStatus === "COMPLETED");
    if (pgStatusFilter === "PAID") return base.filter((o) => o.paymentStatus === "PAID");
    if (pgStatusFilter === "REFUNDED") return base.filter((o) => o.paymentStatus === "REFUNDED");
    return base;
  }, [orders, query, statusFilter, waitingFilter, amountFilter, pgStatusFilter, dateFrom, dateTo]);

  /**
   * 화면에 보여줄 최종 목록 — 거른 뒤 정렬한다.
   * ★ 엑셀·인쇄·모아보기·금액 일괄입력이 모두 이 목록을 쓰므로,
   *   보이는 순서와 내려받는 순서가 언제나 같다.
   */
  const visible = useMemo(() => sortShopOrders(visibleUnsorted, sortBy), [visibleUnsorted, sortBy]);

  // 목록 페이지네이션 (페이지당 20건) — 화면 표시만 나눈다.
  // 엑셀·인쇄·모아보기·전체 선택은 예전처럼 걸러진 전체 목록(visible)을 쓴다.
  const {
    pageItems: pageOrders,
    page: orderPage,
    setPage: setOrderPage,
    totalPages: orderTotalPages,
  } = usePagination(visible, 20);
  // 검색·필터·정렬을 바꾸면 1페이지부터 다시 본다
  useEffect(() => {
    setOrderPage(1);
  }, [query, statusFilter, waitingFilter, amountFilter, pgStatusFilter, sortBy, dateFrom, dateTo, setOrderPage]);

  // 지금 보이는 목록 중 금액이 정해진 건수 — 모아보기 상단 안내에 쓴다
  const amountFilled = useMemo(
    () => visible.filter((o) => hasAmountEntered(o as any)).length,
    [visible],
  );

  // 품절주문대기 건수 — 거르기 버튼에 숫자로 보여준다(전체 기준)
  const waitingCount = useMemo(
    () => orders.filter((o) => isWaitingOrder(o as any)).length,
    [orders],
  );

  // 주문서 번호는 '전체 목록' 기준으로 고정한다 — 검색해도 #번호가 바뀌지 않게.
  const orderNo = useMemo(() => {
    const m = new Map<string, number>();
    orders.forEach((o, i) => m.set(o.id, orders.length - i));
    return m;
  }, [orders]);
  const noOf = (id: string) => orderNo.get(id) ?? 0;

  // 필터를 바꾸면 화면에서 사라진 주문서의 선택은 풀어 준다 (안 보이는 건 삭제 사고 방지)
  useEffect(() => {
    setSelected((prev) => {
      if (prev.size === 0) return prev;
      const ids = new Set(visible.map((o) => o.id));
      const next = new Set(Array.from(prev).filter((id) => ids.has(id)));
      return next.size === prev.size ? prev : next;
    });
  }, [visible]);

  // 금액 일괄 입력 대상 — 결제(입금) 대기 건만.
  // 이미 결제된 건의 금액이 바뀌면 정산이 어긋나므로 애초에 넣지 않는다.
  //
  // ★ 품절주문대기 건도 뺀다.
  //   금액을 넣으면 구매자에게 '금액이 확정됐다' 는 알림이 가고 입금을 하게 되는데,
  //   재고가 없는 상태에서 돈을 먼저 받는 모양이 된다. 재고 알림을 받고 구매자가
  //   주문을 진행한 뒤에 금액을 넣는 것이 순서다.
  //   (예전에는 진행 상태 판정이 품절주문대기를 가려 자동으로 빠졌는데,
  //    그 판정을 분리하면서 여기서 명시적으로 걸러야 한다)
  const editable = useMemo(
    () =>
      visible.filter(
        (o) =>
          orderStatusOf(o as any) === SHIPPING_STATUS_AWAITING && !isWaitingOrder(o as any),
      ),
    [visible],
  );

  // 일괄 배송 관리 대상 — 결제(입금)가 확인된 건만.
  // 결제 전에는 배송 단계로 넘어갈 수 없고(서버도 막는다), 취소된 건도 손댈 수 없다.
  // 판정은 목록 배지·필터와 같은 함수(canChooseDeliveryStage)를 써서 어긋나지 않게 한다.
  const shippable = useMemo(
    () => visible.filter((o) => canChooseDeliveryStage(o as any)),
    [visible],
  );

  const allSelected = visible.length > 0 && selected.size === visible.length;
  const toggleAll = () => setSelected(allSelected ? new Set() : new Set(visible.map((o) => o.id)));
  // 표 머리글 체크박스 — 지금 보이는 페이지(최대 20건)만 선택/해제한다.
  // (안 보이는 다른 페이지 건까지 한 번에 선택돼 일괄 삭제 사고가 나지 않게)
  const pageAllSelected = pageOrders.length > 0 && pageOrders.every((o) => selected.has(o.id));
  const togglePage = () =>
    setSelected((prev) => {
      const next = new Set(prev);
      pageOrders.forEach((o) => (pageAllSelected ? next.delete(o.id) : next.add(o.id)));
      return next;
    });
  const toggleOne = (id: string) =>
    setSelected((prev) => {
      const next = new Set(prev);
      next.has(id) ? next.delete(id) : next.add(id);
      return next;
    });

  // 공통 삭제 실행 (선택/개별 공용)
  const performDelete = async (ids: string[]) => {
    setDeleting(true);
    try {
      const res = await roomFetch("/api/social-orders", {
        method: "DELETE",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ ids }),
      });
      const data = await res.json();
      if (!res.ok) {
        await appAlert(data.error || "삭제에 실패했습니다.");
        return;
      }
      onDeleted(ids);
      setSelected((prev) => {
        const next = new Set(prev);
        ids.forEach((id) => next.delete(id));
        return next;
      });
      showToast(`${data.count ?? ids.length}건이 삭제되었습니다.`);
    } catch {
      await appAlert("삭제 처리 중 오류가 발생했습니다.");
    } finally {
      setDeleting(false);
    }
  };

  const handleDeleteSelected = async () => {
    if (deleting) return;
    if (selected.size === 0) {
      toast.info(`삭제할 ${LABEL}를 선택해주세요.`);
      return;
    }
    const picked = visible.filter((o) => selected.has(o.id));
    const ids = picked.filter((o) => canDeleteSocialOrder(o)).map((o) => o.id);
    const skipped = picked.length - ids.length;
    if (ids.length === 0) {
      await appAlert({
        type: "warning",
        title: "삭제할 수 있는 주문서가 없습니다",
        message:
          "결제(입금)가 끝났거나 배송·취소가 진행 중인 주문서는 삭제할 수 없습니다.\n" +
          "정산·환불 기록을 지키기 위해서입니다.",
      });
      return;
    }
    const ok = await appConfirm({
      title: "정말로 삭제하시겠습니까?",
      message:
        `선택한 ${LABEL} ${ids.length}건을 삭제합니다.\n삭제된 주문서는 복구할 수 없어요.` +
        (skipped > 0
          ? `\n\n결제(입금) 완료·배송 진행·취소 진행 중인 ${skipped}건은 삭제할 수 없어 제외됩니다.`
          : ""),
      type: "warning",
      confirmText: "삭제",
      cancelText: "취소",
    });
    if (!ok) return;
    await performDelete(ids);
  };

  const handleDeleteOne = async (order: SocialOrder) => {
    if (deleting) return;
    if (!canDeleteSocialOrder(order)) return;
    const ok = await appConfirm({
      title: "정말로 삭제하시겠습니까?",
      message: `'${order.name}' 님의 ${LABEL}를 삭제합니다.\n삭제된 주문서는 복구할 수 없어요.`,
      type: "warning",
      confirmText: "삭제",
      cancelText: "취소",
    });
    if (!ok) return;
    await performDelete([order.id]);
  };

  const [excelBusy, setExcelBusy] = useState(false);
  const downloadExcel = async () => {
    if (excelBusy) return;
    setExcelBusy(true);
    try {
    const XLSX = await import("xlsx");
    const rows = visible.map((o) => ({
      번호: noOf(o.id),
      제출일: formatDateTime(o.createdAt),
      주문서제목: o.title || o.productName,
      금액: o.amount ?? (o.productId ? o.price : ""),
      // 부분취소가 있으면 '얼마 취소됐고 얼마 남았는지' 도 함께 내려받는다
      부분취소: (o.partialCancelledAmount ?? 0) > 0 ? o.partialCancelledAmount : "",
      "부분취소 요청중": o.pendingPartialCancel ? o.pendingPartialCancel.amount : "",
      실결제:
        (o.partialCancelledAmount ?? 0) > 0
          ? summarizePartialCancel(pcSource(o)).net
          : "",
      구매자명: o.name,
      입금자명: o.depositorName || o.name,
      연락처: o.phone,
      배송지: o.address,
      "SNS 계정": formatSns(o.snsAccounts),
      // 택배 송장 — 기존 열 순서를 지키려고 맨 뒤에 붙인다
      택배사: courierLabel(o.deliveryCourier),
      송장번호: o.deliveryTracking || "",
      배송상태: stageLabel(o),
    }));
    const ws = XLSX.utils.json_to_sheet(rows);
    // 열 수(15)에 맞춘 폭 — 번호·제출일·주문서제목·금액·부분취소·부분취소요청중·실결제·구매자명·입금자명·연락처·배송지·SNS 계정·택배사·송장번호·배송상태
    ws["!cols"] = [
      { wch: 6 }, { wch: 18 }, { wch: 24 }, { wch: 12 }, { wch: 12 },
      { wch: 14 }, { wch: 12 }, { wch: 12 }, { wch: 12 }, { wch: 16 },
      { wch: 40 }, { wch: 30 }, { wch: 14 }, { wch: 18 }, { wch: 12 },
    ];
    const wb = XLSX.utils.book_new();
    XLSX.utils.book_append_sheet(wb, ws, LABEL);
    const today = new Date().toISOString().slice(0, 10);
    XLSX.writeFile(wb, `${LABEL.replace(/ /g, "")}_${sellerName}_${today}.xlsx`);
    } catch {
      await appAlert({ type: "warning", title: "엑셀을 만들지 못했습니다", message: "잠시 후 다시 시도해 주세요." });
    } finally {
      setExcelBusy(false);
    }
  };

  // PDF 출력: 각 소셜주문서를 한 장(page-break)으로 구성 → 브라우저 window.print()로 인쇄/PDF 저장
  const downloadPDF = () => {
    const w = window.open("", "_blank");
    if (!w) {
      void appAlert({
        type: "warning",
        title: "인쇄 창을 열 수 없습니다",
        message: "팝업이 차단되어 인쇄 창을 열 수 없습니다. 브라우저에서 팝업을 허용해 주세요.",
      });
      return;
    }
    w.document.write(buildSocialSheetsHtml(visible, sellerName, true, LABEL, noOf));
    w.document.close();
  };

  if (loading) {
    return <LoadingState label={`${LABEL}를 불러오는 중...`} />;
  }

  if (err) {
    return <ErrorState message={err} onRetry={onRetry} />;
  }

  if (orders.length === 0) {
    return (
      <EmptyState
        icon={<Sparkles size={24} />}
        title={`접수된 ${LABEL}가 없습니다`}
        description={`구매자가 셀러샵에서 작성한 ${LABEL}가 여기에 표시됩니다`}
      />
    );
  }

  return (
    <div>
      {/* 요약 한 줄 — 주문관리 탭과 같은 자리·모양 */}
      <p className="text-xs sm:text-sm text-gray-500 mb-3">
        {filterOn ? (
          <>{LABEL} {orders.length}건 중 <b className="text-gray-800">{visible.length}</b>건을 찾았습니다 · 엑셀·출력은 지금 보이는 결과만 내려받습니다</>
        ) : (
          <>{LABEL} 총 <b className="text-gray-800">{orders.length}</b>건</>
        )}
      </p>

      {/* 입금 계좌 미등록 경고 — 구매자가 입금할 곳이 없는 상태다 */}
      {!isCard && bankMissing && (
        <div className="flex items-start gap-2 rounded-xl border border-red-200 bg-red-50 px-4 py-3 mb-3">
          <AlertTriangle size={15} className="text-red-500 mt-0.5 shrink-0" />
          <div className="min-w-0">
            <p className="text-[12.5px] font-bold text-red-700">입금 계좌가 등록되지 않았습니다</p>
            <p className="text-[11.5px] text-red-600/90 mt-0.5 leading-relaxed">
              구매자가 주문서에서 입금할 계좌를 볼 수 없습니다. 지금 등록해 주세요.
            </p>
            <a
              href="/seller/settings"
              className={buttonClass("danger", "sm", { className: "mt-2" })}
            >
              계좌 등록하러 가기
            </a>
          </div>
        </div>
      )}

      {/* 검색 · 필터 */}
      <FilterPanel>
        <FilterSearchInput
          value={query}
          onChange={setQuery}
          placeholder={isCard ? "구매자 · 연락처 · 주소 · 상품명으로 검색" : "구매자 · 연락처 · 주소 · 입금자명으로 검색"}
        />

        {/* 모바일 — 필터가 화면을 다 차지하지 않도록 접어 두고 버튼으로 펼친다 (PC 는 항상 펼침) */}
        <div className="flex items-center gap-2 mt-2 sm:hidden">
          <button
            type="button"
            onClick={() => setMobileFiltersOpen((v) => !v)}
            aria-expanded={mobileFiltersOpen}
            className={`inline-flex min-h-9 items-center gap-1.5 rounded-lg border px-3 text-[12px] font-bold transition-colors ${
              mobileFiltersOpen || activeFilterCount > 0
                ? "border-brand-300 bg-brand-50 text-brand-700"
                : "border-gray-200 bg-white text-gray-600"
            }`}
          >
            <SlidersHorizontal size={13} />
            필터{mobileFiltersOpen ? " 접기" : ""}
            {activeFilterCount > 0 && (
              <span className="inline-flex min-w-[18px] h-[18px] items-center justify-center rounded-full bg-brand-600 px-1 text-[11px] font-bold text-white">
                {activeFilterCount}
              </span>
            )}
          </button>
          {resetVisible && !mobileFiltersOpen && <FilterResetButton onClick={resetFilters} />}
        </div>

        <div className={mobileFiltersOpen ? "" : "hidden sm:block"}>
        {/* 기간 — 주문관리 탭과 같은 조작(날짜 고르고 '적용'). 접수일시 기준으로 거른다 */}
        <FilterRow label="기간" icon={<Icon name="Calendar" size={11} />}>
          <BrandDateInput value={pendingDateFrom} onChange={setPendingDateFrom} ariaLabel="시작일" />
          <span className="text-[11px] text-gray-300">~</span>
          <BrandDateInput value={pendingDateTo} onChange={setPendingDateTo} ariaLabel="종료일" />
          {/* 날짜를 골랐지만 아직 적용 전이면 버튼을 채워서 눈에 띄게, 적용 후에는 '적용됨' */}
          <FilterPill
            active={dateDirty}
            tone="amber"
            onClick={() => { setDateFrom(pendingDateFrom); setDateTo(pendingDateTo); }}
            title={dateDirty ? "고른 기간을 목록에 적용합니다" : undefined}
          >
            {!dateDirty && (dateFrom || dateTo) ? (
              <span className="inline-flex items-center gap-0.5"><CheckIcon size={11} /> 적용됨</span>
            ) : (
              "적용"
            )}
          </FilterPill>
          <span className="text-[11px] text-gray-400">
            {dateDirty ? "적용을 눌러야 목록에 반영됩니다" : "접수일 기준"}
          </span>
        </FilterRow>

        {/* 정렬 — 카드·계좌 두 탭 모두. 기본은 예전과 같은 '주문완료 최신순' */}
        <div className="flex flex-wrap items-center gap-1.5 mt-3">
          <span className="inline-flex items-center gap-1 text-[11px] font-bold text-gray-400 mr-0.5">
            <ArrowUpDown size={11} /> 정렬
          </span>
          <select
            value={sortBy}
            onChange={(e) => setSortBy(e.target.value as OrderSort)}
            aria-label="주문서 정렬"
            className="rounded-full border border-gray-200 bg-white px-2.5 py-1 text-[11.5px] font-bold text-gray-600 outline-none focus:border-brand-300 focus:ring-1 focus:ring-brand-200"
          >
            {ORDER_SORT_OPTIONS.map((o) => (
              <option key={o.value} value={o.value}>
                {o.label}
              </option>
            ))}
          </select>
          {/* 결제완료순에서는 아직 결제 안 된 건이 뒤로 간다는 것을 알려 준다 */}
          {(sortBy === "PAID_DESC" || sortBy === "PAID_ASC") && (
            <span className="text-[11px] text-gray-400">
              {isCard ? "결제" : "입금"} 전 주문서는 뒤로 갑니다
            </span>
          )}
        </div>

        {/* 진행 상태 — 한 칸만 고른다 (결제/입금 필터와 배송 필터를 하나로 합침) */}
        <FilterRow label="진행 상태">
          <FilterPillGroup
            value={statusFilter}
            onChange={setStatusFilter}
            options={ORDER_STATUS_FILTERS.map((f) => ({ value: f.value, label: orderStatusFilterLabel(f.label, isCard) }))}
          />
        </FilterRow>

        {/* 진행상태 — 카드 결제 주문서 탭 전용 (결제+취소+부분취소 통합).
            셀렉박스는 무엇을 고를 수 있는지 열어봐야 알 수 있어 버튼으로 펼쳐 둔다.
            바로 위 '진행 상태'(배송 단계)와 헷갈리지 않게 '결제·취소' 로 이름을 나눴다. */}
        {isCard && (
          <FilterRow label="결제·취소">
            <FilterPillGroup
              value={pgStatusFilter}
              onChange={setPgStatusFilter}
              options={PG_STATUS_FILTERS}
            />
          </FilterRow>
        )}

        {/* 세부 조건 — 진행 상태가 아닌 '성질' 로 거른다. 위 진행 상태와 함께 걸린다.
            품절주문대기는 단계가 아니라 재고를 못 잡았다는 뜻이라 여기에 둔다. */}
        <FilterRow label="세부 조건" icon={<Hourglass size={11} />}>
          {/* 품절주문대기 버튼은 실제로 그런 건이 있을 때만 보여준다.
              재고는 '간편 상품' 에서만 쓰므로, 상품명 미입력·직접 입력 셀러에게는
              눌러도 항상 0건인 버튼이 자리만 차지했다.
              ★ 현재 설정이 아니라 '실제 데이터' 로 판단한다 —
                간편 상품으로 운영하다 다른 방식으로 바꾸면 이미 쌓인 대기 건이 남는데,
                설정 기준으로 숨기면 그 건들을 걸러볼 방법이 사라진다.
              ★ 이미 켜 둔 상태면 0건이 되어도 버튼을 남긴다 — 끌 방법이 없어지면 안 된다. */}
          {(waitingCount > 0 || waitingFilter !== WAITING_FILTER_ANY) &&
            WAITING_FILTERS.map((f) => {
              const on = waitingFilter === f.value;
              return (
                <FilterPill
                  key={f.value}
                  active={on}
                  tone="amber"
                  // 같은 것을 다시 누르면 꺼진다 — 둘은 서로 반대라 하나만 켜진다
                  onClick={() => setWaitingFilter(on ? WAITING_FILTER_ANY : f.value)}
                >
                  {f.label}
                  {f.value === WAITING_FILTER_ONLY && waitingCount > 0 ? ` ${waitingCount}` : ""}
                </FilterPill>
              );
            })}

          {AMOUNT_FILTERS.map((f) => {
            const on = amountFilter === f.value;
            return (
              <FilterPill
                key={f.value}
                active={on}
                // 같은 것을 다시 누르면 꺼진다 — 둘은 서로 반대라 하나만 켜진다
                onClick={() => setAmountFilter(on ? AMOUNT_FILTER_ANY : f.value)}
              >
                {f.label}
              </FilterPill>
            );
          })}

          {resetVisible && <FilterResetButton onClick={resetFilters} />}
        </FilterRow>
        </div>

        {/* 내려받기 · 출력 — 4개 탭 공통 모양 (모아보기 안에서 금액 일괄 입력·일괄 배송 관리) */}
        <div className="flex flex-wrap items-center gap-2 mt-3 pt-3 border-t border-gray-100">
          <Button
            variant="secondary"
            size="sm"
            icon={<List size={14} />}
            onClick={() => setShowCollect(true)}
            title={`금액 일괄 입력 · ${isCard ? "메모" : "주문 내역"} · 일괄 배송 관리`}
          >
            주문서 모아보기
            {editable.length > 0 && (
              <span className="ml-0.5 rounded-full bg-brand-100 px-1.5 text-[11px] font-bold text-brand-700">
                금액 입력 {editable.length}
              </span>
            )}
          </Button>
          <Button
            variant="secondary"
            size="sm"
            icon={<Icon name="Download" size={14} />}
            loading={excelBusy}
            onClick={downloadExcel}
          >
            엑셀 다운로드
          </Button>
          <Button size="sm" icon={<Printer size={14} />} onClick={downloadPDF}>
            주문서 출력
          </Button>
          <span className="text-[11px] text-gray-400">현재 목록 {visible.length}건</span>
        </div>
      </FilterPanel>

      {/* 검색 결과 없음 */}
      {visible.length === 0 ? (
        <NoFilterResult message={`조건에 맞는 ${LABEL}가 없습니다`} onReset={resetFilters} />
      ) : (
      <>

      {/* 선택/일괄 작업 — 모바일은 선택 정보와 버튼을 두 줄로 분리해 눌림·줄바꿈을 막는다 */}
      <div className="flex flex-col gap-2 mb-3 sm:flex-row sm:items-center sm:justify-between">
        <label className="flex min-h-9 items-center gap-2 text-[12px] font-semibold text-gray-500 cursor-pointer select-none whitespace-nowrap">
          <input
            type="checkbox"
            checked={allSelected}
            onChange={toggleAll}
            className="w-4 h-4 rounded accent-brand-500"
          />
          검색된 전체 선택
          <span className="text-gray-400 font-normal">
            ({selected.size}/{visible.length}건)
          </span>
        </label>
        <div className="grid w-full grid-cols-2 gap-2 sm:flex sm:w-auto sm:items-center">
          {/* 알림톡 일괄 발송 — 준비 전에는 회색 '준비중' */}
          <button
            onClick={() => {
              // 선택한 것이 있으면 그것만, 없으면 지금 보이는 '결제 대기' 건 전체
              const list = selected.size > 0
                ? visible.filter((o) => selected.has(o.id))
                : editable;
              sendAlimtalk(list);
            }}
            disabled={sending}
            title={alimtalkReady ? undefined : "카카오 템플릿 승인 후 이용하실 수 있습니다"}
            className={`flex min-h-10 w-full items-center justify-center gap-1.5 rounded-lg px-2.5 py-2 text-[12px] font-bold shadow-sm transition-colors disabled:opacity-60 whitespace-nowrap sm:w-auto sm:px-3 ${
              alimtalkReady
                ? "bg-[#FEE500] hover:brightness-95 text-[#3C1E1E] border border-brand-300"
                : "bg-gray-100 border border-gray-200 text-gray-400 cursor-not-allowed"
            }`}
          >
            {sending ? <Loader2 size={13} className="animate-spin" /> : <MessageSquare size={13} />}
            <span className="sm:hidden">{isCard ? "알림톡 발송" : "입금요청 발송"}</span>
            <span className="hidden sm:inline">
              {isCard ? "알림톡 일괄 발송" : "입금요청 알림톡 일괄 발송"}
            </span>
            {!alimtalkReady && (
              <span className="ml-0.5 hidden rounded-full bg-gray-200 px-1.5 py-0.5 text-[9.5px] font-extrabold text-gray-500 min-[390px]:inline-flex">
                준비중
              </span>
            )}
            {alimtalkReady && (selected.size > 0 || editable.length > 0) && (
              <span className="ml-0.5 text-[11px] font-semibold opacity-70">
                {selected.size > 0 ? selected.size : editable.length}
              </span>
            )}
          </button>

          <button
            onClick={handleDeleteSelected}
            disabled={deleting || selected.size === 0}
            className="flex min-h-10 w-full items-center justify-center gap-1.5 rounded-lg border border-red-200 bg-white px-2.5 py-2 text-[12px] font-bold text-red-600 shadow-sm transition-colors hover:bg-red-50 disabled:cursor-not-allowed disabled:opacity-40 whitespace-nowrap sm:w-auto sm:px-3"
          >
            {deleting ? <Loader2 size={13} className="animate-spin" /> : <Trash2 size={13} />}
            선택 삭제
          </button>
        </div>
      </div>

      {/* 테이블 (데스크탑) — 6열로 압축해 한 행이 두 줄로 접히지 않게.
          창이 좁은 노트북에서도 칸이 뭉개지지 않도록 최소 폭을 두고 가로 스크롤을 허용한다.
          (overflow-hidden 이면 넘친 내용이 잘려 보이지 않는다) */}
      <div className="hidden md:block bg-white rounded-2xl border border-gray-100 shadow-sm overflow-x-auto">
        <table className="w-full min-w-[976px] text-sm table-fixed">
          <thead>
            <tr className="bg-gray-50 text-[11px] text-gray-400 uppercase tracking-wide">
              <th className="w-10 py-3 text-center">
                <input
                  type="checkbox"
                  checked={pageAllSelected}
                  onChange={togglePage}
                  aria-label="이 페이지 전체 선택"
                  title="이 페이지 전체 선택"
                  className="w-4 h-4 rounded accent-brand-500 align-middle"
                />
              </th>
              <th className="w-[196px] text-left px-3 py-3 font-semibold whitespace-nowrap">번호 · 일시</th>
              <th className="text-left px-3 py-3 font-semibold whitespace-nowrap">주문서</th>
              <th className="w-[168px] text-left px-3 py-3 font-semibold whitespace-nowrap">주문자</th>
              <th className="text-left px-3 py-3 font-semibold whitespace-nowrap">배송지</th>
              <th className="w-[208px] text-center px-2.5 py-3 font-semibold whitespace-nowrap">SNS · 상태/처리</th>
            </tr>
          </thead>
          <tbody>
            {pageOrders.map((o) => (
              <tr key={o.id} className="border-t border-gray-50 hover:bg-brand-50/30 align-middle">
                <td className="text-center px-3 py-3">
                  <input
                    type="checkbox"
                    checked={selected.has(o.id)}
                    onChange={() => toggleOne(o.id)}
                    className="w-4 h-4 rounded accent-brand-500 align-middle"
                  />
                </td>

                {/* 번호 · 일시 — 번호와 일시를 줄로 나누고, 일시에는 레이블을 붙여 무슨 시각인지 바로 읽히게 한다 */}
                <td className="px-3 py-3">
                  <p className="font-mono text-xs font-bold text-gray-700 whitespace-nowrap">#{noOf(o.id)}</p>
                  <p className="flex items-center gap-1 text-[11px] mt-1 leading-tight whitespace-nowrap">
                    <CalendarDays size={11} strokeWidth={1.7} className="shrink-0 text-gray-400" />
                    <span className="text-gray-400">접수일시</span>
                    <span className="text-gray-500 tabular-nums">{formatDateTime(o.createdAt)}</span>
                  </p>
                  {/* 결제 완료 시각 — 카드 결제가 끝난 건에만 붙는다 */}
                  {o.paidAt && (
                    <p className="flex items-center gap-1 text-[11px] text-emerald-600 font-semibold mt-0.5 leading-tight whitespace-nowrap">
                      <Clock size={11} strokeWidth={2} className="shrink-0" />
                      <span>{isCard ? "결제 완료" : "입금 완료"}</span>
                      <span className="tabular-nums">{formatDateTime(o.paidAt)}</span>
                    </p>
                  )}
                </td>

                {/* 주문서 — 제목 + 품절주문대기 배지 + 금액
                    배지를 오른쪽 처리 칸(삭제 버튼 아래)에 두었더니 눈에 안 띄었다.
                    어떤 주문서인지 읽는 자리에 함께 붙인다. */}
                <td className="px-3 py-3">
                  <div className="flex items-center gap-1.5 min-w-0">
                    <p className="text-[13px] text-gray-700 truncate" title={o.title || o.productName}>
                      {o.title || o.productName}
                    </p>
                    {isWaitingOrder(o as any) && (
                      <span className="shrink-0 inline-flex items-center gap-0.5 px-1.5 py-0.5 rounded-full bg-brand-100 text-brand-800 ring-1 ring-brand-300 text-[10px] font-bold whitespace-nowrap">
                        <Hourglass size={9} strokeWidth={2.2} /> {WAITING_LABEL}
                      </span>
                    )}
                    {isMoOrder(o) && (
                      <span
                        className="shrink-0 inline-flex items-center gap-0.5 px-1.5 py-0.5 rounded-full bg-sky-100 text-sky-800 ring-1 ring-sky-300 text-[10px] font-bold whitespace-nowrap"
                        title="평생번호 구매링크(문자 회신)로 들어온 주문서"
                      >
                        <Smartphone size={9} strokeWidth={2.2} /> {MO_ORDER_LABEL}
                      </span>
                    )}
                    {hasSellerMemo(o as any) && (
                      <span
                        className="shrink-0 text-gray-300"
                        title={`메모 · ${o.sellerMemo}`}
                        aria-label="메모 있음"
                      >
                        <MessageSquare size={11} strokeWidth={2} />
                      </span>
                    )}
                  </div>
                  <p className="text-[13px] font-bold text-brand-700 mt-0.5 whitespace-nowrap">
                    {/* 부분취소가 끝난 건은 실결제를 크게, 원래 금액은 줄 그어 보여 준다 */}
                    <NetAmount source={pcSource(o)}>
                      {o.amount != null && o.amount > 0 ? won(o.amount) : o.productId ? won(o.price) : "-"}
                    </NetAmount>
                  </p>
                  {isCard && pcLine(o) && (
                    <p
                      className={`mt-0.5 text-[10.5px] font-semibold leading-snug ${
                        o.pendingPartialCancel ? "text-brand-700" : "text-gray-500"
                      }`}
                    >
                      {pcLine(o)}
                    </p>
                  )}
                </td>

                {/* 주문자 — 이름 / 연락처 · 입금자명 */}
                <td className="px-3 py-3 whitespace-nowrap">
                  <p className="text-[13px] font-semibold text-gray-800 truncate" title={o.name}>{o.name}</p>
                  <p
                    className="text-[11.5px] text-gray-400 mt-0.5 truncate"
                    title={`${formatPhone(o.phone)}${!isCard ? ` · 입금자명 ${o.depositorName || o.name}` : ""}`}
                  >
                    {formatPhone(o.phone)}
                    {!isCard ? ` · ${o.depositorName || o.name}` : ""}
                  </p>
                </td>

                {/* 배송지 — 한 줄 말줄임, 전체 주소는 title 로 */}
                <td className="px-3 py-3">
                  <p className="text-[12px] text-gray-500 truncate" title={o.address}>
                    {o.address}
                  </p>
                </td>

                {/* SNS 칩 + 상태/처리
                    버튼이 4개라 한 줄에 늘어놓으면 칸을 넘친다.
                    주 동작은 가로 전체로, 보조 4개는 2열 격자로 접어 넣는다. */}
                <td className="px-2.5 py-3 align-top">
                  <div className="flex flex-col items-stretch gap-1.5 w-full min-w-0">
                    {o.snsAccounts.length > 0 && (
                      <span
                        className="inline-flex max-w-full items-center justify-center gap-1 px-2 py-0.5 rounded-full bg-brand-50 border border-brand-100 text-[10.5px] text-brand-700 min-w-0"
                        title={formatSns(o.snsAccounts)}
                      >
                        <span className="font-semibold shrink-0">{o.snsAccounts[0].platform}</span>
                        <span className="truncate">{o.snsAccounts[0].handle}</span>
                        {o.snsAccounts.length > 1 && (
                          <span className="shrink-0 text-brand-500">외 {o.snsAccounts.length - 1}</span>
                        )}
                      </span>
                    )}

                    {/* 해야 할 일(입금 확인·결제창 생성)은 가로 전체로 크게 */}
                    {o.cancelStatus === "COMPLETED" ||
                    o.paymentStatus === "PAID" ||
                    o.status === "CONFIRMED" ? (
                      <span
                        className={`inline-flex items-center justify-center gap-1 w-full px-2 py-1 rounded-lg text-[11px] font-semibold ${stageTone(o).chip}`}
                      >
                        {stageLabel(o)}
                      </span>
                    ) : (
                      <button
                        onClick={() => setDetail(o)}
                        className="inline-flex items-center justify-center gap-1 w-full px-2 py-1.5 rounded-lg bg-brand-600 hover:bg-brand-700 text-white text-[11px] font-bold whitespace-nowrap transition-colors"
                      >
                        <Icon name="Check" size={11} />
                        {isCard ? "결제창 생성" : "입금 확인"}
                      </button>
                    )}

                    {/* 택배사 · 송장번호 — 배송중·배송 완료 건만 */}
                    {hasVisibleTracking(o) && (
                      <p
                        className="text-[10.5px] text-gray-500 text-center truncate"
                        title={`${courierLabel(o.deliveryCourier) || "택배"} · ${o.deliveryTracking}`}
                      >
                        {courierLabel(o.deliveryCourier) || "택배"} ·{" "}
                        <span className="tabular-nums select-all">{o.deliveryTracking}</span>
                      </p>
                    )}

                    {/* 보조 동작 — 2열 균등 격자. 홀수일 때 마지막 삭제 버튼은 전체 폭을 쓴다. */}
                    <div className="grid grid-cols-2 gap-1 w-full">
                      <button
                        onClick={() => setDetail(o)}
                        className="inline-flex h-8 min-w-0 items-center justify-center gap-1 rounded-lg border border-gray-200 bg-gray-50 px-1.5 text-[11px] font-semibold text-gray-600 transition-colors hover:bg-brand-50"
                      >
                        <Icon name="Eye" size={10} className="shrink-0" />
                        <span className="truncate">상세보기</span>
                      </button>

                      <button
                        onClick={() => sendAlimtalk([o])}
                        disabled={sending}
                        title={
                          alimtalkReady
                            ? isCard
                              ? "이 주문서를 알림톡으로 보냅니다"
                              : "이 주문서의 입금 계좌·금액을 알림톡으로 보냅니다"
                            : "카카오 템플릿 승인 후 이용하실 수 있습니다"
                        }
                        className={`inline-flex h-8 min-w-0 items-center justify-center gap-1 rounded-lg px-1.5 text-[11px] font-semibold transition-colors disabled:opacity-50 ${
                          alimtalkReady
                            ? "bg-[#FEE500] hover:brightness-95 border border-brand-300 text-[#3C1E1E]"
                            : "bg-gray-50 border border-gray-200 text-gray-400 cursor-not-allowed"
                        }`}
                      >
                        <MessageSquare size={10} className="shrink-0" />
                        <span className="truncate">
                          {alimtalkReady ? (isCard ? "알림톡" : "입금요청") : "알림톡 준비중"}
                        </span>
                      </button>

                      {o.productId && (
                        <button
                          onClick={() => setMiniProduct({ productName: o.productName, price: o.price })}
                          className="inline-flex h-8 min-w-0 items-center justify-center gap-1 rounded-lg border border-gray-200 bg-gray-50 px-1.5 text-[11px] font-semibold text-gray-600 transition-colors hover:bg-brand-50"
                        >
                          <Icon name="Package" size={10} className="shrink-0" />
                          <span className="truncate">상품</span>
                        </button>
                      )}

                      {/* 카드 결제 주문서: 전액취소 요청 / 요청 철회 버튼 */}
                      {isCard && (() => {
                        const canReq = canSellerRequestCardCancel(o);
                        const canWith = canSellerWithdrawCancel(o);
                        if (canWith.ok) {
                          return (
                            <button
                              onClick={() => handleCancelWithdraw(o)}
                              disabled={cancelBusy === o.id}
                              className="inline-flex h-8 min-w-0 items-center justify-center gap-1 rounded-xl border border-gray-200 bg-white px-1.5 text-[11px] font-semibold text-gray-700 transition-colors hover:bg-gray-50 disabled:opacity-50"
                            >
                              {cancelBusy === o.id ? <Loader2 size={10} className="animate-spin shrink-0" /> : <RotateCcw size={10} className="shrink-0" />}
                              <span className="truncate">요청 철회</span>
                            </button>
                          );
                        }
                        if (canReq.ok) {
                          return (
                            <button
                              onClick={() => handleCancelRequest(o)}
                              disabled={cancelBusy === o.id}
                              className="inline-flex h-8 min-w-0 items-center justify-center gap-1 rounded-xl border border-red-200 bg-white px-1.5 text-[11px] font-semibold text-red-600 transition-colors hover:bg-red-50 disabled:opacity-50"
                            >
                              {cancelBusy === o.id ? <Loader2 size={10} className="animate-spin shrink-0" /> : <Ban size={10} className="shrink-0" />}
                              <span className="truncate">취소 요청</span>
                            </button>
                          );
                        }
                        return null;
                      })()}

                      {/* 카드 결제 주문서: 부분취소 요청 / 철회 버튼 */}
                      {isCard && (() => {
                        const canReq = canSellerRequestCardCancel(o);
                        const hasPending = !!o.pendingPartialCancel;
                        // 부분취소 요청 대기 중 → 철회 버튼
                        if (hasPending) {
                          return (
                            <button
                              onClick={() => handlePartialCancelWithdraw(o)}
                              disabled={cancelBusy === o.id}
                              className="inline-flex h-8 min-w-0 items-center justify-center gap-1 rounded-xl border border-gray-200 bg-white px-1.5 text-[11px] font-semibold text-gray-700 transition-colors hover:bg-gray-50 disabled:opacity-50"
                            >
                              {cancelBusy === o.id ? <Loader2 size={10} className="animate-spin shrink-0" /> : <RotateCcw size={10} className="shrink-0" />}
                              <span className="truncate">부분취소 철회</span>
                            </button>
                          );
                        }
                        // 부분취소 요청 가능 (전액취소 요청 중이 아닐 때, 이미 취소 안 됐을 때)
                        if (canReq.ok) {
                          return (
                            <button
                              onClick={() => handlePartialCancelRequest(o)}
                              disabled={cancelBusy === o.id}
                              className="inline-flex h-8 min-w-0 items-center justify-center gap-1 rounded-xl border border-red-200 bg-white px-1.5 text-[11px] font-semibold text-red-600 transition-colors hover:bg-red-50 disabled:opacity-50"
                            >
                              {cancelBusy === o.id ? <Loader2 size={10} className="animate-spin shrink-0" /> : <Ban size={10} className="shrink-0" />}
                              <span className="truncate">부분취소</span>
                            </button>
                          );
                        }
                        return null;
                      })()}

                      {canDeleteSocialOrder(o) && (
                        <button
                          onClick={() => handleDeleteOne(o)}
                          disabled={deleting}
                          className={`inline-flex h-8 min-w-0 items-center justify-center gap-1 rounded-lg border border-red-200 bg-white px-1.5 text-[11px] font-semibold text-red-600 transition-colors hover:bg-red-50 disabled:cursor-not-allowed disabled:opacity-40 ${
                            o.productId ? "" : "col-span-2"
                          }`}
                        >
                          <Trash2 size={10} className="shrink-0" />
                          <span className="truncate">삭제</span>
                        </button>
                      )}
                    </div>

                    {/* 진행 상태 · 알림톡 발송 이력 — 한 줄로 모아 세로 길이를 아낀다 */}
                    <div className="flex items-center justify-center gap-1.5 flex-wrap min-w-0">
                      {o.cancelStatus !== "COMPLETED" &&
                        o.paymentStatus !== "PAID" &&
                        o.status !== "CONFIRMED" && (
                          <span className={`text-[10px] whitespace-nowrap ${stageTone(o).text}`}>
                            {stageLabel(o)}
                          </span>
                        )}
                      {/* 취소 요청 중 · 반려 배지 */}
                      {isCard && o.cancelStatus && o.cancelStatus !== "COMPLETED" && (
                        <span className={`text-[10px] font-semibold whitespace-nowrap ${
                          o.cancelStatus === "REQUESTED" ? "text-brand-700" : "text-gray-500"
                        }`}>
                          {cancelStatusLabel(o.cancelStatus)}
                          {o.cancelStatus === "REJECTED" && o.cancelRejectReason ? ` · ${o.cancelRejectReason}` : ""}
                        </span>
                      )}
                      {o.alimtalkSentAt && (
                        <span
                          className="inline-flex items-center gap-0.5 text-[10px] text-emerald-600 font-semibold whitespace-nowrap"
                          title={`알림톡 ${o.alimtalkSentCount ?? 1}회 발송 · ${formatDateTime(o.alimtalkSentAt)}`}
                        >
                          <CheckIcon size={9} /> 알림톡 보냄
                          {(o.alimtalkSentCount ?? 0) > 1 ? ` ${o.alimtalkSentCount}회` : ""}
                        </span>
                      )}
                    </div>
                  </div>
                </td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>

      {/* 카드 (모바일) */}
      <div className="md:hidden space-y-3">
        {pageOrders.map((o) => (
          <div key={o.id} className="bg-white rounded-2xl border border-gray-100 shadow-sm p-4">
            <div className="flex items-start justify-between gap-2 mb-2">
              <label className="flex items-center gap-2 cursor-pointer min-w-0">
                <input
                  type="checkbox"
                  checked={selected.has(o.id)}
                  onChange={() => toggleOne(o.id)}
                  className="w-4 h-4 rounded accent-brand-500 shrink-0"
                />
                <p className="text-[13px] font-bold text-gray-800 truncate">
                  #{noOf(o.id)} · {o.name}
                </p>
              </label>
              {/* 배지와 일시가 좁은 화면에서 서로 밀지 않도록 줄바꿈을 허용하고 오른쪽으로 모은다 */}
              <div className="flex flex-wrap items-center justify-end gap-1.5 min-w-0">
                {/* 진행 상태 — 검색 필터와 똑같은 판정을 쓴다 */}
                <StatusBadge tone={stageToneKey(o)}>{stageLabel(o)}</StatusBadge>
                {o.alimtalkSentAt && (
                  <StatusBadge tone="success" icon={<CheckIcon size={10} />}>알림톡</StatusBadge>
                )}
                {o.payEnabled && (
                  <StatusBadge tone="pending" icon={<CreditCard size={10} />}>결제창 연동</StatusBadge>
                )}
                {/* 접수일시 + 결제 완료 시각 (결제 전에는 접수일시만) — 레이블을 붙여 두 줄을 같은 형태로 맞춘다 */}
                <span className="shrink-0 text-right leading-tight">
                  <span className="flex items-center justify-end gap-1 text-[10px] whitespace-nowrap">
                    <CalendarDays size={9} strokeWidth={1.9} className="shrink-0 text-gray-400" />
                    <span className="text-gray-400 font-semibold">접수일시</span>
                    <span className="text-gray-500 tabular-nums">{formatDateTime(o.createdAt)}</span>
                  </span>
                  {o.paidAt && (
                    <span className="flex items-center justify-end gap-1 text-[10px] text-emerald-600 font-semibold mt-0.5 whitespace-nowrap">
                      <Clock size={9} strokeWidth={2} className="shrink-0" />
                      <span>{isCard ? "결제 완료" : "입금 완료"}</span>
                      <span className="tabular-nums">{formatDateTime(o.paidAt)}</span>
                    </span>
                  )}
                </span>
              </div>
            </div>
            <div className="flex items-center justify-between gap-2 mb-1">
              <div className="flex items-center gap-1.5 min-w-0">
                <p className="text-[13px] text-gray-700 truncate">{o.title || o.productName}</p>
                {isWaitingOrder(o as any) && (
                  <span className="shrink-0 inline-flex items-center gap-0.5 px-1.5 py-0.5 rounded-full bg-brand-100 text-brand-800 ring-1 ring-brand-300 text-[10px] font-bold whitespace-nowrap">
                    <Hourglass size={9} strokeWidth={2.2} /> {WAITING_LABEL}
                  </span>
                )}
                {isMoOrder(o) && (
                  <span className="shrink-0 inline-flex items-center gap-0.5 px-1.5 py-0.5 rounded-full bg-sky-100 text-sky-800 ring-1 ring-sky-300 text-[10px] font-bold whitespace-nowrap">
                    <Smartphone size={9} strokeWidth={2.2} /> {MO_ORDER_LABEL}
                  </span>
                )}
                {hasSellerMemo(o as any) && (
                  <span className="shrink-0 text-gray-300" aria-label="메모 있음">
                    <MessageSquare size={11} strokeWidth={2} />
                  </span>
                )}
              </div>
              <p className="text-[13px] font-bold text-brand-700 whitespace-nowrap">
                <NetAmount source={pcSource(o)}>
                  {o.amount != null && o.amount > 0 ? won(o.amount) : o.productId ? won(o.price) : "-"}
                </NetAmount>
              </p>
            </div>
            {!isCard && (
              <p className="text-[12px] text-gray-500 flex items-center gap-1">
                <Landmark size={12} className="text-gray-400 shrink-0" />
                입금자명: {o.depositorName || o.name}
              </p>
            )}
            <p className="text-[12px] text-gray-500 mt-0.5 flex items-center gap-1">
              <Phone size={12} className="text-gray-400 shrink-0" />
              {formatPhone(o.phone)}
            </p>
            <p className="text-[12px] text-gray-500 mt-0.5 flex items-start gap-1">
              <MapPin size={12} className="text-gray-400 shrink-0 mt-0.5" />
              <span>{o.address}</span>
            </p>
            {/* 택배사 · 송장번호 — 배송중·배송 완료 건만 */}
            {hasVisibleTracking(o) && (
              <p className="text-[12px] text-gray-500 mt-0.5 flex items-center gap-1">
                <Truck size={12} className="text-gray-400 shrink-0" />
                <span className="truncate">
                  {courierLabel(o.deliveryCourier) || "택배"} ·{" "}
                  <span className="tabular-nums select-all">{o.deliveryTracking}</span>
                </span>
              </p>
            )}
            {o.snsAccounts.length > 0 && (
              <div className="flex flex-wrap gap-1 mt-2">
                {o.snsAccounts.map((a, idx) => (
                  <span
                    key={idx}
                    className="inline-flex items-center gap-1 px-2 py-0.5 rounded-full bg-brand-50 border border-brand-100 text-[11px] text-brand-700"
                  >
                    <span className="font-semibold">{a.platform}</span> {a.handle}
                  </span>
                ))}
              </div>
            )}
            {/* 처리 버튼 — 주요 작업을 가장 위에 크게, 보조는 아래 한 줄 */}
            <div className="mt-3 pt-3 border-t border-gray-100">
              {o.cancelStatus === "COMPLETED" ? (
                <div className="flex items-center justify-center gap-1 w-full py-2.5 rounded-xl bg-gray-100 text-gray-500 text-[12.5px] font-bold">
                  취소됨
                </div>
              ) : o.paymentStatus === "PAID" || o.status === "CONFIRMED" ? (
                <div className="flex items-center justify-center gap-1 w-full py-2.5 rounded-xl bg-emerald-50 border border-emerald-200 text-emerald-700 text-[12.5px] font-bold">
                  <Icon name="Check" size={13} /> {isCard ? "결제 완료" : "입금 완료"}
                </div>
              ) : (
                <button
                  onClick={() => setDetail(o)}
                  className="w-full inline-flex items-center justify-center gap-1.5 py-2.5 rounded-xl bg-brand-600 hover:bg-brand-700 text-white text-[13px] font-bold transition-colors shadow-sm shadow-brand-200"
                >
                  <Icon name="Check" size={14} />
                  {isCard ? "결제창 생성" : "입금 확인"}
                </button>
              )}

              {/* 보조 동작 — flex-wrap으로 버튼이 자연스럽게 줄바꿈, whitespace-nowrap으로 버튼 내 텍스트 고정 */}
              <div className="flex flex-wrap gap-1.5 mt-2">
                <button
                  onClick={() => setDetail(o)}
                  className="inline-flex items-center gap-1 px-3 py-1.5 rounded-lg bg-gray-50 hover:bg-brand-50 border border-gray-200 text-gray-600 text-[12px] font-semibold transition-colors whitespace-nowrap"
                >
                  <Icon name="Eye" size={13} /> 상세보기
                </button>
                {o.productId && (
                  <button
                    onClick={() => setMiniProduct({ productName: o.productName, price: o.price })}
                    className="inline-flex items-center gap-1 px-3 py-1.5 rounded-lg bg-gray-50 hover:bg-brand-50 border border-gray-200 text-gray-600 text-[12px] font-semibold transition-colors whitespace-nowrap"
                  >
                    <Icon name="Package" size={13} /> 상품
                  </button>
                )}
                {/* 카드 결제 주문서: 전액취소 요청 / 철회 버튼 */}
                {isCard && (() => {
                  const canWith = canSellerWithdrawCancel(o);
                  const canReq = canSellerRequestCardCancel(o);
                  if (canWith.ok) {
                    return (
                      <button
                        onClick={() => handleCancelWithdraw(o)}
                        disabled={cancelBusy === o.id}
                        className={buttonClass("secondary", "sm", { className: "text-[12px] whitespace-nowrap" })}
                      >
                        {cancelBusy === o.id ? <Loader2 size={13} className="animate-spin" /> : <RotateCcw size={13} />}
                        취소 요청 철회
                      </button>
                    );
                  }
                  if (canReq.ok) {
                    return (
                      <button
                        onClick={() => handleCancelRequest(o)}
                        disabled={cancelBusy === o.id}
                        className={buttonClass("danger", "sm", { className: "text-[12px] whitespace-nowrap" })}
                      >
                        {cancelBusy === o.id ? <Loader2 size={13} className="animate-spin" /> : <Ban size={13} />}
                        결제취소 요청
                      </button>
                    );
                  }
                  return null;
                })()}
                {/* 카드 결제 주문서: 부분취소 요청 / 철회 버튼 */}
                {isCard && (() => {
                  const canReq = canSellerRequestCardCancel(o);
                  const hasPending = !!o.pendingPartialCancel;
                  if (hasPending) {
                    return (
                      <button
                        onClick={() => handlePartialCancelWithdraw(o)}
                        disabled={cancelBusy === o.id}
                        className={buttonClass("secondary", "sm", { className: "text-[12px] whitespace-nowrap" })}
                      >
                        {cancelBusy === o.id ? <Loader2 size={13} className="animate-spin" /> : <RotateCcw size={13} />}
                        부분취소 요청 철회
                      </button>
                    );
                  }
                  if (canReq.ok) {
                    return (
                      <button
                        onClick={() => handlePartialCancelRequest(o)}
                        disabled={cancelBusy === o.id}
                        className={buttonClass("danger", "sm", { className: "text-[12px] whitespace-nowrap" })}
                      >
                        {cancelBusy === o.id ? <Loader2 size={13} className="animate-spin" /> : <Ban size={13} />}
                        부분취소 요청
                      </button>
                    );
                  }
                  return null;
                })()}
                <button
                  onClick={() => sendAlimtalk([o])}
                  disabled={sending}
                  title={alimtalkReady ? undefined : "카카오 템플릿 승인 후 이용하실 수 있습니다"}
                  className={`inline-flex items-center gap-1 px-3 py-1.5 rounded-lg text-[12px] font-semibold transition-colors disabled:opacity-50 whitespace-nowrap ${
                    alimtalkReady
                      ? "bg-[#FEE500] border border-brand-300 text-[#3C1E1E]"
                      : "bg-gray-50 border border-gray-200 text-gray-400 cursor-not-allowed"
                  }`}
                >
                  <MessageSquare size={13} />
                  {alimtalkReady ? (isCard ? "알림톡" : "입금요청") : "알림톡 준비중"}
                </button>
                {canDeleteSocialOrder(o) && (
                  <button
                    onClick={() => handleDeleteOne(o)}
                    disabled={deleting}
                    className="inline-flex items-center gap-1 px-2.5 py-1.5 rounded-lg border border-red-100 text-red-500 hover:bg-red-50 text-[12px] font-semibold transition-colors disabled:opacity-40 whitespace-nowrap"
                  >
                    <Trash2 size={13} /> 삭제
                  </button>
                )}
              </div>
              {/* 부분취소 요약 (모바일) — 요청 중이면 '결제 얼마 중 얼마 요청', 끝났으면 '얼마 취소 · 실결제 얼마' */}
              {isCard && (
                <PartialCancelSummary
                  tone="seller"
                  className="mt-2"
                  source={pcSource(o)}
                  reason={o.pendingPartialCancel?.reason ?? null}
                />
              )}
              {/* 전액취소 요청 중 · 반려 안내 배지 (모바일) */}
              {isCard && o.cancelStatus && o.cancelStatus !== "COMPLETED" && (
                <div className={`mt-2 flex items-center gap-1.5 px-3 py-1.5 rounded-xl text-[11.5px] font-semibold ${
                  o.cancelStatus === "REQUESTED" ? "bg-brand-50 text-brand-700 border border-brand-100" : "bg-gray-100 text-gray-500"
                }`}>
                  {o.cancelStatus === "REQUESTED" ? <Hourglass size={12} /> : <Ban size={12} />}
                  {cancelStatusLabel(o.cancelStatus)}
                  {o.cancelStatus === "REJECTED" && o.cancelRejectReason ? ` · ${o.cancelRejectReason}` : ""}
                </div>
              )}
            </div>
          </div>
        ))}
      </div>

      <Pagination currentPage={orderPage} totalPages={orderTotalPages} onPageChange={setOrderPage} />

      </>
      )}

      {/* 주문서 상세 + 처리 (금액 입력·주문확정 / 결제창 생성·링크 복사 / 배송 수정·상태) */}
      {detail && (
        <ShopOrderManageModal
          order={detail as any}
          orderNo={noOf(detail.id)}
          shippingAlimtalkEnabled={shippingAlimtalkEnabled}
          onClose={() => setDetail(null)}
          onUpdated={(patch) => {
            onPatched(detail.id, patch as Partial<SocialOrder>);
            setDetail((prev) => (prev ? ({ ...prev, ...patch } as SocialOrder) : prev));
          }}
          // 계좌 입금 주문서 — 금액·내역 저장 뒤 바로 입금요청 알림톡을 보낼 수 있게 한다
          // (목록의 개별·일괄 발송과 같은 함수 — 준비 상태·계좌·비용 확인도 거기서 한다)
          onSendDepositRequest={
            !isCard ? (o) => sendAlimtalk([{ ...detail, ...(o as Partial<SocialOrder>) } as SocialOrder]) : undefined
          }
        />
      )}

      {/* 상품 상세 미니 모달 */}
      {miniProduct && <ProductMiniModal product={miniProduct} onClose={() => setMiniProduct(null)} />}

      {/* 부분취소 요청 (카드 결제 주문서) */}
      {partialTarget && (
        <SocialPartialCancelModal
          order={partialTarget}
          remaining={summarizePartialCancel(pcSource(partialTarget)).net}
          busy={cancelBusy === partialTarget.id}
          onClose={() => setPartialTarget(null)}
          onSubmit={async (amount, reason) => {
            const err = await submitPartialCancel(partialTarget, amount, reason);
            if (!err) setPartialTarget(null);
            return err;
          }}
        />
      )}

      {/* 주문서 모아보기 모달 */}
      {showCollect && (
        <SheetCollectModal
          title={`${LABEL} 모아보기`}
          // 인쇄 전에 금액을 빠뜨린 건이 몇 개인지 바로 보이게 한다
          subtitle={`${filterOn ? `검색 결과 ${visible.length}건` : `총 ${orders.length}건`}` +
            ` · 금액 입력됨 ${amountFilled}건 · 미입력 ${visible.length - amountFilled}건`}
          html={buildSocialSheetsHtml(visible, sellerName, false, LABEL, noOf)}
          onPrint={downloadPDF}
          onClose={() => setShowCollect(false)}
          editorLabel="금액 입력"
          editorCount={editable.length}
          editor={
            <BulkAmountEditor
              orders={editable}
              isCard={isCard}
              onPatched={onPatched}
              // 알림톡이 준비돼 있으면 저장 직후 바로 보낼 수 있게 한다 (개별·일괄과 같은 발송 함수)
              // 카드 → 주문서(결제 링크) 알림톡, 계좌 → 입금요청 알림톡
              onSendAlimtalk={alimtalkReady ? (list) => sendAlimtalk(list) : undefined}
            />
          }
          shippingLabel="일괄 배송 관리"
          shippingCount={shippable.length}
          shipping={<BulkShippingEditor orders={shippable} isCard={isCard} onPatched={onPatched} />}
        />
      )}

    </div>
  );
}

/* ── 카드 결제 주문서 부분취소 요청 폼 — 주문관리 탭의 '부분취소 요청' 과 같은 모양(금액 + 사유 한 화면) ── */
function SocialPartialCancelModal({
  order,
  remaining,
  busy,
  onClose,
  onSubmit,
}: {
  order: SocialOrder;
  remaining: number;
  busy: boolean;
  onClose: () => void;
  /** 성공하면 null, 실패하면 오류 문구 */
  onSubmit: (amount: number, reason: string) => Promise<string | null>;
}) {
  const orderAmount = Number(order.amount ?? order.price ?? 0);
  const already = order.partialCancelledAmount ?? 0;
  const [amount, setAmount] = useState("");
  const [reason, setReason] = useState("");
  const [err, setErr] = useState<string | null>(null);
  const num = parseInt(amount.replace(/[^0-9]/g, ""), 10);
  const amountValid = Number.isFinite(num) && num > 0 && num <= remaining;
  const canSubmit = amountValid && reason.trim().length > 0;
  // 출금 가능 금액이 모자라지는 경우 안내(취소는 막지 않음) — 안내가 있으면 한 번 더 눌러야 진행
  const impact = useCancelImpactGate("SOCIAL", order.id);
  const [checking, setChecking] = useState(false);

  const submit = async () => {
    if (!canSubmit || busy || checking) return;
    setErr(null);
    setChecking(true);
    const go = await impact.check(num).finally(() => setChecking(false));
    if (!go) return;
    const e = await onSubmit(num, reason.trim());
    if (e) setErr(e);
  };

  return (
    <Modal
      open
      onClose={onClose}
      title="부분취소 요청"
      description="관리자 승인 후 환불되며, 취소분은 정산에서 차감됩니다"
      size="sm"
      closeOnEsc={!busy}
      footer={
        <ModalActions
          onCancel={busy ? undefined : onClose}
          cancelText="닫기"
          onConfirm={submit}
          confirmText="부분취소 요청"
          confirmLoading={busy || checking}
          confirmDisabled={!canSubmit}
        />
      }
    >
      <div className="space-y-3">
        <div className="bg-gray-50 border border-gray-100 rounded-xl px-4 py-3 space-y-1.5">
          <div className="flex justify-between gap-3 text-xs text-gray-500">
            <span className="shrink-0">주문서</span>
            <span className="font-semibold text-gray-700 truncate">{order.title || order.productName}</span>
          </div>
          <div className="flex justify-between text-xs text-gray-500">
            <span>결제 금액</span>
            <span className="font-semibold text-gray-700">{won(orderAmount)}</span>
          </div>
          {already > 0 && (
            <div className="flex justify-between text-xs text-gray-500">
              <span>기존 부분취소</span>
              <span className="font-semibold text-red-500">-{won(already)}</span>
            </div>
          )}
          <div className="flex justify-between text-xs text-gray-500">
            <span>취소 가능 잔액</span>
            <span className="font-bold text-brand-700">{won(remaining)}</span>
          </div>
        </div>
        {/* 할부 건은 카드사가 부분취소를 거절(시드페이 9999)하는 일이 잦다 — 요청 전에 알린다 */}
        <InstallmentNotice months={order.installmentMonths} />
        <div>
          <label className="block text-xs font-semibold text-gray-700 mb-1.5">취소(환불) 요청 금액 <span className="text-red-500">*</span></label>
          <input
            type="text"
            inputMode="numeric"
            value={amount}
            onChange={(e) => {
              const digits = e.target.value.replace(/[^0-9]/g, "");
              setAmount(digits ? Number(digits).toLocaleString("ko-KR") : "");
            }}
            placeholder="예: 10,000"
            className="input-field font-semibold"
          />
          {Number.isFinite(num) && num > remaining && (
            <p className="text-[11px] text-red-500 mt-1">취소 가능 잔액({won(remaining)})을 초과할 수 없습니다.</p>
          )}
        </div>
        <div>
          <label className="block text-xs font-semibold text-gray-700 mb-1.5">요청 사유 <span className="text-red-500">*</span></label>
          <input
            type="text"
            value={reason}
            onChange={(e) => setReason(e.target.value)}
            placeholder="예: 일부 상품 품절, 고객 요청 등"
            className="input-field"
          />
        </div>
        <CancelImpactNote note={impact.note} confirmLabel="부분취소 요청" />
        {err && <p className="text-[11px] text-red-500 font-semibold" role="alert">{err}</p>}
        <p className="text-[11px] text-gray-400 leading-relaxed">
          요청 즉시 환불되지 않으며 관리자 확인 후 처리됩니다. 승인 전에는 철회할 수 있습니다.
        </p>
      </div>
    </Modal>
  );
}

/* ───────────────── 주문서 금액 일괄 입력 ─────────────────
 *
 * 방송이 끝나면 셀러는 주문서 수십 건에 금액을 넣어야 한다. 하나씩 열어서
 * 넣으면 시간이 오래 걸리므로 모아보기 안에서 한 번에 넣을 수 있게 한다.
 *
 * 저장 규칙 (개별 주문서보기와 똑같은 API 를 쓴다)
 *   · 계좌 입금 주문서 — 금액·주문 내역(메모)을 저장한다. 입금 확인(주문 확정)은 하지 않는다.
 *                        실제 입금을 하나씩 확인하고 눌러야 안전하기 때문이다.
 *                        저장 뒤에는 입금요청 알림톡(계좌·금액)을 바로 보낼 수 있다.
 *   · 카드 결제 주문서 — 금액·메모를 저장하고 결제 링크를 발급한다.
 *                        (금액을 넣는 이유가 링크를 보내기 위해서다)
 *
 * ★ 이미 결제·입금이 끝났거나 취소된 건은 애초에 목록에 넣지 않는다.
 *   정산에 잡힌 금액이 바뀌면 장부가 어긋난다.
 */
function BulkAmountEditor({
  orders,
  isCard,
  onPatched,
  onSendAlimtalk,
}: {
  orders: SocialOrder[];
  isCard: boolean;
  onPatched: (id: string, patch: Partial<SocialOrder>) => void;
  /** 있으면 저장 후 알림톡 발송을 제안한다 — 카드는 결제 링크, 계좌는 입금요청 (알림톡 준비 완료일 때만 넘어온다) */
  onSendAlimtalk?: (list: SocialOrder[]) => Promise<void> | void;
}) {
  const { appConfirm, appAlert } = useAppDialog();

  type Row = { amount: string; memo: string; saved: boolean; error: string | null };

  /**
   * 금액 입력칸의 초기값.
   * 셀러가 넣어 둔 금액이 있으면 그대로, 없으면 구매자가 고른 간편 상품 합계를 채워 준다.
   * (합계는 제안값일 뿐이라 셀러가 그대로 수정할 수 있다)
   */
  const initialAmount = (o: SocialOrder): string => {
    if (o.amount != null && o.amount > 0) return String(o.amount);
    const items = o.quickProductItems ?? [];
    if (items.length === 0) return "";
    const sum = items.reduce((acc, it) => acc + it.price * it.quantity, 0);
    return sum > 0 ? String(sum) : "";
  };
  const initial = () => {
    const m: Record<string, Row> = {};
    for (const o of orders) {
      m[o.id] = {
        amount: initialAmount(o),
        memo: o.sellerMemo ?? "",
        saved: false,
        error: null,
      };
    }
    return m;
  };
  const [rows, setRows] = useState<Record<string, Row>>(initial);
  const [saving, setSaving] = useState(false);
  const [done, setDone] = useState<string | null>(null);

  // 목록이 바뀌면(검색·삭제 등) 입력 상태를 맞춘다 — 이미 입력한 값은 지키고 새 건만 채운다.
  // 배열은 매 렌더 새로 만들어지므로 id 목록을 의존성으로 써서 불필요한 갱신을 막는다.
  const orderIdKey = orders.map((o) => o.id).join(",");
  useEffect(() => {
    setRows((prev) => {
      const next: Record<string, Row> = {};
      for (const o of orders) {
        next[o.id] = prev[o.id] ?? {
          amount: initialAmount(o),
          memo: o.sellerMemo ?? "",
          saved: false,
          error: null,
        };
      }
      return next;
    });
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [orderIdKey]);

  const original = (o: SocialOrder) => ({
    amount: o.amount != null && o.amount > 0 ? String(o.amount) : "",
    memo: o.sellerMemo ?? "",
  });

  const isDirty = (o: SocialOrder) => {
    const r = rows[o.id];
    if (!r) return false;
    const base = original(o);
    if (r.amount !== base.amount) return true;
    if (r.memo !== base.memo) return true;
    return false;
  };

  const changed = orders.filter((o) => isDirty(o) && Number(rows[o.id]?.amount) > 0);

  const setAmount = (id: string, raw: string) => {
    const digits = raw.replace(/[^0-9]/g, "").replace(/^0+(?=\d)/, "").slice(0, 10);
    setRows((p) => ({ ...p, [id]: { ...p[id], amount: digits, saved: false, error: null } }));
  };
  const setMemo = (id: string, v: string) =>
    setRows((p) => ({ ...p, [id]: { ...p[id], memo: v.slice(0, 300), saved: false, error: null } }));

  const saveAll = async () => {
    if (saving || changed.length === 0) return;

    // 이미 결제 링크를 보낸 카드 주문서는 금액을 바꾸면 옛 링크가 무효가 된다
    const relink = isCard ? changed.filter((o) => o.payToken) : [];
    if (relink.length > 0) {
      const ok = await appConfirm({
        type: "warning",
        title: "이미 보낸 결제 링크가 무효가 됩니다",
        message:
          `결제 링크를 이미 만든 주문서 ${relink.length}건의 금액이 바뀝니다.\n` +
          "저장하면 링크가 새로 발급되어, 구매자에게 이미 보낸 링크는 열리지 않습니다.\n" +
          "새 링크를 다시 보내주셔야 합니다. 계속할까요?",
        confirmText: "저장하고 새 링크 발급",
        cancelText: "취소",
      });
      if (!ok) return;
    }

    setSaving(true);
    setDone(null);
    let okCount = 0;
    let failCount = 0;
    // 저장에 성공한 주문서 (저장한 금액·링크를 반영한 사본) — 알림톡 발송 제안에 쓴다
    const savedList: SocialOrder[] = [];

    // 순차 처리 — 한꺼번에 보내면 서버 부담이 크고 실패 원인을 짚기 어렵다
    for (const o of orders) {
      if (!changed.includes(o)) continue;
      const r = rows[o.id];
      const amount = Math.round(Number(r.amount));
      try {
        let res: Response;
        if (isCard) {
          res = await roomFetch(`/api/social-orders/${encodeURIComponent(o.id)}/payment-link`, {
            method: "POST",
            headers: { "Content-Type": "application/json" },
            body: JSON.stringify({ amount, sellerMemo: r.memo }),
          });
        } else {
          // 계좌 입금 주문서 — 금액과 주문 내역(메모)을 함께 저장한다 (구매자 주문서에 보인다)
          res = await roomFetch(`/api/social-orders/${encodeURIComponent(o.id)}`, {
            method: "PATCH",
            headers: { "Content-Type": "application/json" },
            body: JSON.stringify({ amount, sellerMemo: r.memo }),
          });
        }
        const data = await res.json().catch(() => ({}));
        if (!res.ok) throw new Error(data.error || "저장에 실패했습니다.");

        okCount++;
        const patch = {
          amount,
          sellerMemo: r.memo.trim() || null,
          ...(isCard ? { payToken: data.payToken ?? o.payToken } : {}),
        } as Partial<SocialOrder>;
        onPatched(o.id, patch);
        savedList.push({ ...o, ...patch });
        setRows((p) => ({ ...p, [o.id]: { ...p[o.id], saved: true, error: null } }));
      } catch (e: any) {
        failCount++;
        setRows((p) => ({ ...p, [o.id]: { ...p[o.id], saved: false, error: e.message } }));
      }
    }

    setSaving(false);
    setDone(
      failCount === 0
        ? `${okCount}건 저장되었습니다.`
        : `${okCount}건 저장, ${failCount}건 실패했습니다. 실패한 건은 아래 빨간 글씨를 확인해 주세요.`,
    );
    if (okCount > 0 && onSendAlimtalk) {
      // 알림톡이 준비돼 있으면 저장한 건에 바로 보낼지 묻는다 (비용 확인은 다음 창에서)
      const send = await appConfirm({
        type: "highlight",
        title: isCard ? "결제 링크가 만들어졌습니다" : "금액과 주문 내역이 저장되었습니다",
        message: isCard
          ? `${okCount}건의 결제 링크가 발급되었습니다.\n` +
            "지금 구매자에게 알림톡으로 보낼까요?\n(다음 창에서 발송 건수와 비용을 확인합니다)"
          : `${okCount}건의 금액·주문 내역이 저장되었습니다.\n` +
            "지금 구매자에게 입금요청 알림톡(입금 계좌·금액)을 보낼까요?\n(다음 창에서 발송 건수와 비용을 확인합니다)",
        confirmText: isCard ? "알림톡 보내기" : "입금요청 보내기",
        cancelText: "나중에",
      });
      if (send) await onSendAlimtalk(savedList);
    } else if (failCount === 0 && okCount > 0 && isCard) {
      await appAlert({
        type: "highlight",
        title: "결제 링크가 만들어졌습니다",
        message:
          `${okCount}건의 결제 링크가 발급되었습니다.\n` +
          "각 상세보기에서 링크를 복사해 구매자에게 보내주세요.",
        confirmText: "알겠습니다",
      });
    }
  };

  if (orders.length === 0) {
    return (
      <div className="flex-1 flex flex-col items-center justify-center py-16 text-center px-6">
        <div className="w-14 h-14 rounded-2xl bg-emerald-50 flex items-center justify-center mb-3">
          <Icon name="Check" size={24} className="text-emerald-400" />
        </div>
        <p className="text-[13px] font-semibold text-gray-500">
          금액을 입력할 {isCard ? "결제" : "입금"} 대기 주문서가 없습니다
        </p>
        <p className="text-[11.5px] text-gray-400 mt-1">
          이미 처리되었거나, 위 검색 조건에 맞는 대기 건이 없습니다
        </p>
      </div>
    );
  }

  return (
    <>
      {/* 안내 */}
      <div className="px-5 pt-4">
        <div className="flex items-start gap-2 bg-brand-50 border border-brand-100 rounded-xl px-4 py-3">
          <Sparkles size={15} className="text-brand-500 mt-0.5 shrink-0" />
          <div className="text-[11.5px] leading-relaxed text-brand-800">
            {isCard ? (
              <>
                <b>금액과 메모를 저장하면 결제 링크가 함께 만들어집니다.</b>
                <br />
                저장 후 각 상세보기에서 링크를 복사해 구매자에게 보내주세요.
              </>
            ) : (
              <>
                <b>금액과 주문 내역을 저장하고, 바로 입금요청 알림톡을 보낼 수 있습니다.</b>
                <br />
                여기서는 입금 확인을 하지 않습니다. 실제 입금을 확인하신 뒤 각 주문서의 <b>상세보기</b>에서 [입금 확인] 을 눌러주세요.
              </>
            )}
          </div>
        </div>
      </div>

      {/* 목록 */}
      <div className="flex-1 overflow-y-auto px-5 py-3 space-y-2.5">
        {orders.map((o) => {
          const r = rows[o.id];
          if (!r) return null;
          const display = r.amount ? Number(r.amount).toLocaleString("ko-KR") : "";
          const dirty = isDirty(o);
          return (
            <div
              key={o.id}
              className={`rounded-xl border p-3.5 transition-colors ${
                r.error
                  ? "border-red-200 bg-red-50/40"
                  : r.saved
                    ? "border-emerald-200 bg-emerald-50/40"
                    : dirty
                      ? "border-brand-300 bg-brand-50/30"
                      : "border-gray-100 bg-white"
              }`}
            >
              <div className="flex items-start justify-between gap-2 mb-2">
                <div className="min-w-0">
                  <p className="text-[13px] font-bold text-gray-800 truncate">{o.title || o.productName}</p>
                  <p className="text-[11.5px] text-gray-400 mt-0.5 truncate">
                    {o.name} · {formatPhone(o.phone)}
                    {!isCard ? ` · 입금자명 ${o.depositorName || o.name}` : ""}
                  </p>
                </div>
                {r.saved && (
                  <span className="shrink-0 inline-flex items-center gap-1 px-2 py-0.5 rounded-full bg-emerald-100 text-emerald-700 text-[10.5px] font-bold">
                    <Icon name="Check" size={10} /> 저장됨
                  </span>
                )}
              </div>

              <div className="flex items-center gap-2">
                <span className="text-[11.5px] font-bold text-gray-500 w-9 shrink-0">금액</span>
                <div className="relative flex-1">
                  <input
                    inputMode="numeric"
                    value={display}
                    onChange={(e) => setAmount(o.id, e.target.value)}
                    placeholder="0"
                    className="w-full h-10 pr-8 pl-3 rounded-lg border border-gray-200 text-[13px] text-right font-bold focus:outline-none focus:border-brand-400 focus:ring-1 focus:ring-brand-200"
                  />
                  <span className="absolute right-3 top-1/2 -translate-y-1/2 text-[12px] text-gray-400 pointer-events-none">
                    원
                  </span>
                </div>
              </div>

              <div className="flex items-start gap-2 mt-2">
                <span className="text-[11.5px] font-bold text-gray-500 w-9 shrink-0 mt-2">
                  {isCard ? "메모" : "내역"}
                </span>
                <textarea
                  value={r.memo}
                  onChange={(e) => setMemo(o.id, e.target.value)}
                  rows={2}
                  placeholder={
                    isCard
                      ? "예) 블라우스 2장 + 니트 1장, 사은품 포함"
                      : "주문 내역 — 예) 블라우스 2장 + 니트 1장, 배송비 포함 (구매자 주문서에 보입니다)"
                  }
                  className="flex-1 rounded-lg border border-gray-200 p-2.5 text-[12.5px] leading-relaxed focus:outline-none focus:border-brand-400 focus:ring-1 focus:ring-brand-200"
                />
              </div>

              {isCard && o.payToken && dirty && (
                <p className="text-[11px] text-orange-600 mt-2 font-semibold flex items-start gap-1">
                  <AlertTriangle size={12} className="mt-0.5 shrink-0" />
                  <span>결제 링크를 이미 만든 주문서입니다. 저장하면 링크가 새로 발급되어 다시 보내야 합니다.</span>
                </p>
              )}
              {r.error && <p className="text-[11px] text-red-600 mt-2 font-semibold">{r.error}</p>}
            </div>
          );
        })}
      </div>

      {/* 저장 */}
      <div className="px-5 py-3.5 border-t border-gray-100 bg-white rounded-b-2xl">
        {done && (
          <p className="text-[11.5px] font-semibold text-gray-500 mb-2 text-center">{done}</p>
        )}
        <button
          onClick={saveAll}
          disabled={saving || changed.length === 0}
          className="w-full h-11 rounded-xl bg-brand-600 hover:bg-brand-700 disabled:bg-gray-200 disabled:text-gray-400 text-white text-[13.5px] font-bold transition-colors flex items-center justify-center gap-2"
        >
          {saving ? <Loader2 size={15} className="animate-spin" /> : null}
          {saving
            ? "저장 중…"
            : changed.length === 0
              ? "변경된 내용이 없습니다"
              : `변경한 ${changed.length}건 저장${isCard ? " · 결제 링크 발급" : ""}`}
        </button>
      </div>
    </>
  );
}

/* ───────────────── 일괄 배송 관리 ─────────────────
 *
 * 방송 뒤 발송이 시작되면 셀러는 주문서 수십 건의 배송 단계를 차례로 올려야 한다.
 * 하나씩 열어서 바꾸면 시간이 오래 걸리므로 모아보기 안에서 한 번에 바꾼다.
 *
 * 다루는 대상
 *   · 결제(입금)가 확인된 건만 — 결제 전에는 배송 단계로 갈 수 없다(서버도 막는다).
 *   · 취소된 건은 목록에 넣지 않는다.
 *
 * 저장은 개별 주문서보기와 똑같은 API(PATCH /api/social-orders/[id]) 를 쓴다.
 * 규칙이 두 갈래로 갈라지면 화면마다 결과가 달라진다.
 */
function BulkShippingEditor({
  orders,
  isCard,
  onPatched,
}: {
  orders: SocialOrder[];
  isCard: boolean;
  onPatched: (id: string, patch: Partial<SocialOrder>) => void;
}) {
  const { appConfirm } = useAppDialog();

  const [selected, setSelected] = useState<Set<string>>(new Set());
  /** 개별 버튼으로 바꾸는 중인 건 (그 버튼에만 스피너를 돌린다) */
  const [pending, setPending] = useState<{ id: string; value: string } | null>(null);
  /** 일괄 변경 중인 단계 */
  const [bulkStage, setBulkStage] = useState<string | null>(null);
  const [errors, setErrors] = useState<Record<string, string>>({});
  const [done, setDone] = useState<string | null>(null);

  /** 건별 택배사·송장 입력값 (아직 저장 전). 없으면 주문서에 저장된 값을 그대로 보여 준다 */
  type TrackingDraft = { courier: string; other: string; tracking: string };
  const [drafts, setDrafts] = useState<Record<string, TrackingDraft>>({});
  /** 송장을 저장 중인 건 */
  const [trackingPending, setTrackingPending] = useState<string | null>(null);
  /** 선택한 건에 한 번에 채울 택배사 */
  const [bulkCourier, setBulkCourier] = useState("");

  const busy = pending !== null || bulkStage !== null || trackingPending !== null;

  // 목록이 바뀌면(검색·삭제·상태 변경 등) 사라진 건의 선택은 풀어 준다.
  // 배열은 매 렌더 새로 만들어지므로 id 목록을 의존성으로 쓴다.
  const orderIdKey = orders.map((o) => o.id).join(",");
  useEffect(() => {
    const ids = new Set(orders.map((o) => o.id));
    setSelected((prev) => {
      if (prev.size === 0) return prev;
      const next = new Set(Array.from(prev).filter((id) => ids.has(id)));
      return next.size === prev.size ? prev : next;
    });
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [orderIdKey]);

  const allSelected = orders.length > 0 && selected.size === orders.length;
  const toggleAll = () => setSelected(allSelected ? new Set() : new Set(orders.map((o) => o.id)));
  const toggleOne = (id: string) =>
    setSelected((prev) => {
      const next = new Set(prev);
      if (next.has(id)) next.delete(id);
      else next.add(id);
      return next;
    });

  const clearError = (id: string) =>
    setErrors((p) => {
      if (!(id in p)) return p;
      const next = { ...p };
      delete next[id];
      return next;
    });

  /* ── 택배사 · 송장 (건별 저장) ──
   * 저장된 택배사가 코드표에 있으면 그 코드, 없으면 '기타' + 직접 적은 이름으로 복원한다.
   * 저장은 개별 주문서보기와 같은 PATCH 를 쓴다 — 송장을 처음 넣으면 서버가 '배송중' 으로 올린다. */
  const draftFromOrder = (o: SocialOrder): TrackingDraft => {
    const saved = String(o.deliveryCourier ?? "").trim();
    return {
      courier: !saved ? "" : findCourier(saved) ? saved : COURIER_OTHER,
      other: saved && !findCourier(saved) ? saved : "",
      tracking: o.deliveryTracking ?? "",
    };
  };
  const draftOf = (o: SocialOrder): TrackingDraft => drafts[o.id] ?? draftFromOrder(o);
  const setDraft = (o: SocialOrder, patch: Partial<TrackingDraft>) =>
    setDrafts((p) => ({ ...p, [o.id]: { ...(p[o.id] ?? draftFromOrder(o)), ...patch } }));
  const draftCourierValue = (d: TrackingDraft) => (d.courier === COURIER_OTHER ? d.other.trim() : d.courier);
  /** 입력값이 저장된 값과 다른가 — 같으면 [저장] 을 끈다 */
  const draftChanged = (o: SocialOrder) => {
    const d = draftOf(o);
    return (
      draftCourierValue(d) !== String(o.deliveryCourier ?? "").trim() ||
      (normalizeTracking(d.tracking) ?? d.tracking.trim()) !== String(o.deliveryTracking ?? "")
    );
  };

  const patchTracking = async (id: string, courier: string, tracking: string) => {
    const res = await roomFetch(`/api/social-orders/${encodeURIComponent(id)}`, {
      method: "PATCH",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ deliveryCourier: courier, deliveryTracking: tracking }),
    });
    const data = await res.json().catch(() => ({}));
    if (!res.ok) throw new Error(data.error || "송장 저장에 실패했습니다.");
    const r = data.order ?? {};
    onPatched(id, {
      deliveryCourier: r.deliveryCourier ?? (courier || null),
      deliveryTracking: r.deliveryTracking ?? (tracking || null),
      shippedAt: r.shippedAt ?? null,
      // 송장을 처음 넣으면 서버가 배송 단계를 '배송중' 으로 올려 돌려준다
      ...(typeof r.shippingStatus === "string" && r.shippingStatus ? { shippingStatus: r.shippingStatus } : {}),
    } as Partial<SocialOrder>);
  };

  const saveTracking = async (o: SocialOrder) => {
    if (busy) return;
    const d = draftOf(o);
    const raw = d.tracking.trim();
    const courier = draftCourierValue(d);
    if (raw && !normalizeTracking(raw)) {
      setErrors((p) => ({ ...p, [o.id]: "운송장 번호 형식을 확인해 주세요. 숫자·영문 6~30자리만 입력할 수 있어요." }));
      return;
    }
    if (raw && !courier) {
      setErrors((p) => ({
        ...p,
        [o.id]: d.courier === COURIER_OTHER ? "택배사 이름을 적어 주세요." : "택배사를 선택해 주세요.",
      }));
      return;
    }
    setTrackingPending(o.id);
    setDone(null);
    clearError(o.id);
    try {
      await patchTracking(o.id, courier, raw);
      // 저장이 끝나면 입력값을 버리고 주문서에 저장된 값을 보여 준다
      setDrafts((p) => {
        if (!(o.id in p)) return p;
        const next = { ...p };
        delete next[o.id];
        return next;
      });
      setDone(raw ? `'${o.title || o.productName}' 송장이 저장되었습니다.` : "송장이 지워졌습니다.");
    } catch (e: any) {
      setErrors((p) => ({ ...p, [o.id]: e?.message || "송장 저장에 실패했습니다." }));
    } finally {
      setTrackingPending(null);
    }
  };

  /** 선택한 건의 택배사 입력칸을 한 번에 채운다 (송장은 건별로 적고 각 건의 [저장]) */
  const applyBulkCourier = (code: string) => {
    setBulkCourier(code);
    if (!code || selected.size === 0) return;
    setDrafts((p) => {
      const next = { ...p };
      for (const o of orders) {
        if (!selected.has(o.id)) continue;
        next[o.id] = {
          ...(next[o.id] ?? draftFromOrder(o)),
          courier: code,
          ...(code !== COURIER_OTHER ? { other: "" } : {}),
        };
      }
      return next;
    });
    setDone(
      `선택한 ${selected.size}건의 택배사를 '${courierLabel(code)}' 로 채웠습니다. 송장을 적고 각 건의 [저장] 을 눌러 주세요.`,
    );
    // 같은 택배사를 다른 건에 다시 고를 수 있도록 선택값을 비운다
    setBulkCourier("");
  };

  /** 배송 상태 한 건 변경 — 개별·일괄이 같은 경로를 쓴다 */
  const patchStage = async (id: string, value: string) => {
    const res = await roomFetch(`/api/social-orders/${encodeURIComponent(id)}`, {
      method: "PATCH",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ shippingStatus: value }),
    });
    const data = await res.json().catch(() => ({}));
    if (!res.ok) throw new Error(data.error || "배송 상태 변경에 실패했습니다.");
    onPatched(id, { shippingStatus: value } as Partial<SocialOrder>);
  };

  const changeOne = async (o: SocialOrder, value: string) => {
    if (busy) return;
    // 이미 그 단계면 서버를 부르지 않는다 (구매자에게 같은 알림이 또 가지 않도록)
    if (orderStatusOf(o as any) === value) return;
    setPending({ id: o.id, value });
    setDone(null);
    clearError(o.id);
    try {
      await patchStage(o.id, value);
    } catch (e: any) {
      setErrors((p) => ({ ...p, [o.id]: e?.message || "배송 상태 변경에 실패했습니다." }));
    } finally {
      setPending(null);
    }
  };

  const changeSelected = async (value: string) => {
    if (busy || selected.size === 0) return;
    const label = DELIVERY_STAGE_OPTIONS.find((s) => s.value === value)?.label ?? value;

    // 이미 그 단계인 건은 빼고 보낸다 — 같은 알림이 두 번 가지 않게
    const targets = orders.filter((o) => selected.has(o.id) && orderStatusOf(o as any) !== value);
    if (targets.length === 0) {
      setDone(`선택한 주문서가 이미 '${label}' 입니다.`);
      return;
    }

    const ok = await appConfirm({
      type: "highlight",
      title: `${targets.length}건을 '${label}' 로 바꿀까요?`,
      message:
        `선택한 주문서 ${targets.length}건의 배송 상태를 '${label}' 로 한 번에 바꿉니다.\n` +
        "구매자에게 배송 상태 변경 알림이 함께 전달됩니다.",
      confirmText: "바꾸기",
      cancelText: "취소",
    });
    if (!ok) return;

    setBulkStage(value);
    setDone(null);
    setErrors({});
    let okCount = 0;
    let failCount = 0;

    // 순차 처리 — 한꺼번에 보내면 서버 부담이 크고 실패 원인을 짚기 어렵다
    for (const o of targets) {
      try {
        await patchStage(o.id, value);
        okCount++;
      } catch (e: any) {
        failCount++;
        setErrors((p) => ({ ...p, [o.id]: e?.message || "배송 상태 변경에 실패했습니다." }));
      }
    }

    setBulkStage(null);
    setDone(
      failCount === 0
        ? `${okCount}건이 '${label}' 로 바뀌었습니다.`
        : `${okCount}건 변경, ${failCount}건 실패했습니다. 실패한 건은 아래 빨간 글씨를 확인해 주세요.`,
    );
  };

  /** 현재 단계 배지 색 — 목록 화면의 배지와 같은 색을 쓴다 */
  const chipTone = (v: string) => {
    if (v === "DELIVERED") return "bg-sky-50 text-sky-700";
    if (v === "PAID") return "bg-emerald-50 text-emerald-700";
    return "bg-brand-50 text-brand-700";
  };

  if (orders.length === 0) {
    return (
      <div className="flex-1 flex flex-col items-center justify-center py-16 text-center px-6">
        <div className="w-14 h-14 rounded-2xl bg-brand-50 flex items-center justify-center mb-3">
          <Truck size={24} className="text-brand-400" />
        </div>
        <p className="text-[13px] font-semibold text-gray-500">
          배송 상태를 바꿀 {isCard ? "결제" : "입금"} 완료 주문서가 없습니다
        </p>
        <p className="text-[11.5px] text-gray-400 mt-1">
          {isCard ? "구매자가 카드 결제를 마치면" : "[입금 확인] 을 누르면"} 여기에 나타납니다
        </p>
      </div>
    );
  }

  return (
    <>
      {/* 안내 */}
      <div className="px-4 pt-4 sm:px-5">
        <div className="flex items-start gap-2 rounded-xl border border-brand-100 bg-brand-50 px-4 py-3">
          <Truck size={15} className="mt-0.5 shrink-0 text-brand-500" />
          <div className="text-[11.5px] leading-relaxed text-brand-800">
            <b>{isCard ? "결제" : "입금"}가 완료된 주문서만 보입니다.</b>
            <br />
            아래 버튼을 바로 누르면 그 한 건만, 체크해서 고른 뒤 맨 아래 버튼을 누르면 한 번에 바뀝니다.
          </div>
        </div>
      </div>

      {/* 전체 선택 */}
      <div className="flex items-center justify-between gap-2 px-4 pt-3 sm:px-5">
        <label className="inline-flex min-h-9 cursor-pointer items-center gap-2 text-[12px] font-bold text-gray-600">
          <input
            type="checkbox"
            checked={allSelected}
            onChange={toggleAll}
            className="h-4 w-4 accent-brand-500"
          />
          전체 선택
        </label>
        <span className="text-[11.5px] font-semibold text-gray-400">
          {orders.length}건 중 {selected.size}건 선택
        </span>
      </div>

      {/* 선택한 건 택배사 일괄 지정 — 입력칸만 채운다. 송장은 건별로 적고 각 건의 [저장] 을 누른다 */}
      <div className="flex flex-wrap items-center gap-2 px-4 pt-2 sm:px-5">
        <span className="inline-flex items-center gap-1 text-[11.5px] font-bold text-gray-500">
          <Truck size={12} className="text-brand-500" /> 선택한 건 택배사 일괄 지정
        </span>
        <select
          value={bulkCourier}
          onChange={(e) => applyBulkCourier(e.target.value)}
          disabled={busy || selected.size === 0}
          aria-label="선택한 건 택배사 일괄 지정"
          className="h-9 rounded-lg border border-gray-200 bg-white px-2 text-[12px] font-semibold text-gray-700 focus:outline-none focus:border-brand-400 disabled:bg-gray-50 disabled:text-gray-400"
        >
          <option value="">택배사 선택</option>
          {COURIERS.map((c) => (
            <option key={c.code} value={c.code}>
              {c.label}
            </option>
          ))}
        </select>
        <span className="text-[11px] text-gray-400">
          {selected.size === 0 ? "먼저 주문서를 선택해 주세요" : "송장은 건별로 적어 주세요"}
        </span>
      </div>

      {/* 목록 */}
      <div className="flex-1 space-y-2.5 overflow-y-auto px-4 py-3 sm:px-5">
        {orders.map((o) => {
          const checked = selected.has(o.id);
          const stage = orderStatusOf(o as any);
          const err = errors[o.id];
          return (
            <div
              key={o.id}
              className={`rounded-xl border p-3 transition-colors sm:p-3.5 ${
                err
                  ? "border-red-200 bg-red-50/40"
                  : checked
                    ? "border-brand-300 bg-brand-50/30"
                    : "border-gray-100 bg-white"
              }`}
            >
              <div className="flex items-start gap-2.5">
                <label className="flex h-6 w-6 shrink-0 cursor-pointer items-center justify-center">
                  <input
                    type="checkbox"
                    checked={checked}
                    onChange={() => toggleOne(o.id)}
                    aria-label={`${o.title || o.productName} 선택`}
                    className="h-4 w-4 accent-brand-500"
                  />
                </label>
                <div className="min-w-0 flex-1">
                  <p className="truncate text-[13px] font-bold text-gray-800">
                    {o.title || o.productName}
                  </p>
                  <p className="mt-0.5 truncate text-[11.5px] text-gray-400">
                    {o.name} · {formatPhone(o.phone)}
                    {o.amount != null && o.amount > 0 ? ` · ${won(o.amount)}` : ""}
                  </p>
                </div>
                <span
                  className={`shrink-0 rounded-full px-2 py-0.5 text-[10.5px] font-bold ${chipTone(stage)}`}
                >
                  {shippingStatusLabel(stage, isCard)}
                </span>
              </div>

              {/* 배송 단계 — 모바일은 2열, PC 는 4열 */}
              <div className="mt-2.5 grid grid-cols-2 gap-1.5 sm:grid-cols-4">
                {DELIVERY_STAGE_OPTIONS.map((s) => {
                  const active = stage === s.value;
                  const loading = pending?.id === o.id && pending.value === s.value;
                  return (
                    <button
                      key={s.value}
                      onClick={() => changeOne(o, s.value)}
                      disabled={busy}
                      aria-pressed={active}
                      className={`flex h-10 items-center justify-center gap-1 whitespace-nowrap rounded-lg border text-[12px] font-bold transition-colors disabled:opacity-60 sm:h-9 ${
                        active
                          ? "border-brand-500 bg-brand-600 text-white tone-on"
                          : "border-gray-200 bg-white text-gray-500 hover:bg-brand-50 hover:text-brand-700"
                      }`}
                    >
                      {loading ? <Loader2 size={12} className="animate-spin" /> : null}
                      {s.label}
                    </button>
                  );
                })}
              </div>

              {/* 택배사 · 송장 — 건별 저장. 송장을 처음 저장하면 '배송중' 으로 올라간다 */}
              {(() => {
                const d = draftOf(o);
                const saving = trackingPending === o.id;
                const url = courierTrackUrl(o.deliveryCourier, o.deliveryTracking);
                return (
                  <div className="mt-2 flex flex-wrap items-center gap-1.5">
                    <select
                      value={d.courier}
                      onChange={(e) =>
                        setDraft(o, {
                          courier: e.target.value,
                          ...(e.target.value !== COURIER_OTHER ? { other: "" } : {}),
                        })
                      }
                      disabled={busy}
                      aria-label="택배사"
                      className="h-9 w-[124px] rounded-lg border border-gray-200 bg-white px-2 text-[12px] font-semibold text-gray-700 focus:outline-none focus:border-brand-400"
                    >
                      <option value="">택배사</option>
                      {COURIERS.map((c) => (
                        <option key={c.code} value={c.code}>
                          {c.label}
                        </option>
                      ))}
                    </select>
                    {d.courier === COURIER_OTHER && (
                      <input
                        value={d.other}
                        onChange={(e) => setDraft(o, { other: e.target.value.slice(0, 50) })}
                        disabled={busy}
                        placeholder="택배사 이름"
                        aria-label="택배사 이름"
                        autoComplete="off"
                        className="h-9 w-[120px] rounded-lg border border-gray-200 bg-white px-2.5 text-[12px] focus:outline-none focus:border-brand-400"
                      />
                    )}
                    <input
                      value={d.tracking}
                      onChange={(e) => setDraft(o, { tracking: e.target.value })}
                      disabled={busy}
                      placeholder="운송장 번호"
                      aria-label="운송장 번호"
                      autoComplete="off"
                      className="h-9 min-w-[140px] flex-1 rounded-lg border border-gray-200 bg-white px-2.5 text-[12.5px] font-semibold tabular-nums focus:outline-none focus:border-brand-400"
                    />
                    <button
                      type="button"
                      onClick={() => saveTracking(o)}
                      disabled={busy || !draftChanged(o)}
                      className="inline-flex h-9 items-center gap-1 rounded-lg bg-gray-900 px-3 text-[12px] font-bold text-white transition-colors hover:bg-gray-800 disabled:opacity-40"
                    >
                      {saving ? <Loader2 size={12} className="animate-spin" /> : null}
                      저장
                    </button>
                    {o.deliveryTracking && url && (
                      <a
                        href={url}
                        target="_blank"
                        rel="noopener noreferrer"
                        className="inline-flex h-9 items-center gap-1 rounded-lg border border-brand-200 bg-white px-2.5 text-[12px] font-bold text-brand-700 transition-colors hover:bg-brand-50"
                      >
                        <ExternalLink size={11} /> 조회
                      </a>
                    )}
                  </div>
                );
              })()}

              {err && <p className="mt-2 text-[11px] font-semibold text-red-600">{err}</p>}
            </div>
          );
        })}
      </div>

      {/* 일괄 변경 */}
      <div className="shrink-0 border-t border-gray-100 bg-white px-4 py-3 sm:rounded-b-2xl sm:px-5">
        {done && (
          <p className="mb-2 text-center text-[11.5px] font-semibold text-gray-500">{done}</p>
        )}
        <div className="grid grid-cols-2 gap-1.5 sm:grid-cols-4">
          {DELIVERY_STAGE_OPTIONS.map((s) => (
            <button
              key={s.value}
              onClick={() => changeSelected(s.value)}
              disabled={busy || selected.size === 0}
              className="flex h-11 items-center justify-center gap-1.5 whitespace-nowrap rounded-xl border border-brand-200 bg-brand-50 text-[12.5px] font-bold text-brand-700 transition-colors hover:bg-brand-100 disabled:border-gray-100 disabled:bg-gray-50 disabled:text-gray-300 sm:h-10"
            >
              {bulkStage === s.value ? <Loader2 size={13} className="animate-spin" /> : null}
              {s.label}
            </button>
          ))}
        </div>
        <p className="mt-2 text-center text-[11px] leading-relaxed text-gray-400">
          {selected.size === 0
            ? "위에서 주문서를 선택하면 한 번에 바꿀 수 있습니다"
            : `선택한 ${selected.size}건의 배송 상태를 한 번에 바꿉니다`}
        </p>
      </div>
    </>
  );
}

/* ───────────────── 주문서 모아보기(미리보기) 공용 모달 ───────────────── */
function SheetCollectModal({
  title,
  subtitle,
  html,
  onPrint,
  onClose,
  editor,
  editorLabel = "금액 입력",
  editorCount,
  shipping,
  shippingLabel = "일괄 배송 관리",
  shippingCount,
}: {
  title: string;
  subtitle: string;
  html: string;
  onPrint: () => void;
  onClose: () => void;
  /** 있으면 상단에 '주문서 보기 / 금액 입력' 전환 버튼이 생긴다 (장바구니 모아보기는 안 넘긴다) */
  editor?: React.ReactNode;
  editorLabel?: string;
  editorCount?: number;
  /** 있으면 '일괄 배송 관리' 탭이 하나 더 생긴다 (결제가 끝난 건의 배송 단계를 모아서 바꾼다) */
  shipping?: React.ReactNode;
  shippingLabel?: string;
  shippingCount?: number;
}) {
  // 금액 입력이 주된 작업이라 기본 화면으로 둔다. 인쇄는 필요할 때 탭으로 넘어간다.
  // 다만 입력할 건이 하나도 없으면 빈 화면부터 보여줄 이유가 없어 주문서 보기로 연다.
  // ★ 배송 탭이 생겼다고 첫 화면이 바뀌면 안 된다 — 셀러가 늘 보던 자리가 흔들린다.
  const [mode, setMode] = useState<"view" | "edit" | "shipping">(
    editor && (editorCount ?? 1) > 0 ? "edit" : "view",
  );
  const showTabs = Boolean(editor);
  const showShipping = showTabs && Boolean(shipping);
  const editing = showTabs && mode === "edit";
  const shippingMode = showShipping && mode === "shipping";
  // 인쇄 버튼은 '주문서 보기' 에서만 의미가 있다
  const viewing = !editing && !shippingMode;

  // 모바일 모달이 열린 동안 배경 페이지가 함께 움직이면 헤더 위치가 흔들려 보인다.
  // 기존 값을 복원해 다른 화면의 스크롤 정책에는 영향을 주지 않는다.
  useEffect(() => {
    const previousOverflow = document.body.style.overflow;
    document.body.style.overflow = "hidden";
    return () => {
      document.body.style.overflow = previousOverflow;
    };
  }, []);

  // ESC 로 닫기 — 공용 Modal 과 같은 규칙(한글 입력 조합 중·위에 확인창이 떠 있을 때는 무시)
  const onCloseRef = useRef(onClose);
  onCloseRef.current = onClose;
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (e.key !== "Escape" || e.isComposing || e.keyCode === 229 || e.defaultPrevented) return;
      onCloseRef.current();
    };
    document.addEventListener("keydown", onKey);
    return () => document.removeEventListener("keydown", onKey);
  }, []);

  return (
    // 바깥 클릭으로는 닫지 않는다 — 금액·송장 입력 중 실수로 닫혀 입력이 사라지지 않게 (공용 Modal 규칙)
    <div
      className="fixed inset-0 z-[90] flex items-end justify-center overflow-hidden bg-black/50 p-0 sm:items-center sm:p-4"
      role="dialog"
      aria-modal="true"
      aria-label={title}
    >
      <div
        className="flex h-[100dvh] max-h-[100dvh] w-full max-w-3xl flex-col overflow-hidden bg-white shadow-2xl sm:h-[90dvh] sm:max-h-[90dvh] sm:rounded-2xl"
      >
        <div className="shrink-0 border-b border-gray-100 bg-white px-4 pb-3 pt-[calc(0.75rem+env(safe-area-inset-top))] sm:px-5 sm:py-4">
          <div className="flex items-start justify-between gap-3">
            <div className="min-w-0">
              <h3 className="flex items-start gap-1.5 text-base font-bold leading-snug text-gray-900">
                <List size={16} className="mt-0.5 shrink-0" />
                <span>{title}</span>
              </h3>
              <p className="mt-0.5 text-[11px] text-gray-400">{subtitle}</p>
            </div>
            <button
              onClick={onClose}
              aria-label="주문서 모아보기 닫기"
              className="flex h-9 w-9 shrink-0 items-center justify-center rounded-full text-gray-400 transition-colors hover:bg-gray-100 hover:text-gray-600"
            >
              <X size={18} />
            </button>
          </div>

          {(showTabs || viewing) && (
            <div className="mt-3 flex flex-col gap-2 sm:flex-row sm:items-center sm:justify-between">
              {showTabs && (
                /* 공용 밑줄형 탭 — 좁은 화면에서는 가로로 밀어서 본다 */
                <Tabs<"edit" | "view" | "shipping">
                  className="w-full sm:w-auto"
                  ariaLabel="모아보기 화면"
                  value={mode}
                  onChange={setMode}
                  items={[
                    { key: "edit", label: editorLabel, icon: <Icon name="Edit" size={13} />, count: editorCount },
                    { key: "view", label: "주문서 보기", icon: <Icon name="File" size={13} /> },
                    ...(showShipping
                      ? [{ key: "shipping" as const, label: shippingLabel, icon: <Truck size={13} />, count: shippingCount }]
                      : []),
                  ]}
                />
              )}
              {viewing && (
                <Button size="sm" icon={<Printer size={14} />} onClick={onPrint} className="w-full sm:w-auto shrink-0">
                  인쇄 / PDF 저장
                </Button>
              )}
            </div>
          )}
        </div>

        {editing ? (
          <div className="flex min-h-0 flex-1 flex-col overflow-hidden overscroll-contain pb-[env(safe-area-inset-bottom)] sm:rounded-b-2xl">
            {editor}
          </div>
        ) : shippingMode ? (
          <div className="flex min-h-0 flex-1 flex-col overflow-hidden overscroll-contain pb-[env(safe-area-inset-bottom)] sm:rounded-b-2xl">
            {shipping}
          </div>
        ) : (
          <div className="min-h-0 flex-1 overflow-hidden overscroll-contain bg-gray-100 pb-[env(safe-area-inset-bottom)] sm:rounded-b-2xl">
            <iframe title={title} srcDoc={html} className="h-full min-h-0 w-full border-0" />
          </div>
        )}
      </div>
    </div>
  );
}

function escapeHtml(s: string): string {
  return String(s ?? "")
    .replace(/&/g, "&amp;")
    .replace(/</g, "&lt;")
    .replace(/>/g, "&gt;")
    .replace(/"/g, "&quot;");
}

const SHEET_STYLE = `
  * { box-sizing: border-box; }
  body { font-family: -apple-system, "Malgun Gothic", "맑은 고딕", sans-serif; color: #1f2937; margin: 0; padding: 24px; background:#f3f4f6; }
  .toolbar { max-width: 760px; margin: 0 auto 16px; display:flex; justify-content:space-between; align-items:center; }
  .toolbar .info { font-size: 13px; color:#6b7280; }
  .toolbar button { font-size: 13px; padding: 8px 14px; border:0; border-radius: 8px; background:#111827; color:#fff; cursor:pointer; }
  .sheet { max-width: 760px; margin: 0 auto 16px; background:#fff; padding: 32px; border-radius: 8px; box-shadow:0 1px 3px rgba(0,0,0,.08); }
  .sheet-head { display:flex; justify-content:space-between; align-items:flex-end; border-bottom: 2px solid #111827; padding-bottom: 10px; margin-bottom: 16px; }
  .sheet-head h1 { font-size: 24px; margin:0; letter-spacing: 4px; }
  .sheet-head .ono { font-size: 13px; color:#6b7280; font-weight:600; }
  h2 { font-size: 13px; margin: 18px 0 6px; color:#374151; }
  table { width:100%; border-collapse: collapse; font-size: 12px; }
  table.meta th { width: 80px; text-align:left; background:#f9fafb; color:#6b7280; font-weight:600; padding:6px 8px; border:1px solid #e5e7eb; }
  table.meta td { padding:6px 8px; border:1px solid #e5e7eb; }
  table.items th { background:#f3f4f6; padding:7px 8px; border:1px solid #e5e7eb; text-align:left; }
  table.items td { padding:7px 8px; border:1px solid #e5e7eb; }
  /* 휴대폰 화면(모아보기 미리보기)에서만 여백을 줄인다 — screen 한정이라 인쇄 결과는 그대로다 */
  @media screen and (max-width: 480px) {
    body { padding: 12px; }
    .sheet { padding: 16px; }
    .toolbar { flex-wrap: wrap; gap: 8px; }
  }
  @media print {
    body { background:#fff; padding:0; }
    .toolbar { display:none; }
    .sheet { box-shadow:none; border-radius:0; margin:0; max-width:none; padding: 16mm; }
    .page-break { page-break-after: always; }
  }`;

// 소셜주문서 일괄 출력/모아보기용 HTML (autoPrint=true 시 창 로드 후 자동 인쇄)
// noOf: 화면 목록의 #번호(전체 목록 기준 고정 번호) — 넘기면 인쇄 No. 도 화면·엑셀과 같은 번호를 쓴다.
function buildSocialSheetsHtml(
  orders: SocialOrder[],
  sellerName: string,
  autoPrint: boolean,
  label = "계좌 입금 주문서",
  noOf?: (id: string) => number,
): string {
  const today = new Date().toLocaleDateString("ko-KR");
  const sheets = orders
    .map((o, i) => {
      const snsRows =
        o.snsAccounts.length === 0
          ? ""
          : o.snsAccounts
              .map(
                (a) =>
                  `<tr><th>${escapeHtml(a.platform)}</th><td colspan="3">${escapeHtml(a.handle)}</td></tr>`
              )
              .join("");
      return `
      <section class="sheet${i < orders.length - 1 ? " page-break" : ""}">
        <div class="sheet-head">
          <h1>${escapeHtml(label)}</h1>
          <div class="ono">No. ${noOf ? noOf(o.id) : orders.length - i}</div>
        </div>
        <table class="meta">
          <tr><th>제출일시</th><td>${escapeHtml(formatDateTime(o.createdAt))}</td><th>라이브 셀러</th><td>${escapeHtml(sellerName)}</td></tr>
          <tr><th>구매자명</th><td>${escapeHtml(o.name)}</td><th>연락처</th><td>${escapeHtml(o.phone)}</td></tr>
          <tr><th>입금자명</th><td colspan="3">${escapeHtml(o.depositorName || o.name)}</td></tr>
        </table>

        <h2>주문 내용</h2>
        <table class="items">
          <thead><tr><th>주문서 제목</th><th style="width:140px">금액</th></tr></thead>
          <tbody>
            <tr><td>${escapeHtml(o.title || o.productName)}${
              o.isWaiting ? ' <span style="font-size:11px;color:#b45309">(품절주문대기)</span>' : ""
            }</td><td style="text-align:right">${
              // 금액을 아직 안 정한 건은 '-' 가 아니라 '미정' 으로 적는다.
              // 인쇄해서 쓸 때 빠뜨린 건인지 원래 금액이 없는 건인지 구분돼야 한다.
              o.amount != null && o.amount > 0
                ? won(o.amount)
                : o.productId
                  ? won(o.price)
                  : "미정"
            }${
              // 부분취소가 있으면 인쇄물에도 남긴다 — 포장할 때 빠진 상품을 알 수 있어야 한다
              (o.partialCancelledAmount ?? 0) > 0
                ? `<div style="font-size:11px;color:#6b7280">${escapeHtml(
                    partialCancelLine(summarizePartialCancel(pcSource(o))),
                  )}</div>`
                : ""
            }</td></tr>
          </tbody>
        </table>

        <h2>배송 정보</h2>
        <table class="meta">
          <tr><th>수령인</th><td>${escapeHtml(o.name)}</td><th>연락처</th><td>${escapeHtml(o.phone)}</td></tr>
          <tr><th>주소</th><td colspan="3">${escapeHtml(o.address) || "-"}</td></tr>
          <tr><th>택배사</th><td>${escapeHtml(courierLabel(o.deliveryCourier)) || "-"}</td><th>송장번호</th><td>${escapeHtml(o.deliveryTracking || "") || "-"}</td></tr>
        </table>

        <h2>SNS 계정</h2>
        <table class="meta">
          ${snsRows || `<tr><td colspan="4" style="color:#9ca3af">등록된 SNS 계정이 없습니다.</td></tr>`}
        </table>
      </section>`;
    })
    .join("");

  return `<!doctype html>
<html lang="ko"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width, initial-scale=1"><title>${escapeHtml(label)} 일괄 출력</title>
<style>${SHEET_STYLE}</style></head>
<body>
  <div class="toolbar">
    <span class="info">${escapeHtml(sellerName)} · 발행일 ${today} · 총 ${orders.length}건</span>
    ${autoPrint ? '<button onclick="window.print()">인쇄 / PDF 저장</button>' : ""}
  </div>
  ${sheets || '<div class="sheet"><p style="text-align:center;color:#9ca3af">출력할 주문서가 없습니다.</p></div>'}
  ${autoPrint ? "<script>window.onload = function(){ setTimeout(function(){ window.print(); }, 300); };<\/script>" : ""}
</body></html>`;
}

// 장바구니 일괄 출력/모아보기용 HTML — 구매자별 담은 상품 목록
function buildCartSheetsHtml(
  groups: { userName: string; userEmail: string; items: CartItem[] }[],
  sellerName: string,
  autoPrint: boolean
): string {
  const today = new Date().toLocaleDateString("ko-KR");
  const sheets = groups
    .map((g, i) => {
      const rows = g.items
        .map(
          (c) => `
        <tr>
          <td>${escapeHtml(c.productName)}</td>
          <td style="text-align:center">${escapeHtml(c.variantName || "") || "-"}</td>
          <td style="text-align:center">${c.quantity}</td>
          <td style="text-align:right">${c.price != null ? won(c.price) : "-"}</td>
          <td style="text-align:right">${escapeHtml(formatDateTime(c.createdAt))}</td>
        </tr>`
        )
        .join("");
      return `
      <section class="sheet${i < groups.length - 1 ? " page-break" : ""}">
        <div class="sheet-head">
          <h1>장바구니</h1>
          <div class="ono">No. ${i + 1}</div>
        </div>
        <table class="meta">
          <tr><th>구매자명</th><td>${escapeHtml(g.userName || "이름없음")}</td><th>이메일</th><td>${escapeHtml(g.userEmail)}</td></tr>
          <tr><th>라이브 셀러</th><td colspan="3">${escapeHtml(sellerName)}</td></tr>
        </table>

        <h2>담은 상품</h2>
        <table class="items">
          <thead><tr><th>상품명</th><th style="width:120px">옵션</th><th style="width:50px">수량</th><th style="width:100px">단가</th><th style="width:150px">담은 날짜</th></tr></thead>
          <tbody>${rows}</tbody>
        </table>
      </section>`;
    })
    .join("");

  return `<!doctype html>
<html lang="ko"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width, initial-scale=1"><title>장바구니 일괄 출력</title>
<style>${SHEET_STYLE}</style></head>
<body>
  <div class="toolbar">
    <span class="info">${escapeHtml(sellerName)} · 발행일 ${today} · 총 ${groups.length}명</span>
    ${autoPrint ? '<button onclick="window.print()">인쇄 / PDF 저장</button>' : ""}
  </div>
  ${sheets || '<div class="sheet"><p style="text-align:center;color:#9ca3af">출력할 장바구니 내역이 없습니다.</p></div>'}
  ${autoPrint ? "<script>window.onload = function(){ setTimeout(function(){ window.print(); }, 300); };<\/script>" : ""}
</body></html>`;
}

/* ───────────────── 장바구니 패널 ───────────────── */
function CartPanel({
  cartItems,
  sellerName,
  onDeleted,
}: {
  cartItems: CartItem[];
  sellerName: string;
  onDeleted: (ids: string[]) => void;
}) {
  const { appConfirm, appAlert } = useAppDialog();
  const [selected, setSelected] = useState<Set<string>>(new Set());
  const toast = useToast();
  const [miniProduct, setMiniProduct] = useState<MiniProduct | null>(null);
  const [showCollect, setShowCollect] = useState(false);
  const [deleting, setDeleting] = useState(false);

  // 검색·필터 — 카드 결제 주문서 탭과 같은 조작 방법을 쓴다
  const [query, setQuery] = useState("");
  // 담은 시점으로 거른다 (오래 묵은 장바구니는 알림톡 대상이 다르다)
  const [ageFilter, setAgeFilter] = useState<"ALL" | "D7" | "D30" | "OVER30">("ALL");
  const filterOn = query.trim() !== "" || ageFilter !== "ALL";
  const resetFilters = () => {
    setQuery("");
    setAgeFilter("ALL");
  };

  const showToast = (msg: string) => toast.success(msg);

  // 검색·기간 필터 적용
  const visibleItems = useMemo(() => {
    let r = cartItems;
    if (ageFilter !== "ALL") {
      const now = Date.now();
      const d7 = now - 7 * 864e5;
      const d30 = now - 30 * 864e5;
      r = r.filter((c) => {
        const t = new Date(c.createdAt).getTime();
        if (ageFilter === "D7") return t >= d7;
        if (ageFilter === "D30") return t >= d30;
        return t < d30;
      });
    }
    const q = query.trim().toLowerCase();
    if (q) {
      r = r.filter((c) =>
        [c.userName, c.userEmail, c.productName, c.variantName || ""]
          .some((v) => (v || "").toLowerCase().includes(q))
      );
    }
    return r;
  }, [cartItems, query, ageFilter]);

  // 구매자별 그룹핑 (구매자 최신 담은 순)
  const groups = useMemo(() => {
    const map = new Map<string, CartItem[]>();
    for (const c of visibleItems) {
      if (!map.has(c.userId)) map.set(c.userId, []);
      map.get(c.userId)!.push(c);
    }
    return Array.from(map.entries()).map(([userId, items]) => ({
      userId,
      userName: items[0].userName,
      userEmail: items[0].userEmail,
      items,
    }));
  }, [visibleItems]);

  // 필터를 바꾸면 화면에서 사라진 구매자의 선택은 풀어 준다 (안 보이는 건 삭제 사고 방지)
  useEffect(() => {
    setSelected((prev) => {
      if (prev.size === 0) return prev;
      const ids = new Set(groups.map((g) => g.userId));
      const next = new Set(Array.from(prev).filter((id) => ids.has(id)));
      return next.size === prev.size ? prev : next;
    });
  }, [groups]);

  // 구매자 그룹 페이지네이션 (페이지당 20명)
  const { pageItems: groupPageItems, page: groupPage, setPage: setGroupPage, totalPages: groupTotalPages } = usePagination(groups, 20);

  const allSelected = groups.length > 0 && selected.size === groups.length;
  const toggleAll = () => {
    setSelected(allSelected ? new Set() : new Set(groups.map((g) => g.userId)));
  };
  const toggleOne = (userId: string) => {
    setSelected((prev) => {
      const next = new Set(prev);
      next.has(userId) ? next.delete(userId) : next.add(userId);
      return next;
    });
  };

  // 장바구니 알림톡은 아직 연동 전이다 — 눌러도 아무 일이 없으므로 회색 '준비중' 으로 비활성화해 둔다
  const CART_ALIMTALK_HINT = "장바구니 알림톡은 준비 중입니다";

  // 공통 삭제 실행 (선택/개별 공용)
  const performDelete = async (ids: string[], deselectUserId?: string) => {
    setDeleting(true);
    try {
      const res = await roomFetch("/api/seller/cart-items", {
        method: "DELETE",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ ids }),
      });
      const data = await res.json();
      if (!res.ok) {
        await appAlert(data.error || "삭제에 실패했습니다.");
        return;
      }
      onDeleted(ids);
      setSelected((prev) => {
        if (deselectUserId === undefined) return new Set();
        const next = new Set(prev);
        next.delete(deselectUserId);
        return next;
      });
      showToast(`${data.count ?? ids.length}건이 삭제되었습니다.`);
    } catch {
      await appAlert("삭제 처리 중 오류가 발생했습니다.");
    } finally {
      setDeleting(false);
    }
  };

  const handleDeleteSelected = async () => {
    if (deleting) return;
    if (selected.size === 0) {
      toast.info("삭제할 항목을 선택해주세요.");
      return;
    }
    // 선택된 구매자 그룹에 속한 모든 장바구니 항목 id 수집
    const ids = groups
      .filter((g) => selected.has(g.userId))
      .flatMap((g) => g.items.map((i) => i.id));
    const ok = await appConfirm({
      title: "정말로 삭제하시겠습니까?",
      message: `선택한 구매자 ${selected.size}명의 장바구니 상품 ${ids.length}건을 삭제합니다.\n삭제된 항목은 복구할 수 없어요.`,
      type: "warning",
      confirmText: "삭제",
      cancelText: "취소",
    });
    if (!ok) return;
    await performDelete(ids);
  };

  const handleDeleteGroup = async (group: { userId: string; userName: string; items: CartItem[] }) => {
    if (deleting) return;
    const ids = group.items.map((i) => i.id);
    const ok = await appConfirm({
      title: "정말로 삭제하시겠습니까?",
      message: `'${group.userName || "이름없음"}' 님의 장바구니 상품 ${ids.length}건을 삭제합니다.\n삭제된 항목은 복구할 수 없어요.`,
      type: "warning",
      confirmText: "삭제",
      cancelText: "취소",
    });
    if (!ok) return;
    await performDelete(ids, group.userId);
  };

  const [excelBusy, setExcelBusy] = useState(false);
  const downloadExcel = async () => {
    if (excelBusy) return;
    setExcelBusy(true);
    try {
    const XLSX = await import("xlsx");
    const rows = visibleItems.map((c) => ({
      구매자명: c.userName || "이름없음",
      이메일: c.userEmail,
      상품명: c.productName,
      옵션: c.variantName || "",
      수량: c.quantity,
      단가: c.price != null ? c.price : "",
      "담은 날짜": formatDateTime(c.createdAt),
    }));
    const ws = XLSX.utils.json_to_sheet(rows);
    ws["!cols"] = [{ wch: 14 }, { wch: 22 }, { wch: 28 }, { wch: 14 }, { wch: 6 }, { wch: 12 }, { wch: 18 }];
    const wb = XLSX.utils.book_new();
    XLSX.utils.book_append_sheet(wb, ws, "장바구니");
    const today = new Date().toISOString().slice(0, 10);
    XLSX.writeFile(wb, `장바구니_${sellerName}_${today}.xlsx`);
    } catch {
      await appAlert({ type: "warning", title: "엑셀을 만들지 못했습니다", message: "잠시 후 다시 시도해 주세요." });
    } finally {
      setExcelBusy(false);
    }
  };

  const downloadPDF = () => {
    const w = window.open("", "_blank");
    if (!w) {
      void appAlert({
        type: "warning",
        title: "인쇄 창을 열 수 없습니다",
        message: "팝업이 차단되어 인쇄 창을 열 수 없습니다. 브라우저에서 팝업을 허용해 주세요.",
      });
      return;
    }
    w.document.write(buildCartSheetsHtml(groups, sellerName, true));
    w.document.close();
  };

  if (cartItems.length === 0) {
    return (
      <EmptyState
        icon={<Icon name="Cart" size={24} />}
        title="장바구니에 담긴 상품이 없습니다"
        description="구매자가 담아둔 상품이 여기에 표시됩니다"
      />
    );
  }

  return (
    <div>
      {/* 요약 한 줄 — 주문관리·주문서 탭과 같은 자리·모양 */}
      <p className="text-xs sm:text-sm text-gray-500 mb-3">
        구매 전 장바구니 · 구매자 <b className="text-gray-800">{groups.length}</b>명 · 상품 {visibleItems.length}건
        <span className="text-gray-400"> (장바구니 알림톡은 준비 중입니다)</span>
      </p>

      {/* 검색 · 필터 — 카드 결제 주문서 탭과 같은 UI */}
      <FilterPanel>
        <FilterSearchInput
          value={query}
          onChange={setQuery}
          placeholder="구매자 · 이메일 · 상품명 · 옵션으로 검색"
        />

        {/* 담은 시점 — 셀렉박스 대신 버튼으로 펼쳐 둔다 */}
        <FilterRow label="담은 시점">
          <FilterPillGroup
            value={ageFilter}
            onChange={(v) => setAgeFilter(v as any)}
            options={[
              { value: "ALL", label: "전체" },
              { value: "D7", label: "최근 7일" },
              { value: "D30", label: "최근 30일" },
              { value: "OVER30", label: "30일 경과" },
            ]}
          />
          {filterOn && <FilterResetButton onClick={resetFilters} />}
        </FilterRow>

        {/* 내려받기 · 출력 — 4개 탭 공통 모양 */}
        <div className="flex flex-wrap items-center gap-2 mt-3 pt-3 border-t border-gray-100">
          <Button variant="secondary" size="sm" icon={<List size={14} />} onClick={() => setShowCollect(true)}>
            장바구니 모아보기
          </Button>
          <Button
            variant="secondary"
            size="sm"
            icon={<Icon name="Download" size={14} />}
            loading={excelBusy}
            onClick={downloadExcel}
          >
            엑셀 다운로드
          </Button>
          <Button size="sm" icon={<Printer size={14} />} onClick={downloadPDF}>
            장바구니 출력
          </Button>
          <span className="text-[11px] text-gray-400">현재 목록 {groups.length}명</span>
        </div>
      </FilterPanel>

      {/* 상단 컨트롤 */}
      <div className="flex items-center justify-between gap-2 mb-3">
        <label className="flex min-h-9 items-center gap-2 text-[12px] font-semibold text-gray-500 cursor-pointer select-none whitespace-nowrap">
          <input
            type="checkbox"
            checked={allSelected}
            onChange={toggleAll}
            className="w-4 h-4 rounded accent-brand-500"
          />
          검색된 전체 선택
          <span className="text-gray-400 font-normal">
            ({selected.size}/{groups.length}명)
          </span>
        </label>
        {/* 버튼 순서 = 주문서 탭과 같게 [알림톡 발송] [선택 삭제] */}
        <div className="flex items-center gap-2">
          <Button
            variant="secondary"
            size="sm"
            disabled
            title={CART_ALIMTALK_HINT}
            icon={<Icon name="Share" size={13} />}
          >
            알림톡 발송
            <span className="rounded-full bg-gray-200 px-1.5 py-0.5 text-[11px] font-bold text-gray-500">준비중</span>
          </Button>
          <Button
            variant="danger"
            size="sm"
            onClick={handleDeleteSelected}
            disabled={selected.size === 0}
            loading={deleting}
            icon={<Trash2 size={13} />}
          >
            선택 삭제
          </Button>
        </div>
      </div>

      {groups.length === 0 ? (
        <NoFilterResult message="조건에 맞는 장바구니가 없습니다" onReset={resetFilters} />
      ) : (
      <>

      {/* 테이블 (데스크탑) */}
      <div className="hidden md:block bg-white rounded-2xl border border-gray-100 shadow-sm overflow-hidden">
        <table className="w-full text-sm">
          <thead>
            <tr className="bg-gray-50 text-[11px] text-gray-400 uppercase tracking-wide">
              <th className="w-10 py-3"></th>
              <th className="text-left px-3 py-3 font-semibold">구매자명/닉네임</th>
              <th className="text-left px-3 py-3 font-semibold">상품명</th>
              <th className="text-center px-3 py-3 font-semibold">수량</th>
              <th className="text-left px-3 py-3 font-semibold">담은 날짜</th>
              <th className="text-center px-3 py-3 font-semibold">알림톡 발송</th>
            </tr>
          </thead>
          <tbody>
            {groupPageItems.map((g) =>
              g.items.map((c, idx) => (
                <tr key={c.id} className="border-t border-gray-50 hover:bg-brand-50/30">
                  {idx === 0 && (
                    <td rowSpan={g.items.length} className="text-center align-top pt-4">
                      <input
                        type="checkbox"
                        checked={selected.has(g.userId)}
                        onChange={() => toggleOne(g.userId)}
                        className="w-4 h-4 rounded accent-brand-500"
                      />
                    </td>
                  )}
                  {idx === 0 && (
                    <td rowSpan={g.items.length} className="px-3 py-3 align-top">
                      <div className="flex items-center gap-2">
                        <div className="w-8 h-8 rounded-full bg-brand-100 text-brand-700 text-xs font-bold flex items-center justify-center shrink-0">
                          {g.userName.charAt(0) || "?"}
                        </div>
                        <div className="min-w-0">
                          <p className="text-[13px] font-bold text-gray-800 truncate">{g.userName || "이름없음"}</p>
                          <p className="text-[11px] text-gray-400 truncate">{g.userEmail}</p>
                        </div>
                      </div>
                    </td>
                  )}
                  <td className="px-3 py-3">
                    <p className="text-[13px] text-gray-700">{c.productName}</p>
                    {c.variantName && <p className="text-[11px] text-gray-400">{c.variantName}</p>}
                    <button
                      onClick={() => setMiniProduct({ productName: c.productName, variantName: c.variantName, price: c.price, quantity: c.quantity, thumbnail: c.thumbnail })}
                      className="mt-1 inline-flex items-center gap-1 px-2 py-1 rounded-md bg-gray-50 hover:bg-brand-50 border border-gray-200 hover:border-brand-200 text-gray-600 hover:text-brand-700 text-[11px] font-semibold transition-colors"
                    >
                      <Icon name="Package" size={11} className="shrink-0" /> 상품 상세
                    </button>
                  </td>
                  <td className="text-center px-3 py-3 text-[13px] text-gray-600">{c.quantity}</td>
                  <td className="px-3 py-3 text-[12px] text-gray-500">{formatDateTime(c.createdAt)}</td>
                  {idx === 0 && (
                    <td rowSpan={g.items.length} className="text-center px-3 py-3 align-top">
                      <div className="flex items-center justify-center gap-1">
                        <button
                          type="button"
                          disabled
                          title={CART_ALIMTALK_HINT}
                          className="inline-flex items-center gap-1 px-3 py-1.5 rounded-lg bg-gray-50 border border-gray-200 text-gray-400 text-[12px] font-bold cursor-not-allowed"
                        >
                          <Icon name="Notification" size={12} /> 준비중
                        </button>
                        <button
                          onClick={() => handleDeleteGroup(g)}
                          disabled={deleting}
                          className="inline-flex items-center gap-1 px-3 py-1.5 rounded-lg bg-white hover:bg-red-50 border border-red-200 text-red-600 text-[12px] font-bold transition-colors disabled:opacity-40 disabled:cursor-not-allowed"
                        >
                          <Trash2 size={12} /> 삭제
                        </button>
                      </div>
                    </td>
                  )}
                </tr>
              ))
            )}
          </tbody>
        </table>
        <Pagination currentPage={groupPage} totalPages={groupTotalPages} onPageChange={setGroupPage} />
      </div>

      {/* 카드 (모바일) */}
      <div className="md:hidden space-y-3">
        {groupPageItems.map((g) => (
          <div key={g.userId} className="bg-white rounded-2xl border border-gray-100 shadow-sm p-4">
            <div className="flex items-center justify-between gap-2 mb-3">
              <label className="flex items-center gap-2 cursor-pointer min-w-0">
                <input
                  type="checkbox"
                  checked={selected.has(g.userId)}
                  onChange={() => toggleOne(g.userId)}
                  className="w-4 h-4 rounded accent-brand-500 shrink-0"
                />
                <div className="w-8 h-8 rounded-full bg-brand-100 text-brand-700 text-xs font-bold flex items-center justify-center shrink-0">
                  {g.userName.charAt(0) || "?"}
                </div>
                <div className="min-w-0">
                  <p className="text-[13px] font-bold text-gray-800 truncate">{g.userName || "이름없음"}</p>
                  <p className="text-[11px] text-gray-400 truncate">{g.userEmail}</p>
                </div>
              </label>
              <div className="flex items-center gap-1 shrink-0">
                <button
                  type="button"
                  disabled
                  title={CART_ALIMTALK_HINT}
                  className="inline-flex items-center gap-1 px-3 py-1.5 rounded-lg bg-gray-50 border border-gray-200 text-gray-400 text-[12px] font-bold cursor-not-allowed"
                >
                  <Icon name="Notification" size={12} /> 준비중
                </button>
                <button
                  onClick={() => handleDeleteGroup(g)}
                  disabled={deleting}
                  className="inline-flex items-center gap-1 px-3 py-1.5 rounded-lg bg-white hover:bg-red-50 border border-red-200 text-red-600 text-[12px] font-bold transition-colors disabled:opacity-40 disabled:cursor-not-allowed"
                >
                  <Trash2 size={12} /> 삭제
                </button>
              </div>
            </div>
            <div className="space-y-2 pl-1">
              {g.items.map((c) => (
                <div key={c.id} className="flex items-center justify-between gap-2 text-[12px]">
                  <div className="min-w-0">
                    <p className="text-gray-700 truncate">
                      {c.productName}
                      {c.variantName && <span className="text-gray-400"> · {c.variantName}</span>}
                    </p>
                    <p className="text-[11px] text-gray-400">{formatDateTime(c.createdAt)}</p>
                  </div>
                  <div className="flex items-center gap-2 shrink-0">
                    <span className="text-gray-500">{c.quantity}개</span>
                    <button
                      onClick={() => setMiniProduct({ productName: c.productName, variantName: c.variantName, price: c.price, quantity: c.quantity, thumbnail: c.thumbnail })}
                      className="inline-flex items-center gap-1 px-2 py-1 rounded-md bg-gray-50 hover:bg-brand-50 border border-gray-200 text-gray-600 text-[11px] font-semibold transition-colors"
                    >
                      <Icon name="Package" size={11} /> 상세
                    </button>
                  </div>
                </div>
              ))}
            </div>
          </div>
        ))}
        <Pagination currentPage={groupPage} totalPages={groupTotalPages} onPageChange={setGroupPage} />
      </div>

      </>
      )}

      {/* 상품 상세 미니 모달 */}
      {miniProduct && <ProductMiniModal product={miniProduct} onClose={() => setMiniProduct(null)} />}

      {/* 주문서 모아보기 모달 */}
      {showCollect && (
        <SheetCollectModal
          title="장바구니 모아보기"
          subtitle={`총 ${groups.length}명`}
          html={buildCartSheetsHtml(groups, sellerName, false)}
          onPrint={downloadPDF}
          onClose={() => setShowCollect(false)}
        />
      )}

    </div>
  );
}
