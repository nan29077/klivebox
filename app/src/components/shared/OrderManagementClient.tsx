"use client";

import { kstYmd } from "@/lib/kstDate";
import { orderShippingText } from "@/lib/shipping";
import { roomFetch } from "@/lib/live/roomClient";
import NoImagePlaceholder from "@/components/shared/NoImagePlaceholder";
import { Icon } from '@/components/shared/Icon';
import { useState, useMemo, useTransition } from "react";
import type { OrderListInfo, OrderSalesSummary } from "@/lib/orderListShared";
import { useRouter } from "next/navigation";
import {X, Truck, CheckCircle2, RotateCcw, Share2, Printer, Calculator, Building2, Loader2, Phone, Ban, ExternalLink, Download, Eye, Package, ChevronDown, User as UserIcon} from 'lucide-react';
import { useAppDialog } from "@/components/shared/AppDialog";
import { paymentMethodLabel } from "@/lib/payment";
import type { OrderFeeInfo, OrderFeeLine } from "@/lib/orderFee";
import PurchaseOrderModal from "@/components/shared/PurchaseOrderModal";
import InstallmentNotice from "@/components/shared/InstallmentNotice";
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
import { startOfTodaySeoul } from "@/lib/shopOrderSettlement";
import { formatPrice, fmtDateTime, fmtPhone } from "@/lib/format";
import { getOrderStatus, getDeliveryStatus, DELIVERY_STATUS, type StatusTone } from "@/lib/statusLabels";
import { COURIERS, COURIER_OTHER, courierLabel, courierTrackUrl, findCourier, normalizeTracking } from "@/lib/courier";
import { StatusBadge } from "@/components/ui/StatusBadge";
import { Button, buttonClass } from "@/components/ui/Button";
import { Modal, ModalActions } from "@/components/ui/Modal";
import { EmptyState } from "@/components/ui/States";
import { PageHeader } from "@/components/ui/PageHeader";
import { useToast } from "@/components/ui/Toast";
import { copyText } from "@/lib/clipboard";
import CancelApprovedModal, { SETTLEMENT_NOTE_FULL, type CancelApprovedInfo } from "@/components/shared/CancelApprovedModal";
import CancelImpactNote from "@/components/shared/CancelImpactNote";
import { useCancelImpactGate, fetchCancelImpactMessage, withImpactNote } from "@/lib/cancelImpactClient";

type OrderType = "all" | "normal" | "live" | "myproduct";

/**
 * 배송 처리에서 고를 수 있는 단계 (결제 완료 → 상품 준비중 → 배송 준비중 → 배송중 → 배송 완료).
 * 취소 계열(CANCELLED · CANCEL_REQUESTED · CANCEL_COMPLETED)은 결제취소 흐름의 결과로만 정해지므로 고를 수 없다.
 */
const DELIVERY_STAGE_KEYS = ["PAYMENT_COMPLETED", "PREPARING", "SHIPPED", "DELIVERING", "DELIVERED"] as const;
/** 송장을 처음 넣으면 '배송중' 으로 올려 주는 배송 전 단계 */
const PRE_SHIPPING_STAGES = ["PAYMENT_COMPLETED", "PREPARING", "SHIPPED"];

/**
 * 주문의 배송 단계 — 목록 배지·필터·탭 배지가 모두 이 값 하나를 본다.
 * deliveryStatus 가 비어 있는 옛 주문은 order.status 로 보정한다(결제 완료/배송중/배송 완료).
 */
const CANCEL_DELIVERY_VALUES = ["CANCELLED", "CANCEL_REQUESTED", "CANCEL_COMPLETED"];

/** 배송 처리 저장 결과 — 목록에 덧입히는 값 (shippedAt 은 서버가 발송일을 찍었을 때만) */
export type DeliveryUpdate = {
  deliveryStatus: string;
  deliveryCourier: string | null;
  deliveryTracking: string | null;
  shippedAt?: string | null;
};
export function orderDeliveryStage(o: {
  status?: string | null;
  deliveryStatus?: string | null;
  paymentStatus?: string | null;
}): string | null {
  // 전액 취소·환불된 주문은 배송 대기가 아니다 — 전액 부분취소(시드페이 취소)는 deliveryStatus 를
  // 'PAYMENT_COMPLETED' 그대로 두므로 주문 상태로 먼저 거른다(탭 배지·카드·필터가 '발송 대기'로 세지 않게).
  if (
    ["CANCELLED", "REFUNDED", "REFUND_REQUESTED"].includes(String(o.status ?? "")) ||
    o.paymentStatus === "REFUNDED"
  ) {
    return o.deliveryStatus && CANCEL_DELIVERY_VALUES.includes(o.deliveryStatus) ? o.deliveryStatus : null;
  }
  if (o.deliveryStatus) return o.deliveryStatus;
  switch (o.status) {
    case "PAID":
    case "CONFIRMED":
      return "PAYMENT_COMPLETED";
    case "SHIPPING":
      return "DELIVERING";
    case "DELIVERED":
      return "DELIVERED";
    default:
      return null;
  }
}

/** 배송상태 필터 (취소·부분취소 포함) — 셀렉박스 대신 버튼으로 펼쳐 쓴다. 라벨은 lib/statusLabels 기준 */
const DELIVERY_STATUS_FILTERS = [
  { value: "all", label: "전체" },
  ...DELIVERY_STAGE_KEYS.map((k) => ({ value: k, label: DELIVERY_STATUS[k].label })),
  { value: "CANCEL_REQUESTED", label: "취소 요청중" },
  { value: "CANCEL_COMPLETED", label: "취소 완료" },
  { value: "PARTIAL_CANCEL_REQUESTED", label: "부분취소 요청중" },
  { value: "PARTIAL_CANCEL_COMPLETED", label: "부분취소 완료" },
];

/** 상단 상태 카드 — 배송상태 필터의 바로가기 (같은 건수·같은 필터를 쓴다) */
const DELIVERY_STAGE_CARDS = ["PAYMENT_COMPLETED", "PREPARING", "DELIVERING", "DELIVERED"] as const;

/** 정렬 — 주문서 탭의 정렬 select 와 같은 방식 */
const SORT_OPTIONS = [
  { value: "date_desc", label: "최신순" },
  { value: "date_asc", label: "오래된순" },
  { value: "amount_desc", label: "금액 높은순" },
  { value: "amount_asc", label: "금액 낮은순" },
] as const;
type SortKey = (typeof SORT_OPTIONS)[number]["value"];

interface OrderItem {
  id: string;
  productId: string;
  productName: string;
  variantName?: string | null;
  price: number;
  quantity: number;
  totalPrice: number;
  thumbnail?: string | null;
  // 발주서 구분 필터용 공급자 메타(파트너/브랜드 페이지에서만 채워짐)
  productMiddleAdminId?: string | null; // 상품 직접 등록 파트너
  brandId?: string | null; // 상품의 브랜드 id
  brandMiddleAdminId?: string | null; // 브랜드를 관리하는 파트너
  isVoiceRegistered?: boolean; // AI 비서에 말로 등록한 상품(셀러 페이지에서만 채워짐)
}

function VoiceTag() {
  return <span className="ml-1 inline-flex items-center rounded bg-brand-50 px-1.5 py-0.5 align-middle text-[10px] font-bold text-brand-700">말로 등록</span>;
}

interface Order {
  id: string;
  orderNumber: string;
  userName: string;
  userEmail?: string;
  sellerName: string;
  sellerId?: string;
  brandName?: string | null;
  brandId?: string | null;
  finalAmount: number;
  totalAmount: number;
  shippingFee: number;
  discountAmount: number;
  discountType?: string | null;
  status: string;
  paymentStatus?: string | null;
  paymentMethod?: string | null;
  shippingName?: string | null;
  shippingPhone?: string | null;
  shippingAddress?: string | null;
  shippingMemo?: string | null;
  snsAccounts?: { platform: string; handle: string }[] | null;
  createdAt: string;
  paidAt?: string | null;
  shippedAt?: string | null;
  deliveredAt?: string | null;
  thumbnail?: string | null;
  items: OrderItem[];
  canViewDetail?: boolean;
  feeInfo?: OrderFeeInfo | null;
  deliveryStatus?: string | null;
  deliveryCourier?: string | null;
  deliveryTracking?: string | null;
  deliveryUpdatedAt?: string | null;
  // 결제취소 필드
  cancelStatus?: string | null;
  cancelType?: string | null;
  cancelAmount?: number | null;
  cancelFromSettlement?: boolean | null;
  // 부분취소 (관리자 전용 PG 부분환불)
  canPgCancel?: boolean;
  buyerCancelRequested?: boolean;
  partialCancelAmount?: number;
  /** 할부개월 (일시불 0, 모르면 null) — 할부 건은 카드사가 부분취소를 거절할 수 있어 미리 안내한다 */
  installmentMonths?: number | null;
  // 셀러 부분취소 요청 (주문별 최신 1건 — REQUESTED 또는 최근 반려 건)
  partialCancelRequest?: {
    id: string;
    amount: number;
    reason: string;
    status: string; // REQUESTED | REJECTED
    createdAt: string;
    rejectReason?: string | null;
    processedAt?: string | null;
  } | null;
  // 패키지 주문 여부
  isPackageOrder?: boolean;
}

// 정산 수수료 안내 상태 배지 색 (StatusBadge tone)
const FEE_STATUS_TONE: Record<string, StatusTone> = {
  scheduled: "info",
  pending: "neutral",
  excluded: "danger",
};

function feeLineClass(l: OrderFeeLine): string {
  const weight = l.strong ? " font-bold" : " font-medium";
  if (l.tone === "fee") return "text-red-500" + weight;
  if (l.tone === "settle") return "text-brand-600" + weight;
  if (l.tone === "muted") return "text-gray-400" + weight;
  return "text-gray-800" + weight;
}

// 주문 상세보기 · 정산 수수료 안내 섹션 (펼침 영역/상세 모달 공용)
function OrderFeeSection({ fee }: { fee: OrderFeeInfo }) {
  const tone = FEE_STATUS_TONE[fee.statusTone] || "neutral";
  return (
    <div className="bg-gray-50 rounded-xl p-4 space-y-3">
      <div className="flex items-center justify-between gap-2">
        <p className="text-xs font-bold text-gray-700 flex items-center gap-1">
          <Icon name="Receipt" size={12} /> 정산 수수료 안내
        </p>
        <StatusBadge tone={tone} className="whitespace-nowrap">
          {fee.statusLabel}
        </StatusBadge>
      </div>
      <p className="text-[10px] text-gray-400 flex items-center gap-1">
        <Calculator size={10} /> {fee.viewpointLabel}
      </p>
      <div className="space-y-2">
        {fee.items.map((card, ci) => (
          <div key={ci} className="bg-white rounded-lg border border-gray-100 p-3">
            <div className="flex items-center justify-between gap-2 mb-1.5">
              <p className="text-[11px] font-semibold text-gray-800 truncate">
                {card.title}
                {card.option && <span className="text-gray-400 font-normal"> · {card.option}</span>}
              </p>
              <span className="text-[9px] font-bold text-gray-500 bg-gray-100 px-1.5 py-0.5 rounded-full whitespace-nowrap">
                {card.typeLabel}
              </span>
            </div>
            <div className="space-y-1">
              {card.lines.map((l, li) => (
                <div key={li} className="flex justify-between gap-2 text-[11px]">
                  <span className="text-gray-500">{l.label}</span>
                  <span className={feeLineClass(l)}>{l.value}</span>
                </div>
              ))}
            </div>
          </div>
        ))}
      </div>
      {fee.summary.length > 0 && (
        <div className="pt-2 border-t border-gray-200 space-y-1">
          {fee.summary.map((l, i) => (
            <div key={i} className="flex justify-between gap-2 text-xs">
              <span className="text-gray-600">{l.label}</span>
              <span className={feeLineClass(l)}>{l.value}</span>
            </div>
          ))}
        </div>
      )}
      <p className="text-[10px] text-gray-400 flex items-center gap-1">
        <Icon name="Wallet" size={10} /> 실제 정산액은 환불·정산일 규칙에 따라 달라질 수 있습니다.
      </p>
    </div>
  );
}

interface Props {
  orders: Order[];
  role: "SUPER_ADMIN" | "MIDDLE_ADMIN" | "SELLER" | "BRAND_ADMIN";
  sellers?: { id: string; name: string }[];
  brands?: { id: string; name: string }[];
  // 발주서 구분 필터: "admin"(최고관리자) / "middle"(파트너). 미지정 시 미표시
  poFilter?: "admin" | "middle";
  middleAdmins?: { id: string; name: string }[]; // 최고관리자용 파트너 목록
  currentMiddleId?: string; // 파트너 페이지: 본인 파트너 id
  brandManagerMap?: Record<string, string>; // brandId → 관리 파트너명(표시용)
  canManageDelivery?: boolean; // true: 배송 상태 수정 가능 (SUPER_ADMIN, BRAND_ADMIN, MIDDLE_ADMIN)
  /**
   * 계좌이체 주문서로 입금 확인된 금액 (모니터링 전용).
   * ★ 셀러가 자기 계좌로 직접 받은 돈이라 정산·출금과 무관하다.
   *   넘기지 않으면 카드 자체가 표시되지 않는다.
   */
  accountDeposit?: { total: number; count: number; today: number } | null;
  accountDepositLoading?: boolean;
  /**
   * 카드결제 주문서(SocialOrder, paymentStatus=PAID) 매출 합산용.
   * paidAt 기준으로 총/오늘/기간별 매출 카드와 상단 총건수·총액에 반영된다.
   */
  socialSales?: { amount: number; paidAt: string }[];
  /**
   * true: 페이지 제목(h1 "주문 관리")을 그리지 않는다 — 셀러 주문 관리처럼 바깥(탭 위)에 PageHeader 가 있을 때.
   * 총 건수·금액 요약은 매출 카드 위 한 줄로 보여 준다.
   */
  embedded?: boolean;
  /** 목록을 일부만 불러오는 화면(본사·파트너·브랜드·총판)에서만 넘긴다 — 더 보기·전체 주문에서 찾기 */
  listInfo?: OrderListInfo;
  /** 목록을 일부만 불러왔을 때의 전체 주문 매출(서버 계산). 없으면 불러온 주문으로 계산한다 */
  salesSummary?: OrderSalesSummary | null;
  /** 처음 열 때 검색창에 넣어 둘 값 — 대시보드 '최근 주문'에서 눌러 들어온 주문번호 */
  initialSearch?: string;
  /**
   * 셀러의 배송 시작 알림톡 스위치 값(SellerProfile.shippingAlimtalkEnabled) — 배송 처리 모달 안내 문구에만 쓴다.
   * 넘기지 않으면(관리자 화면) 일반 안내를 보여 준다.
   */
  shippingAlimtalkEnabled?: boolean;
  /**
   * 배송 처리 저장 직후 알림 — 셀러 주문 관리가 저장 결과를 들고 있다가(탭을 오가도 유지)
   * 탭 배지·목록에 반영하는 데 쓴다.
   */
  onDeliveryChange?: (orderId: string, update: DeliveryUpdate) => void;
}

/* ── 배송 처리 모달 ──
 * 주문서 상세(ShopOrderManageModal)의 '택배 송장' 블록과 같은 방식:
 * 택배사 코드표(lib/courier) 선택 + 기타 직접 입력, 송장 형식 검사(normalizeTracking), [배송조회] 링크.
 * 송장은 선택 입력. 송장을 처음 넣을 때 배송 전 단계면 '배송중' 으로 올려 저장한다(주문서와 같은 규칙).
 */
function DeliveryModal({
  orderId,
  orderNumber,
  current,
  alreadyShipped,
  shippingAlimtalkEnabled,
  allowCancelStatus = false,
  onClose,
  onSaved,
}: {
  orderId: string;
  orderNumber?: string;
  current: { status?: string | null; courier?: string | null; tracking?: string | null };
  /** 이미 발송(배송중) 처리된 적이 있는 주문 — 알림톡을 다시 보내지 않는다는 안내용 */
  alreadyShipped?: boolean;
  shippingAlimtalkEnabled?: boolean;
  /**
   * true: 예전처럼 취소 계열(취소·취소 요청중·취소 완료)도 고를 수 있다.
   * 별도 취소 흐름이 없는 화면(브랜드·파트너·총판)용 — 셀러·최고관리자는 결제취소/부분취소 흐름을 쓴다.
   */
  allowCancelStatus?: boolean;
  onClose: () => void;
  onSaved: (updated: DeliveryUpdate) => void;
}) {
  const toast = useToast();
  const initialStatus = current.status || "PAYMENT_COMPLETED";
  // 저장된 택배사가 코드표에 있으면 그 코드, 없으면 '기타' + 직접 적은 이름으로 복원한다.
  const initialCourier = String(current.courier ?? "").trim();
  const savedTracking = String(current.tracking ?? "").trim();
  const [status, setStatus] = useState(initialStatus);
  const [courierCode, setCourierCode] = useState<string>(
    !initialCourier ? "" : findCourier(initialCourier) ? initialCourier : COURIER_OTHER,
  );
  const [courierOther, setCourierOther] = useState<string>(
    initialCourier && !findCourier(initialCourier) ? initialCourier : "",
  );
  const [tracking, setTracking] = useState(current.tracking || "");
  const [saving, setSaving] = useState(false);
  const [err, setErr] = useState<string | null>(null);

  const courierValue = courierCode === COURIER_OTHER ? courierOther.trim() : courierCode;
  const trackUrl = courierTrackUrl(initialCourier, savedTracking);
  // 고를 수 있는 단계. 취소 계열을 못 고르는 화면에서 옛 주문에 취소 값이 저장돼 있으면 그대로 보이게만 둔다
  const selectable: string[] = allowCancelStatus
    ? [...DELIVERY_STAGE_KEYS, ...CANCEL_DELIVERY_VALUES]
    : [...DELIVERY_STAGE_KEYS];
  const statusOptions: string[] = selectable.includes(initialStatus) ? selectable : [...selectable, initialStatus];
  // 송장을 '처음' 넣는데 아직 배송 전 단계면 저장할 때 '배송중' 으로 올린다
  const willAutoShip = !savedTracking && tracking.trim() !== "" && PRE_SHIPPING_STAGES.includes(status);

  const handleSave = async () => {
    if (saving) return;
    const raw = tracking.trim();
    // 송장·택배사를 건드리지 않았으면 저장된 값을 그대로 보낸다 — 새 형식 검사를 하지 않아
    // 옛 주문(자유 입력 송장·택배사 없음)도 배송 상태만 바꿔 저장할 수 있다.
    const trackingChanged = raw !== savedTracking;
    let normalized: string | null = raw || null;
    if (raw && trackingChanged) {
      normalized = normalizeTracking(raw);
      if (!normalized) {
        setErr("운송장 번호 형식을 확인해 주세요. 숫자·영문 6~30자리만 입력할 수 있어요.");
        return;
      }
      if (!courierValue) {
        setErr(courierCode === COURIER_OTHER ? "택배사 이름을 적어 주세요." : "택배사를 선택해 주세요.");
        return;
      }
    }
    const nextStatus = willAutoShip ? "DELIVERING" : status;
    setSaving(true);
    setErr(null);
    try {
      const res = await roomFetch(`/api/orders/${encodeURIComponent(orderId)}/delivery`, {
        method: "PATCH",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ deliveryStatus: nextStatus, deliveryCourier: courierValue || null, deliveryTracking: normalized }),
      });
      const data = await res.json().catch(() => ({}));
      if (!res.ok) { setErr(data.error || "저장에 실패했습니다."); return; }
      const shippedAtRes = data?.delivery?.shippedAt;
      onSaved({
        deliveryStatus: nextStatus,
        deliveryCourier: courierValue || null,
        deliveryTracking: normalized,
        ...(typeof shippedAtRes === "string" ? { shippedAt: shippedAtRes } : {}),
      });
      toast.success(willAutoShip ? "저장되었습니다. 배송 상태가 '배송중' 으로 바뀌었어요." : "저장되었습니다");
      onClose();
    } catch {
      setErr("저장 중 오류가 발생했습니다.");
    } finally {
      setSaving(false);
    }
  };

  const alimtalkNote = alreadyShipped
    ? "이미 발송 처리된 주문이라 송장을 고쳐도 배송 알림톡을 다시 보내지 않습니다."
    : shippingAlimtalkEnabled === true
      ? "송장을 넣고 처음 '배송중' 이 될 때 구매자에게 배송 시작 알림톡이 한 번 나갑니다."
      : shippingAlimtalkEnabled === false
        ? "배송 알림톡이 꺼져 있어요. 주문 관리 상단의 '배송 알림톡' 스위치에서 켤 수 있어요."
        : "송장을 넣고 처음 '배송중' 이 될 때, 셀러가 배송 알림톡을 켜 둔 경우에만 구매자에게 한 번 나갑니다.";

  return (
    <Modal
      open
      onClose={onClose}
      title="배송 처리"
      description={orderNumber}
      size="md"
      closeOnEsc={!saving}
      footer={<ModalActions onCancel={onClose} onConfirm={handleSave} confirmText="저장" confirmLoading={saving} />}
    >
      <div className="space-y-4">
        <div>
          <label htmlFor="delivery-status" className="block text-xs font-semibold text-gray-700 mb-1.5">배송 상태</label>
          <select
            id="delivery-status"
            value={status}
            onChange={e => setStatus(e.target.value)}
            className="input-field bg-white"
          >
            {statusOptions.map((k) => (
              <option key={k} value={k} disabled={!selectable.includes(k)}>
                {getDeliveryStatus(k).label}
              </option>
            ))}
          </select>
          {!allowCancelStatus && (
            <p className="mt-1.5 text-[11px] text-gray-400">취소는 [결제취소 요청]·[부분취소 요청]으로 진행해 주세요.</p>
          )}
        </div>
        <div>
          <p className="block text-xs font-semibold text-gray-700 mb-1.5">
            택배 송장 <span className="font-normal text-gray-400">(선택)</span>
          </p>
          <div className="flex gap-2">
            <select
              value={courierCode}
              onChange={(e) => setCourierCode(e.target.value)}
              aria-label="택배사"
              className="input-field bg-white !w-[136px] shrink-0 px-2"
            >
              <option value="">택배사 선택</option>
              {COURIERS.map((c) => (
                <option key={c.code} value={c.code}>{c.label}</option>
              ))}
            </select>
            <input
              type="text"
              value={tracking}
              onChange={e => setTracking(e.target.value)}
              placeholder="운송장 번호"
              autoComplete="off"
              aria-label="운송장 번호"
              className="input-field min-w-0 flex-1 tabular-nums"
            />
          </div>
          {courierCode === COURIER_OTHER && (
            <input
              value={courierOther}
              onChange={(e) => setCourierOther(e.target.value.slice(0, 50))}
              placeholder="택배사 이름을 적어 주세요"
              autoComplete="off"
              aria-label="택배사 이름"
              className="input-field mt-2"
            />
          )}
          {savedTracking && (
            <div className="mt-2 flex items-center justify-between gap-2 text-[11px] text-gray-500">
              <span className="min-w-0 truncate">
                저장된 송장: {courierLabel(initialCourier) || "택배사 미지정"} · <span className="select-all tabular-nums">{savedTracking}</span>
              </span>
              {trackUrl && (
                <a
                  href={trackUrl}
                  target="_blank"
                  rel="noopener noreferrer"
                  className={buttonClass("secondary", "sm", { className: "shrink-0" })}
                >
                  <ExternalLink size={12} /> 배송조회
                </a>
              )}
            </div>
          )}
          {willAutoShip && (
            <p className="mt-1.5 text-[11px] font-semibold text-brand-700">저장하면 배송 상태가 &apos;배송중&apos; 으로 바뀝니다.</p>
          )}
          <p className="mt-1.5 text-[11px] text-gray-400 leading-relaxed">{alimtalkNote}</p>
        </div>
        {err && <p className="text-[12px] text-red-500" role="alert">{err}</p>}
      </div>
    </Modal>
  );
}

/* ── cancelStatus 배지 문구/색 (lib/statusLabels 의 주문 취소 단계 + 입금 후 취소 세부 구분) ── */
const CANCEL_STATUS_MAP: Record<string, { label: string; tone: StatusTone }> = {
  REQUESTED:                { label: "취소 요청중",                         tone: "pending" },
  DEPOSIT_CONFIRMED_NORMAL: { label: "취소 요청중(입금 완료)",              tone: "pending" },
  DEPOSIT_CONFIRMED_SETTLE: { label: "정산금 차감 · 취소 요청중(입금 완료)", tone: "pending" },
  APPROVED:                 { label: "환불 처리 중",                         tone: "info" },
  COMPLETED:                { label: "취소 완료",                           tone: "neutral" },
};

function getCancelBadgeKey(cancelStatus: string | null | undefined, cancelFromSettlement?: boolean | null): string | null {
  if (!cancelStatus) return null;
  if (cancelStatus === "DEPOSIT_CONFIRMED") {
    return cancelFromSettlement ? "DEPOSIT_CONFIRMED_SETTLE" : "DEPOSIT_CONFIRMED_NORMAL";
  }
  return cancelStatus;
}

/* ── 부분취소 모달 (최고관리자 전용, 시드페이 부분환불 + 정산 자동 차감) ── */
function PartialCancelModal({
  order,
  request,
  onClose,
  onDone,
}: {
  order: { id: string; orderNumber: string; finalAmount: number; partialCancelAmount?: number; installmentMonths?: number | null };
  // 셀러 부분취소 요청 승인 모드 — 금액·사유가 미리 채워지고 성공 시 요청이 APPROVED 로 마감된다
  request?: { id: string; amount: number; reason: string } | null;
  onClose: () => void;
  /** 처리 성공 — 부모가 목록을 새로 불러오고 토스트(직접 부분취소) 또는 승인 완료 모달(셀러 요청 승인)을 띄운다 */
  onDone: (message: string, result?: { amount: number; skipPg: boolean }) => void;
}) {
  const prevCancelled = order.partialCancelAmount ?? 0;
  const remain = order.finalAmount - prevCancelled;
  const [amount, setAmount] = useState(request ? request.amount.toLocaleString("ko-KR") : "");
  const [reason, setReason] = useState(request?.reason ?? "");
  const [err, setErr] = useState<string | null>(null);
  const [pgFailedData, setPgFailedData] = useState<{ error: string; pgSettledCannotCancel?: boolean } | null>(null);
  const [submitting, setSubmitting] = useState(false);

  const num = parseInt(amount.replace(/[^0-9]/g, ""), 10);
  const amountValid = Number.isFinite(num) && num > 0 && num <= remain;
  const isFullCancel = amountValid && num === remain;
  // 셀러 출금 가능 금액이 모자라지는 경우 안내(취소는 막지 않음) — 안내가 있으면 한 번 더 눌러야 진행
  const impact = useCancelImpactGate("ORDER", order.id);

  const submit = async () => {
    if (!amountValid || submitting) return;
    setSubmitting(true);
    setErr(null);
    setPgFailedData(null);
    if (!(await impact.check(num))) {
      setSubmitting(false);
      return;
    }
    try {
      const res = await roomFetch("/api/payments/seedpay/cancel", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          orderId: order.id,
          partialAmount: num,
          reason: reason || undefined,
          requestId: request?.id,
        }),
      });
      const data = await res.json().catch(() => ({}));
      if (!res.ok) {
        if (data.pgCancelFailed) {
          setPgFailedData({
            error: data.error || "시드페이 취소에 실패했습니다.",
            pgSettledCannotCancel: data.pgSettledCannotCancel === true,
          });
        } else {
          setErr(data.error || "부분취소에 실패했습니다.");
        }
        setSubmitting(false);
        return;
      }
      if (data.pending) { onDone("해외결제사가 환불을 처리 중입니다."); return; }
      onDone(isFullCancel ? "전액 취소되었습니다." : "부분취소되었습니다.", { amount: num, skipPg: false });
    } catch {
      setErr("부분취소 요청 중 오류가 발생했습니다.");
      setSubmitting(false);
    }
  };

  const submitSkipPg = async () => {
    if (!amountValid || submitting) return;
    setSubmitting(true);
    setPgFailedData(null);
    setErr(null);
    try {
      const res = await roomFetch("/api/payments/seedpay/cancel", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          orderId: order.id,
          partialAmount: num,
          reason: reason || undefined,
          requestId: request?.id,
          skipPgCancel: true,
        }),
      });
      const data = await res.json().catch(() => ({}));
      if (!res.ok) {
        setErr(data.error || "처리에 실패했습니다.");
        setSubmitting(false);
        return;
      }
      onDone("승인 처리되었습니다.", { amount: num, skipPg: true });
    } catch {
      setErr("처리 중 오류가 발생했습니다.");
      setSubmitting(false);
    }
  };

  return (
    <Modal
      open
      onClose={onClose}
      title="부분취소 (환불)"
      description="시드페이 환불과 셀러 정산 차감이 함께 처리됩니다"
      size="sm"
      closeOnEsc={!submitting}
      footer={
        <ModalActions
          onCancel={submitting ? undefined : onClose}
          cancelText="닫기"
          onConfirm={submit}
          confirmText={isFullCancel ? "전액 취소" : "부분취소"}
          confirmVariant="danger"
          confirmLoading={submitting}
          confirmDisabled={!amountValid}
        />
      }
    >
      <div className="space-y-3">
        <div className="bg-gray-50 border border-gray-100 rounded-xl px-4 py-3 space-y-1.5">
          <div className="flex justify-between text-xs text-gray-500">
            <span>주문번호</span>
            <span className="font-semibold text-gray-700">{order.orderNumber}</span>
          </div>
          <div className="flex justify-between text-xs text-gray-500">
            <span>결제 금액</span>
            <span className="font-semibold text-gray-700">{formatPrice(order.finalAmount)}</span>
          </div>
          {prevCancelled > 0 && (
            <div className="flex justify-between text-xs text-gray-500">
              <span>기존 부분취소</span>
              <span className="font-semibold text-red-500">-{formatPrice(prevCancelled)}</span>
            </div>
          )}
          <div className="flex justify-between text-xs text-gray-500">
            <span>취소 가능 잔액</span>
            <span className="font-bold text-red-600">{formatPrice(remain)}</span>
          </div>
          {request && (
            <div className="pt-1.5 mt-0.5 border-t border-gray-200 text-[11px] text-brand-700 font-semibold">
              셀러 부분취소 요청 승인 처리 — 요청 금액 {formatPrice(request.amount)}
            </div>
          )}
        </div>

        {/* 할부 건은 카드사가 부분취소를 거절(시드페이 9999)하는 일이 잦다 — 승인 전에 알린다 */}
        <InstallmentNotice months={order.installmentMonths} />

        <div>
          <label className="block text-xs font-semibold text-gray-700 mb-1.5">취소(환불) 금액 <span className="text-red-500">*</span></label>
          <input
            type="text"
            inputMode="numeric"
            value={amount}
            onChange={(e) => {
              const digits = e.target.value.replace(/[^0-9]/g, "");
              setAmount(digits ? Number(digits).toLocaleString("ko-KR") : "");
            }}
            placeholder="예: 129,000"
            className="input-field font-semibold"
          />
          {Number.isFinite(num) && num > remain && (
            <p className="text-[11px] text-red-500 mt-1">취소 가능 잔액을 초과했습니다.</p>
          )}
          {isFullCancel && (
            <p className="text-[11px] text-brand-700 mt-1 font-semibold">
              잔액 전액 취소입니다. 주문이 전체취소(환불 완료) 처리됩니다.
            </p>
          )}
        </div>

        <div>
          <label className="block text-xs font-semibold text-gray-700 mb-1.5">취소 사유 (선택)</label>
          <input
            type="text"
            value={reason}
            onChange={(e) => setReason(e.target.value)}
            placeholder="예: 품절 상품 환불"
            className="input-field"
          />
        </div>

        <CancelImpactNote note={impact.note} confirmLabel={isFullCancel ? "전액 취소" : "부분취소"} />
        {err && <p className="text-[11px] text-red-500 font-semibold" role="alert">{err}</p>}
        {pgFailedData && (
          <div className="rounded-xl bg-brand-50 border border-brand-200 p-3 space-y-2">
            {pgFailedData.pgSettledCannotCancel ? (
              <p className="text-[11.5px] text-brand-700 font-semibold leading-relaxed">
                시드페이 정산이 확정된 건입니다. 시드페이에 연락하여 입금 후 취소를 진행해 주세요.
                완료 후 아래 버튼을 눌러 승인 처리하세요.
              </p>
            ) : (
              <p className="text-[11.5px] text-brand-700 font-semibold leading-relaxed">
                {pgFailedData.error}
                <br />이미 시드페이에서 직접 처리하셨다면 아래 버튼을 누르세요.
              </p>
            )}
            <Button
              size="md"
              fullWidth
              onClick={submitSkipPg}
              disabled={!amountValid}
              loading={submitting}
            >
              PG 취소 없이 승인 처리
            </Button>
          </div>
        )}
        <p className="text-[11px] text-gray-400 leading-relaxed">
          확인 즉시 시드페이로 실제 환불이 요청되며 되돌릴 수 없습니다. 취소분은 셀러 정산
          예정/확정 금액에서 자동으로 차감됩니다.
        </p>
      </div>
    </Modal>
  );
}

/* ── 부분취소 요청 모달 (셀러 → 관리자 승인, 실제 환불은 승인 시 실행) ── */
function PartialCancelRequestModal({
  order,
  onClose,
  onDone,
}: {
  order: { id: string; orderNumber: string; finalAmount: number; partialCancelAmount?: number; installmentMonths?: number | null };
  onClose: () => void;
  /** 요청 성공 — 부모가 목록을 새로 불러오고 토스트를 띄운다 */
  onDone: (message: string) => void;
}) {
  const prevCancelled = order.partialCancelAmount ?? 0;
  const remain = order.finalAmount - prevCancelled;
  const [amount, setAmount] = useState("");
  const [reason, setReason] = useState("");
  const [err, setErr] = useState<string | null>(null);
  const [submitting, setSubmitting] = useState(false);

  const num = parseInt(amount.replace(/[^0-9]/g, ""), 10);
  const amountValid = Number.isFinite(num) && num > 0 && num <= remain;
  const canSubmit = amountValid && reason.trim().length > 0;
  // 출금 가능 금액이 모자라지는 경우 안내(취소는 막지 않음) — 안내가 있으면 한 번 더 눌러야 진행
  const impact = useCancelImpactGate("ORDER", order.id);

  const submit = async () => {
    if (!canSubmit || submitting) return;
    setSubmitting(true);
    setErr(null);
    if (!(await impact.check(num))) {
      setSubmitting(false);
      return;
    }
    try {
      const res = await roomFetch(`/api/orders/${encodeURIComponent(order.id)}/partial-cancel-request`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ amount: num, reason: reason.trim() }),
      });
      const data = await res.json().catch(() => ({}));
      if (!res.ok) {
        setErr(data.error || "부분취소 요청에 실패했습니다.");
        setSubmitting(false);
        return;
      }
      onDone("부분취소 요청이 접수되었습니다. 관리자 승인 후 환불이 진행됩니다.");
    } catch {
      setErr("부분취소 요청 중 오류가 발생했습니다.");
      setSubmitting(false);
    }
  };

  return (
    <Modal
      open
      onClose={onClose}
      title="부분취소 요청"
      description="관리자 승인 후 환불되며, 취소분은 정산에서 차감됩니다"
      size="sm"
      closeOnEsc={!submitting}
      footer={
        <ModalActions
          onCancel={submitting ? undefined : onClose}
          cancelText="닫기"
          onConfirm={submit}
          confirmText="부분취소 요청"
          confirmLoading={submitting}
          confirmDisabled={!canSubmit}
        />
      }
    >
      <div className="space-y-3">
        <div className="bg-gray-50 border border-gray-100 rounded-xl px-4 py-3 space-y-1.5">
          <div className="flex justify-between text-xs text-gray-500">
            <span>주문번호</span>
            <span className="font-semibold text-gray-700">{order.orderNumber}</span>
          </div>
          <div className="flex justify-between text-xs text-gray-500">
            <span>결제 금액</span>
            <span className="font-semibold text-gray-700">{formatPrice(order.finalAmount)}</span>
          </div>
          {prevCancelled > 0 && (
            <div className="flex justify-between text-xs text-gray-500">
              <span>기존 부분취소</span>
              <span className="font-semibold text-red-500">-{formatPrice(prevCancelled)}</span>
            </div>
          )}
          <div className="flex justify-between text-xs text-gray-500">
            <span>취소 가능 잔액</span>
            <span className="font-bold text-brand-700">{formatPrice(remain)}</span>
          </div>
        </div>

        {/* 할부 건은 카드사가 부분취소를 거절하는 일이 잦다 — 요청 전에 알린다 */}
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
            placeholder="예: 129,000"
            className="input-field font-semibold"
          />
          {Number.isFinite(num) && num > remain && (
            <p className="text-[11px] text-red-500 mt-1">취소 가능 잔액을 초과했습니다.</p>
          )}
          {amountValid && num === remain && (
            <p className="text-[11px] text-brand-700 mt-1 font-semibold">
              잔액 전액 취소 요청입니다. 승인 시 주문이 전체취소(환불 완료) 처리됩니다.
            </p>
          )}
        </div>

        <div>
          <label className="block text-xs font-semibold text-gray-700 mb-1.5">요청 사유 <span className="text-red-500">*</span></label>
          <input
            type="text"
            value={reason}
            onChange={(e) => setReason(e.target.value)}
            placeholder="예: 품절 상품 1건 환불"
            className="input-field"
          />
        </div>

        <CancelImpactNote note={impact.note} confirmLabel="부분취소 요청" />
        {err && <p className="text-[11px] text-red-500 font-semibold" role="alert">{err}</p>}
        <p className="text-[11px] text-gray-400 leading-relaxed">
          요청 즉시 환불되지 않으며 관리자 확인 후 처리됩니다. 승인 시 구매자에게 환불되고
          취소분의 셀러 몫이 정산 예정/확정 금액에서 차감됩니다. 승인 전에는 철회할 수 있습니다.
        </p>
      </div>
    </Modal>
  );
}

/* ── 결제취소 요청 결과 모달 (당일: 접수 안내 / 결제일 이후: 취소 금액 입금 후 확인) ── */
function CancelRequestModal({
  orderId,
  cancelAmount,
  cancelType,
  cancelStatus,
  onClose,
  onDepositConfirmed,
}: {
  orderId: string;
  cancelAmount: number;
  cancelType: "SAME_DAY" | "POST_DAY";
  cancelStatus: string;
  onClose: () => void;
  onDepositConfirmed: () => void;
}) {
  const toast = useToast();
  const [depositing, setDepositing] = useState(false);
  const [err, setErr] = useState<string | null>(null);

  const handleDeposit = async () => {
    setDepositing(true);
    setErr(null);
    try {
      const res = await roomFetch(`/api/orders/${encodeURIComponent(orderId)}/cancel-deposit`, { method: "POST" });
      const data = await res.json().catch(() => ({}));
      if (!res.ok) { setErr(data.error || "처리에 실패했습니다."); return; }
      onDepositConfirmed();
      toast.success("입금 완료로 표시했습니다. 관리자 승인 후 취소됩니다.");
      onClose();
    } catch {
      setErr("처리 중 오류가 발생했습니다.");
    } finally {
      setDepositing(false);
    }
  };

  return (
    <Modal
      open
      onClose={onClose}
      title="결제취소 요청"
      size="md"
      closeOnBackdrop
      closeOnEsc={!depositing}
      footer={
        cancelType === "POST_DAY" && cancelStatus === "REQUESTED" ? (
          <ModalActions
            onCancel={onClose}
            cancelText="닫기"
            onConfirm={handleDeposit}
            confirmText="입금 완료"
            confirmLoading={depositing}
          />
        ) : (
          <Button variant="secondary" size="lg" fullWidth onClick={onClose}>닫기</Button>
        )
      }
    >
      <div className="space-y-3">
        {cancelType === "SAME_DAY" ? (
          <div className="bg-sky-50 rounded-xl p-3 text-sm text-sky-700">
            <p className="font-bold mb-1">당일 결제취소 요청이 접수되었습니다.</p>
            <p className="text-[12px]">관리자 승인 후 결제 취소가 진행됩니다.</p>
          </div>
        ) : (
          <>
            <div className="bg-brand-50 rounded-xl p-3 text-sm text-brand-800">
              <p className="font-bold mb-1">결제일 이후 취소 요청이 접수되었습니다.</p>
              <p className="text-[12px]">취소 금액을 먼저 입금한 후 [입금 완료]를 눌러 주세요.</p>
            </div>
            <div className="bg-gray-50 rounded-xl p-3 space-y-1.5">
              <div className="flex justify-between text-xs">
                <span className="text-gray-500">취소 금액</span>
                <span className="font-bold text-gray-900">{formatPrice(cancelAmount)}</span>
              </div>
              <p className="text-[11px] text-gray-400">입금 후 [입금 완료]를 눌러야 처리됩니다.</p>
            </div>
            {cancelStatus === "DEPOSIT_CONFIRMED" && (
              <div className="flex items-center gap-1.5 text-[12px] text-emerald-700 bg-emerald-50 rounded-lg px-3 py-2">
                <CheckCircle2 size={13} /> 입금 완료 — 관리자 승인 대기 중
              </div>
            )}
            {err && <p className="text-[12px] text-red-500" role="alert">{err}</p>}
          </>
        )}
      </div>
    </Modal>
  );
}

function escapeHtml(s: string | null | undefined): string {
  if (!s) return "";
  return String(s)
    .replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;")
    .replace(/"/g, "&quot;").replace(/'/g, "&#39;");
}

// 날짜별 주문서 일괄 출력용 인쇄 HTML 생성.
// 각 주문을 한 장(page-break)으로 구성하여 미리보기/PDF 저장/인쇄에 모두 사용한다.
// hideToolbar: 화면 안 미리보기(iframe)에서는 모달 머리의 [인쇄] 버튼 하나만 쓰도록 문서 안 버튼을 숨긴다.
function buildOrderSheetsHtml(orders: Order[], opts?: { autoPrint?: boolean; rangeLabel?: string; hideToolbar?: boolean }): string {
  const rows = orders.map((o, idx) => {
    const itemsRows = o.items.map((it) => `
      <tr>
        <td>${escapeHtml(it.productName)}</td>
        <td style="text-align:center">${escapeHtml(it.variantName) || "-"}</td>
        <td style="text-align:center">${it.quantity}</td>
        <td style="text-align:right">${formatPrice(it.price)}</td>
        <td style="text-align:right">${formatPrice(it.totalPrice)}</td>
      </tr>`).join("");

    return `
    <section class="sheet${idx < orders.length - 1 ? " page-break" : ""}">
      <div class="sheet-head">
        <h1>주문서</h1>
        <div class="ono">${escapeHtml(o.orderNumber)}</div>
      </div>
      <table class="meta">
        <tr><th>주문일시</th><td>${fmtDateTime(o.createdAt)}</td><th>결제일시</th><td>${fmtDateTime(o.paidAt || null)}</td></tr>
        <tr><th>주문상태</th><td>${escapeHtml(getOrderStatus(o.status).label)}</td><th>결제수단</th><td>${escapeHtml(paymentMethodLabel(o.paymentMethod))}</td></tr>
        <tr><th>구매자</th><td>${escapeHtml(o.userName)}</td><th>라이브 셀러</th><td>${escapeHtml(o.sellerName)}</td></tr>
      </table>

      <h2>배송 정보</h2>
      <table class="meta">
        <tr><th>수령인</th><td>${escapeHtml(o.shippingName) || "-"}</td><th>연락처</th><td>${o.shippingPhone ? escapeHtml(fmtPhone(o.shippingPhone)) : "-"}</td></tr>
        <tr><th>주소</th><td colspan="3">${escapeHtml(o.shippingAddress) || "-"}</td></tr>
        ${o.shippingMemo ? `<tr><th>배송메모</th><td colspan="3">${escapeHtml(o.shippingMemo)}</td></tr>` : ""}
        ${o.deliveryTracking ? `<tr><th>택배 송장</th><td colspan="3">${escapeHtml(courierLabel(o.deliveryCourier) || "택배사 미지정")} · ${escapeHtml(o.deliveryTracking)}</td></tr>` : ""}
      </table>

      <h2>주문 상품</h2>
      <table class="items">
        <thead><tr><th>상품명</th><th style="width:120px">옵션</th><th style="width:50px">수량</th><th style="width:90px">단가</th><th style="width:100px">금액</th></tr></thead>
        <tbody>${itemsRows}</tbody>
      </table>

      <table class="totals">
        <tr><th>상품 합계</th><td>${formatPrice(o.totalAmount)}</td></tr>
        <tr><th>배송비</th><td>${orderShippingText(o.shippingFee, "0원")}</td></tr>
        ${o.discountAmount > 0 ? `<tr><th>할인</th><td>-${formatPrice(o.discountAmount)}</td></tr>` : ""}
        <tr class="grand"><th>최종 결제금액</th><td>${formatPrice(o.finalAmount)}</td></tr>
      </table>
    </section>`;
  }).join("");

  return `<!doctype html>
<html lang="ko"><head><meta charset="utf-8"><title>주문서 일괄 출력</title>
<style>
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
  table.totals { width: 280px; margin-left:auto; margin-top:10px; }
  table.totals th { text-align:left; color:#6b7280; font-weight:500; padding:5px 8px; }
  table.totals td { text-align:right; padding:5px 8px; }
  table.totals tr.grand th, table.totals tr.grand td { border-top:1px solid #d1d5db; font-weight:800; font-size:14px; color:#111827; padding-top:8px; }
  @media print {
    body { background:#fff; padding:0; }
    .toolbar { display:none; }
    .sheet { box-shadow:none; border-radius:0; margin:0; max-width:none; padding: 16mm; }
    .page-break { page-break-after: always; }
  }
</style></head>
<body>
  ${opts?.hideToolbar ? "" : `<div class="toolbar">
    <span class="info">${escapeHtml(opts?.rangeLabel || "")} · 총 ${orders.length}건</span>
    <button onclick="window.print()">인쇄 / PDF 저장</button>
  </div>`}
  ${rows || '<div class="sheet"><p style="text-align:center;color:#9ca3af">출력할 주문서가 없습니다.</p></div>'}
  ${opts?.autoPrint ? "<script>window.onload=function(){setTimeout(function(){window.print();},300);};</script>" : ""}
</body></html>`;
}

function getDateRange(period: string): Date {
  const now = new Date();
  switch (period) {
    case "1w": return new Date(now.getTime() - 7 * 24 * 60 * 60 * 1000);
    case "1m": return new Date(now.getTime() - 30 * 24 * 60 * 60 * 1000);
    case "3m": return new Date(now.getTime() - 90 * 24 * 60 * 60 * 1000);
    default: return new Date(0);
  }
}

/** 주문 실결제액 = 결제액 − 부분취소 누적액 (정산·대시보드 총매출과 같은 기준) */
function netAmount(o: { finalAmount: number; partialCancelAmount?: number }): number {
  return Math.max(0, o.finalAmount - (o.partialCancelAmount ?? 0));
}

export default function OrderManagementClient({
  orders: ordersProp, role, sellers = [], brands = [],
  poFilter, middleAdmins = [], currentMiddleId, brandManagerMap = {},
  canManageDelivery = false,
  accountDeposit = null, accountDepositLoading = false,
  socialSales = [],
  embedded = false,
  initialSearch = "",
  shippingAlimtalkEnabled,
  onDeliveryChange,
  listInfo,
  salesSummary = null,
}: Props) {
  const { appAlert, appConfirm, appPrompt } = useAppDialog();
  const toast = useToast();
  const router = useRouter();
  const [listMoving, startListMove] = useTransition();
  const [searchQuery, setSearchQuery] = useState(listInfo?.q || initialSearch);
  const [sellerFilter, setSellerFilter] = useState(listInfo?.seller || "all");
  const [brandFilter, setBrandFilter] = useState("all");
  // ── 발주서 구분 필터 상태 ──
  // 파트너: 전체 / 내가 등록한 상품(mine) / 하위 브랜드별(brand)
  const [poScope, setPoScope] = useState<"all" | "mine" | "brand">("all");
  const [poScopeBrand, setPoScopeBrand] = useState("all");
  // 최고관리자: 전체 / 셀러별 / 파트너별 / 브랜드별 / 패키지상품
  const [poType, setPoType] = useState<"all" | "seller" | "middle" | "brand" | "package">("all");
  const [poSellerSel, setPoSellerSel] = useState("all");
  const [poMiddleSel, setPoMiddleSel] = useState("all");
  const [poMiddleSub, setPoMiddleSub] = useState<"all" | "own" | "subbrand">("all");
  const [poBrandSel, setPoBrandSel] = useState("all");
  const [sort, setSort] = useState<SortKey>("date_desc");
  const [expandedOrder, setExpandedOrder] = useState<string | null>(null);
  const [showDetail, setShowDetail] = useState<string | null>(null);
  const [poOrderId, setPoOrderId] = useState<string | null>(null);
  const [dateFrom, setDateFrom] = useState(listInfo?.from ?? "");
  const [dateTo, setDateTo] = useState(listInfo?.to ?? "");
  const [showBulkSheet, setShowBulkSheet] = useState(false);
  const [exporting, setExporting] = useState(false);
  const [deliveryOrderId, setDeliveryOrderId] = useState<string | null>(null);
  // 배송 처리 저장 결과를 목록에 바로 반영 (새로고침 전까지)
  const [deliveryUpdates, setDeliveryUpdates] = useState<Record<string, DeliveryUpdate>>({});
  // 결제취소 상태
  const [cancelModalOrder, setCancelModalOrder] = useState<Order | null>(null); // 취소 모달에 표시할 주문
  const [cancelModalState, setCancelModalState] = useState<{ cancelType: "SAME_DAY" | "POST_DAY"; cancelStatus: string; cancelAmount: number } | null>(null);
  const [cancelUpdates, setCancelUpdates] = useState<Record<string, { cancelStatus: string; cancelType: string; cancelAmount: number; cancelFromSettlement: boolean }>>({});
  const [cancelRequesting, setCancelRequesting] = useState<string | null>(null); // 요청 중인 orderId
  const [cancelApproving, setCancelApproving] = useState<string | null>(null); // 승인 중인 orderId (관리자)
  const [cancelWithdrawing, setCancelWithdrawing] = useState<string | null>(null); // 철회 처리 중인 orderId
  const [partialCancelOrder, setPartialCancelOrder] = useState<Order | null>(null); // 부분취소 모달용 (관리자)
  const [approved, setApproved] = useState<CancelApprovedInfo | null>(null); // 취소/부분취소 승인 완료 모달 (관리자)
  const [partialCancelReqOrder, setPartialCancelReqOrder] = useState<Order | null>(null); // 부분취소 요청 모달용 (셀러)
  const [partialReqProcessing, setPartialReqProcessing] = useState<string | null>(null); // 철회/반려 처리 중인 orderId
  // ── 날짜 필터 "적용" 전 임시 상태 ──
  const [pendingDateFrom, setPendingDateFrom] = useState(listInfo?.from ?? "");
  const [pendingDateTo, setPendingDateTo] = useState(listInfo?.to ?? "");
  // ── 배송상태 필터 (취소/부분취소 옵션 포함) ──
  const [deliveryStatusFilter, setDeliveryStatusFilter] = useState("all");

  // 배송 처리 저장분을 합친 주문 목록 — 목록·필터·건수·인쇄·엑셀이 모두 같은 값을 본다
  const orders = useMemo(
    () => ordersProp.map(o => (deliveryUpdates[o.id] ? { ...o, ...deliveryUpdates[o.id] } : o)),
    [ordersProp, deliveryUpdates],
  );

  // ── 서버에서 불러온 범위 (listInfo 가 있는 화면만) ──
  const serverFiltered = !!listInfo && !!(listInfo.q || listInfo.from || listInfo.to || listInfo.seller);
  const openList = (cond: Partial<Record<"q" | "from" | "to" | "seller" | "n", string>>) => {
    const params = new URLSearchParams();
    for (const [k, v] of Object.entries(cond)) if (v) params.set(k, v);
    const query = params.toString();
    startListMove(() => router.replace(query ? `?${query}` : window.location.pathname, { scroll: false }));
  };
  const listConditions = () => ({
    q: searchQuery.trim(), from: dateFrom, to: dateTo, seller: sellerFilter === "all" ? "" : sellerFilter,
  });
  /** 화면의 조건이 서버에 걸린 조건과 다른가 — 불러오지 않은 주문이 있으면 전체에서 다시 찾아야 한다 */
  const conditionChanged = !!listInfo && (() => {
    const c = listConditions();
    return c.q !== listInfo.q || c.from !== listInfo.from || c.to !== listInfo.to || c.seller !== listInfo.seller;
  })();
  const conditionOn = Object.values(listConditions()).some(Boolean);

  // 서버 데이터가 바뀌는 처리(부분취소·승인·반려 등) 뒤 — 페이지 전체를 새로 고치지 않고 목록만 다시 불러온다
  const refreshAfter = (message: string) => {
    toast.success(message);
    router.refresh();
  };

  const classifyOrder = (order: Order): OrderType => {
    if (order.discountType === "live") return "live";
    return "normal";
  };

  // 배송상태 필터를 제외한 모든 필터를 적용한 결과.
  // 배송상태별 건수(deliveryCounts)는 이 집합에서 계산해야 초기 로드 시부터
  // 각 상태의 실제 건수가 표시되고, 한 버튼을 눌러도 다른 버튼 숫자가 0으로 사라지지 않는다.
  const preDeliveryFiltered = useMemo(() => {
    let result = orders;

    // Seller filter
    if (sellerFilter !== "all") {
      result = result.filter(o => o.sellerId === sellerFilter);
    }

    // Brand filter
    if (brandFilter !== "all") {
      result = result.filter(o => o.brandId === brandFilter);
    }

    // ── 발주서 구분 필터 (파트너) ──
    if (poFilter === "middle") {
      if (poScope === "mine") {
        result = result.filter(o => o.items.some(i => i.productMiddleAdminId === currentMiddleId));
      } else if (poScope === "brand") {
        result = poScopeBrand === "all"
          ? result.filter(o => o.items.some(i => i.brandMiddleAdminId === currentMiddleId))
          : result.filter(o => o.items.some(i => i.brandId === poScopeBrand));
      }
    }

    // ── 발주서 구분 필터 (최고관리자) ──
    if (poFilter === "admin") {
      if (poType === "seller" && poSellerSel !== "all") {
        result = result.filter(o => o.sellerId === poSellerSel);
      } else if (poType === "middle" && poMiddleSel !== "all") {
        result = result.filter(o => o.items.some(i => {
          const own = i.productMiddleAdminId === poMiddleSel;
          const sub = i.brandMiddleAdminId === poMiddleSel;
          if (poMiddleSub === "own") return own;
          if (poMiddleSub === "subbrand") return sub;
          return own || sub;
        }));
      } else if (poType === "brand" && poBrandSel !== "all") {
        result = result.filter(o => o.items.some(i => i.brandId === poBrandSel));
      } else if (poType === "package") {
        result = result.filter(o => o.isPackageOrder === true);
      }
    }

    // Date range filter
    // 버그 수정: new Date("YYYY-MM-DD") 는 UTC 자정으로 파싱되어 KST 오전 주문(=전날 UTC)이
    //   당일 필터에서 누락됨. 로컬 시간대의 하루(00:00:00 ~ 23:59:59.999)로 해석하도록 수정.
    if (dateFrom) {
      const from = new Date(`${dateFrom}T00:00:00`);
      result = result.filter(o => new Date(o.createdAt) >= from);
    }
    if (dateTo) {
      const to = new Date(`${dateTo}T23:59:59.999`);
      result = result.filter(o => new Date(o.createdAt) <= to);
    }

    // Search — 주문번호·구매자·수령인·연락처(하이픈 무시)·주소·상품명 (관리자 화면은 셀러·브랜드명도)
    if (searchQuery.trim()) {
      const q = searchQuery.trim().toLowerCase();
      const qDigits = q.replace(/\D/g, "");
      result = result.filter(
        o =>
          o.orderNumber.toLowerCase().includes(q) ||
          o.userName.toLowerCase().includes(q) ||
          (o.shippingName || "").toLowerCase().includes(q) ||
          (o.shippingAddress || "").toLowerCase().includes(q) ||
          (qDigits.length >= 3 && qDigits === q.replace(/[\s-]/g, "") && (o.shippingPhone || "").replace(/\D/g, "").includes(qDigits)) ||
          o.sellerName.toLowerCase().includes(q) ||
          (o.brandName && o.brandName.toLowerCase().includes(q)) ||
          o.items.some(it => it.productName.toLowerCase().includes(q))
      );
    }

    return result;
  }, [
    orders, sellerFilter, brandFilter, searchQuery, dateFrom, dateTo,
    poFilter, currentMiddleId, poScope, poScopeBrand,
    poType, poSellerSel, poMiddleSel, poMiddleSub, poBrandSel,
  ]);

  /** 배송상태 한 건이 필터 값에 해당하는지 — 버튼·카드 건수와 목록 필터가 어긋나지 않게 한 곳에서 판정한다 */
  const matchesDeliveryFilter = (o: Order, value: string) => {
    const ds = orderDeliveryStage(o);
    if (value === "CANCEL_REQUESTED") return ds === "CANCEL_REQUESTED" || o.cancelStatus === "REQUESTED";
    if (value === "CANCEL_COMPLETED") return ds === "CANCEL_COMPLETED" || o.cancelStatus === "COMPLETED";
    if (value === "PARTIAL_CANCEL_REQUESTED") return o.partialCancelRequest?.status === "REQUESTED";
    if (value === "PARTIAL_CANCEL_COMPLETED") return (o.partialCancelAmount ?? 0) > 0;
    return ds === value;
  };

  // 배송상태별 건수 — 배송상태를 적용하기 전 집합에서 세야 버튼을 눌러도 다른 버튼 숫자가 유지된다
  const deliveryCounts = useMemo(() => {
    const m: Record<string, number> = {};
    DELIVERY_STATUS_FILTERS.forEach(f => {
      if (f.value === "all") return;
      m[f.value] = preDeliveryFiltered.filter(o => matchesDeliveryFilter(o, f.value)).length;
    });
    return m;
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [preDeliveryFiltered]);

  const baseFiltered = useMemo(() => {
    if (deliveryStatusFilter === "all") return preDeliveryFiltered;
    return preDeliveryFiltered.filter(o => matchesDeliveryFilter(o, deliveryStatusFilter));
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [preDeliveryFiltered, deliveryStatusFilter]);

  // 날짜를 고르고 [적용]을 아직 안 눌렀는가 — 주문서 탭과 같은 '적용' 표시
  const dateDirty = pendingDateFrom !== dateFrom || pendingDateTo !== dateTo;
  const dateApplied = !dateDirty && (dateFrom !== "" || dateTo !== "");

  // 필터가 하나라도 켜져 있으면 초기화 버튼을 보여준다 (정렬도 초기화 대상 — 주문서 탭과 같음)
  const filterOn =
    searchQuery.trim() !== "" ||
    deliveryStatusFilter !== "all" ||
    dateFrom !== "" ||
    dateTo !== "" ||
    pendingDateFrom !== "" ||
    pendingDateTo !== "" ||
    sellerFilter !== "all" ||
    brandFilter !== "all";
  // 목록이 비었을 때 '검색 결과 없음'(초기화 버튼) 으로 볼지 — 정렬만 바꾼 건 결과에 영향이 없다
  const resultFiltered =
    searchQuery.trim() !== "" ||
    deliveryStatusFilter !== "all" ||
    dateFrom !== "" ||
    dateTo !== "" ||
    sellerFilter !== "all" ||
    brandFilter !== "all" ||
    (poFilter === "middle" && poScope !== "all") ||
    (poFilter === "admin" && poType !== "all");

  const resetFilters = () => {
    setSearchQuery("");
    setDeliveryStatusFilter("all");
    setDateFrom(""); setDateTo("");
    setPendingDateFrom(""); setPendingDateTo("");
    setSellerFilter("all");
    setBrandFilter("all");
    setSort("date_desc");
    if (serverFiltered) openList({});
  };

  const filtered = useMemo(() => {
    const [sortBy, sortDir] = sort.split("_") as ["date" | "amount", "asc" | "desc"];
    const m = sortDir === "desc" ? -1 : 1;
    return [...baseFiltered].sort((a, b) => {
      if (sortBy === "date") return m * (new Date(a.createdAt).getTime() - new Date(b.createdAt).getTime());
      return m * (a.finalAmount - b.finalAmount);
    });
  }, [baseFiltered, sort]);

  // 메인 주문 목록 페이지네이션 (페이지당 20건)
  const { pageItems, page, setPage, totalPages } = usePagination(filtered, 20);

  const totalAmount = filtered.reduce((s, o) => s + netAmount(o), 0);

  // 카드결제 주문서(SocialOrder PAID) 합산분 — 필터와 무관한 전체 집계에만 더한다
  const socialTotalAmount = useMemo(
    () => socialSales.reduce((s, o) => s + o.amount, 0),
    [socialSales]
  );
  // 상단 "총 N건 · 금액"은 필터 적용 결과라, 필터가 걸리지 않은 전체 보기일 때만 합산
  const wholeView = filtered.length === orders.length && !serverFiltered;
  const includeSocialInHeader = socialSales.length > 0 && wholeView;
  // 일부만 불러왔어도 전체 보기에서는 전체 주문 수·금액을 보여 준다
  const baseCount = wholeView && salesSummary ? salesSummary.count : filtered.length;
  const baseAmount = wholeView && salesSummary ? salesSummary.totalAll : totalAmount;
  const headerCount = baseCount + (includeSocialInHeader ? socialSales.length : 0);
  const headerAmount = baseAmount + (includeSocialInHeader ? socialTotalAmount : 0);

  // Period sales summary
  const periodSales = useMemo(() => {
    const paidStatuses = ["PAID", "CONFIRMED", "SHIPPING", "DELIVERED"];
    const paidOrders = orders.filter(o => paidStatuses.includes(o.status));
    const now = new Date();

    const calcTotal = (startDate: Date) =>
      paidOrders
        .filter(o => new Date(o.createdAt) >= startDate)
        .reduce((s, o) => s + netAmount(o), 0);
    // 카드결제 주문서(SocialOrder PAID)는 paidAt 기준으로 기간 매출에 합산
    const calcSocial = (startDate: Date) =>
      socialSales
        .filter(o => new Date(o.paidAt) >= startDate)
        .reduce((s, o) => s + o.amount, 0);

    const totalAll = paidOrders.reduce((s, o) => s + netAmount(o), 0)
      + socialSales.reduce((s, o) => s + o.amount, 0);
    // 오늘 = 한국시간 0시부터. 표준시가 어긋나도 어제 것으로 보이지 않게 서울 기준으로 자른다.
    const todayStart = startOfTodaySeoul(now);
    const weekStart = new Date(now.getTime() - 7 * 24 * 60 * 60 * 1000);
    const month1Start = new Date(now.getTime() - 30 * 24 * 60 * 60 * 1000);
    const month3Start = new Date(now.getTime() - 90 * 24 * 60 * 60 * 1000);
    const today = calcTotal(todayStart) + calcSocial(todayStart);
    const week1 = calcTotal(weekStart) + calcSocial(weekStart);
    const month1 = calcTotal(month1Start) + calcSocial(month1Start);
    const month3 = calcTotal(month3Start) + calcSocial(month3Start);

    if (salesSummary) {
      return {
        totalAll: salesSummary.totalAll + calcSocial(new Date(0)),
        today: salesSummary.today + calcSocial(todayStart),
        week1: salesSummary.week1 + calcSocial(weekStart),
        month1: salesSummary.month1 + calcSocial(month1Start),
        month3: salesSummary.month3 + calcSocial(month3Start),
      };
    }
    return { totalAll, today, week1, month1, month3 };
  }, [orders, socialSales, salesSummary]);

  const getTypeBadge = (order: Order) => {
    const t = classifyOrder(order);
    if (t === "live") return <StatusBadge tone="neutral" className="bg-pink-50 text-pink-600">라이브</StatusBadge>;
    return <StatusBadge tone="neutral">일반</StatusBadge>;
  };

  const isCartType = (order: Order) => {
    return classifyOrder(order) === "live";
  };

  /**
   * 목록 상태 배지 — 한 주문에 '결제 완료' 가 두 번 보이지 않게 하나만 고른다.
   * 결제 대기·취소·환불처럼 결제 자체의 결과는 주문 상태를, 그 밖에는 배송 단계를 보여 준다.
   */
  const primaryStatus = (order: Order) => {
    const stage = orderDeliveryStage(order);
    if (["PENDING", "CANCELLED", "REFUND_REQUESTED", "REFUNDED"].includes(order.status) || !stage) {
      return getOrderStatus(order.status);
    }
    return getDeliveryStatus(stage);
  };

  const detailOrder = showDetail ? orders.find(o => o.id === showDetail) : null;

  // 날짜별 주문서 일괄 출력 대상: 현재 필터(날짜·검색·셀러 등)가 적용된 목록 중 열람 권한이 있는 주문
  const sheetOrders = useMemo(() => filtered.filter(o => o.canViewDetail !== false), [filtered]);

  const rangeLabel = useMemo(() => {
    if (dateFrom && dateTo) return `${dateFrom} ~ ${dateTo}`;
    if (dateFrom) return `${dateFrom} ~`;
    if (dateTo) return `~ ${dateTo}`;
    return "전체 기간";
  }, [dateFrom, dateTo]);

  const sheetHtml = useMemo(
    () => buildOrderSheetsHtml(sheetOrders, { rangeLabel, hideToolbar: true }),
    [sheetOrders, rangeLabel]
  );

  /* ── 결제취소 요청 (셀러) — 확인창을 거친 뒤 API 호출 ── */
  const handleCancelRequest = async (order: Order) => {
    // 출금 가능 금액이 모자라지는 경우 안내만 덧붙인다(취소는 막지 않음)
    const impactNote = await fetchCancelImpactMessage("ORDER", order.id);
    const ok = await appConfirm({
      title: "결제 취소를 요청할까요?",
      message: withImpactNote(
        `주문번호: ${order.orderNumber}\n취소 요청 금액: ${formatPrice(order.finalAmount)}\n\n취소 요청 후 관리자 승인이 필요합니다.\n승인 전까지는 요청을 철회할 수 있습니다.\n요청 즉시 이 금액은 출금 가능 금액에서 제외되며(취소 진행중), 승인 후에도 출금 가능 금액은 더 바뀌지 않습니다.`,
        impactNote,
      ),
      type: "warning",
      confirmText: "취소 요청",
      cancelText: "닫기",
    });
    if (!ok) return;
    setCancelRequesting(order.id);
    try {
      const res = await roomFetch(`/api/orders/${encodeURIComponent(order.id)}/cancel-request`, { method: "POST" });
      const data = await res.json().catch(() => ({}));
      if (!res.ok) { appAlert({ type: "warning", title: "결제취소 요청 실패", message: data.error || "결제취소 요청에 실패했습니다." }); return; }
      const { cancelType, cancelStatus, cancelAmount, cancelFromSettlement } = data;
      setCancelUpdates(prev => ({
        ...prev,
        [order.id]: { cancelType, cancelStatus, cancelAmount: Number(cancelAmount), cancelFromSettlement: !!cancelFromSettlement },
      }));
      setCancelModalOrder(order);
      setCancelModalState({ cancelType, cancelStatus, cancelAmount: Number(cancelAmount) });
    } catch {
      appAlert({ type: "warning", message: "결제취소 요청 처리 중 오류가 발생했습니다." });
    } finally {
      setCancelRequesting(null);
    }
  };

  /* ── 결제취소 요청 철회 핸들러 (셀러) ── */
  const handleCancelWithdraw = async (order: Order) => {
    if (!await appConfirm({
      message: `결제취소 요청을 철회하시겠습니까?\n\n주문번호: ${order.orderNumber}`,
      type: "warning",
      confirmText: "철회",
      cancelText: "닫기",
    })) return;
    setCancelWithdrawing(order.id);
    try {
      const res = await roomFetch(`/api/orders/${encodeURIComponent(order.id)}/cancel-withdraw`, { method: "POST" });
      const data = await res.json().catch(() => ({}));
      if (!res.ok) { appAlert({ type: "warning", message: data.error || "취소 요청 철회에 실패했습니다." }); return; }
      setCancelUpdates(prev => {
        const next = { ...prev };
        delete next[order.id];
        return next;
      });
      refreshAfter("취소 요청이 철회되었습니다.");
    } catch {
      appAlert({ type: "warning", message: "취소 요청 철회 처리 중 오류가 발생했습니다." });
    } finally {
      setCancelWithdrawing(null);
    }
  };

  /* ── 부분취소 요청 철회 핸들러 (셀러) ── */
  const handlePartialReqWithdraw = async (order: Order) => {
    const req = order.partialCancelRequest;
    if (!req) return;
    if (!await appConfirm({
      message: `부분취소 요청(${formatPrice(req.amount)})을 철회하시겠습니까?`,
      type: "warning",
      confirmText: "철회",
      cancelText: "닫기",
    })) return;
    setPartialReqProcessing(order.id);
    try {
      const res = await roomFetch(`/api/orders/${encodeURIComponent(order.id)}/partial-cancel-request`, { method: "DELETE" });
      const data = await res.json().catch(() => ({}));
      if (!res.ok) { appAlert({ type: "warning", message: data.error || "부분취소 요청 철회에 실패했습니다." }); return; }
      refreshAfter("부분취소 요청이 철회되었습니다.");
    } catch {
      appAlert({ type: "warning", message: "부분취소 요청 철회 처리 중 오류가 발생했습니다." });
    } finally {
      setPartialReqProcessing(null);
    }
  };

  /* ── 부분취소 요청 반려 핸들러 (관리자) ── */
  const handlePartialReqReject = async (order: Order) => {
    const req = order.partialCancelRequest;
    if (!req) return;
    const rejectReason = await appPrompt({
      message: `부분취소 요청을 반려하시겠습니까?\n\n주문번호: ${order.orderNumber}\n요청 금액: ${formatPrice(req.amount)}\n요청 사유: ${req.reason}`,
      placeholder: "반려 사유를 입력해주세요",
      required: true,
      confirmText: "반려",
      type: "warning",
    });
    if (rejectReason === null) return;
    setPartialReqProcessing(order.id);
    try {
      const res = await roomFetch(`/api/orders/${encodeURIComponent(order.id)}/partial-cancel-request`, {
        method: "PATCH",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ rejectReason }),
      });
      const data = await res.json().catch(() => ({}));
      if (!res.ok) { appAlert({ type: "warning", message: data.error || "부분취소 요청 반려에 실패했습니다." }); return; }
      refreshAfter("부분취소 요청을 반려했습니다.");
    } catch {
      appAlert({ type: "warning", message: "부분취소 요청 반려 처리 중 오류가 발생했습니다." });
    } finally {
      setPartialReqProcessing(null);
    }
  };

  const handleCancelReject = async (order: Order) => {
    const rejectReason = await appPrompt({
      title: "결제취소 요청 반려",
      message: `주문 ${order.orderNumber}의 반려 사유를 입력해 주세요.`,
      required: true, confirmText: "반려", type: "warning",
    });
    if (!rejectReason?.trim()) return;
    setCancelApproving(order.id);
    try {
      const res = await roomFetch(`/api/orders/${encodeURIComponent(order.id)}/cancel-approve`, {
        method: "PATCH", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ rejectReason }),
      });
      const data = await res.json().catch(() => ({}));
      if (!res.ok) { appAlert({ type: "warning", message: data.error || "결제취소 반려에 실패했습니다." }); return; }
      refreshAfter("결제취소 요청을 반려했습니다.");
    } catch {
      appAlert({ type: "warning", message: "결제취소 반려 중 오류가 발생했습니다." });
    } finally {
      setCancelApproving(null);
    }
  };

  /* ── 결제취소 승인 핸들러 (관리자) ── */
  const handleCancelApprove = async (order: Order) => {
    // 셀러 출금 가능 금액이 모자라지면(이미 출금 신청한 경우 등) 부족분 안내만 덧붙인다
    const impactNote = await fetchCancelImpactMessage("ORDER", order.id);
    const confirmed = await appConfirm({
      title: "결제취소를 승인할까요?",
      message: withImpactNote(
        `주문번호: ${order.orderNumber}\n금액: ${formatPrice(order.finalAmount)}\n\n${
          order.canPgCancel
            ? "결제사 환불 완료가 확인되면 주문 취소가 확정됩니다."
            : "승인 시 즉시 취소 처리됩니다."
        }`,
        impactNote,
      ),
      type: "warning",
      confirmText: "승인",
      cancelText: "닫기",
    });
    if (!confirmed) return;
    setCancelApproving(order.id);
    try {
      let res = await roomFetch(`/api/orders/${encodeURIComponent(order.id)}/cancel-approve`, { method: "POST" });
      let data = await res.json().catch(() => ({}));
      let skippedPg = false;
      // PG 환불 실패 시: 이미 시드페이에서 직접 환불된 건이면 환불 없이 승인만 재시도
      if (!res.ok && data?.pgCancelFailed) {
        const skipOk = await appConfirm({
          title: "자동 환불에 실패했습니다",
          message: `사유: ${data.error}\n\n이미 결제사 관리자 화면에서 직접 환불을 완료한 주문이라면 [환불 없이 승인]을 눌러 승인만 처리하세요.\n환불된 적이 없는 주문이라면 [닫기]를 누르고 원인을 확인해주세요.`,
          type: "warning",
          confirmText: "환불 없이 승인",
          cancelText: "닫기",
        });
        if (!skipOk) return;
        res = await roomFetch(`/api/orders/${encodeURIComponent(order.id)}/cancel-approve`, {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({ skipPgCancel: true }),
        });
        data = await res.json().catch(() => ({}));
        skippedPg = true;
      }
      if (!res.ok) { appAlert({ type: "warning", message: data.error || "결제취소 승인에 실패했습니다." }); return; }
      if (data.pending) {
        setCancelUpdates(prev => ({
          ...prev,
          [order.id]: { ...(prev[order.id] || { cancelType: "", cancelAmount: 0, cancelFromSettlement: false }), cancelStatus: "APPROVED" },
        }));
        refreshAfter(data.message || "해외결제사가 환불을 처리 중입니다.");
        return;
      }
      setCancelUpdates(prev => ({
        ...prev,
        [order.id]: { ...(prev[order.id] || { cancelType: "", cancelAmount: 0, cancelFromSettlement: false }), cancelStatus: "COMPLETED" },
      }));
      router.refresh();
      setApproved({
        kind: "full",
        subject: `주문번호 ${order.orderNumber}`,
        subjectSub: [order.sellerName, order.userName && `구매자 ${order.userName}`].filter(Boolean).join(" · "),
        lines: [{ label: "취소 금액", value: `−${formatPrice(order.finalAmount - (order.partialCancelAmount ?? 0))}`, tone: "minus" }],
        refund: !order.canPgCancel ? "none" : skippedPg ? "manual" : "auto",
        note: SETTLEMENT_NOTE_FULL,
      });
    } catch {
      appAlert({ type: "warning", message: "결제취소 승인 처리 중 오류가 발생했습니다." });
    } finally {
      setCancelApproving(null);
    }
  };

  const handlePrintSheets = () => {
    if (sheetOrders.length === 0) {
      appAlert("선택한 기간에 출력할 주문서가 없습니다.");
      return;
    }
    const w = window.open("", "_blank");
    if (!w) {
      appAlert("팝업이 차단되었습니다. 팝업 허용 후 다시 시도해주세요.");
      return;
    }
    w.document.write(buildOrderSheetsHtml(sheetOrders, { rangeLabel, autoPrint: true }));
    w.document.close();
  };

  const handleOpenBulkSheet = () => {
    if (sheetOrders.length === 0) {
      appAlert("선택한 기간에 출력할 주문서가 없습니다.");
      return;
    }
    setShowBulkSheet(true);
  };

  // 주문서 엑셀(xlsx) 다운로드 — 현재 기간·필터의 주문을 상품 단위 행으로 내보낸다.
  const handleExportExcel = async () => {
    if (sheetOrders.length === 0) {
      appAlert("내보낼 주문이 없습니다.");
      return;
    }
    if (exporting) return;
    setExporting(true);
    try {
      const XLSX = await import("xlsx");
      const rows: Record<string, any>[] = [];
      for (const o of sheetOrders) {
        const items = o.items.length > 0 ? o.items : [{ productName: "", variantName: "", quantity: 0, totalPrice: 0 } as any];
        for (const it of items) {
          rows.push({
            "주문번호": o.orderNumber,
            "주문일시": fmtDateTime(o.paidAt || o.createdAt, ""),
            "상품명": it.productName,
            "옵션": it.variantName || "",
            "수량": it.quantity,
            "상품금액": it.totalPrice,
            "주문금액(합계)": o.finalAmount,
            "구매자": o.userName,
            "수령인": o.shippingName || "",
            "연락처": o.shippingPhone ? fmtPhone(o.shippingPhone) : "",
            "주소": o.shippingAddress || "",
            "배송메모": o.shippingMemo || "",
            "라이브 셀러": o.sellerName,
            "브랜드": o.brandName || "",
            "상태": primaryStatus(o).label,
            "결제수단": paymentMethodLabel(o.paymentMethod),
            "택배사": courierLabel(o.deliveryCourier),
            "송장번호": o.deliveryTracking || "",
          });
        }
      }
      const ws = XLSX.utils.json_to_sheet(rows);
      ws["!cols"] = [
        { wch: 18 }, { wch: 17 }, { wch: 28 }, { wch: 12 }, { wch: 6 }, { wch: 12 },
        { wch: 14 }, { wch: 10 }, { wch: 10 }, { wch: 14 }, { wch: 30 }, { wch: 16 },
        { wch: 14 }, { wch: 14 }, { wch: 10 }, { wch: 10 }, { wch: 12 }, { wch: 18 },
      ];
      const wb = XLSX.utils.book_new();
      XLSX.utils.book_append_sheet(wb, ws, "주문서");
      const stamp = kstYmd();
      XLSX.writeFile(wb, `주문서_${stamp}.xlsx`);
    } catch {
      appAlert({ type: "warning", message: "엑셀 파일을 만들지 못했습니다. 잠시 후 다시 시도해 주세요." });
    } finally {
      setExporting(false);
    }
  };

  const handleKakaoShare = (order: Order) => {
    const orderUrl = typeof window !== "undefined" ? `${window.location.origin}/my/orders?id=${order.id}` : "";
    const msg = `[주문 안내]\n\n주문번호: ${order.orderNumber}\n상품: ${order.items.map(i => i.productName).join(", ")}\n금액: ${formatPrice(order.finalAmount)}\n\n주문 페이지: ${orderUrl}`;
    if (navigator.share) {
      navigator.share({ title: "주문 안내", text: msg, url: orderUrl }).catch(() => {});
    } else {
      copyText(msg).then((ok) => {
        if (ok) toast.success("주문 정보를 복사했어요. 카카오톡에 붙여넣기 하세요.");
        else appAlert({ type: "warning", message: "복사하지 못했습니다. 다시 시도해 주세요." });
      });
    }
  };

  // 행 안 작은 버튼 공통 모양
  const rowBtn = (variant: "primary" | "secondary" | "danger" | "dark" = "secondary") =>
    buttonClass(variant, "sm", { className: "text-[12px] px-2.5" });

  return (
    <>
      {/* Header — 셀러 주문 관리는 바깥(탭 위)에 PageHeader 가 있어 요약 한 줄만 둔다 */}
      {embedded ? (
        <p className="text-xs sm:text-sm text-gray-500 mb-3">
          총 <b className="text-gray-800">{headerCount}</b>건 · {formatPrice(headerAmount)}
        </p>
      ) : (
        <PageHeader title="주문 관리" description={`총 ${headerCount}건 · ${formatPrice(headerAmount)}`} />
      )}

      {/* ★ Sales Summary Cards — 총 매출 · 오늘 매출을 크게, 기간별은 아래 한 줄로 */}
      <div className="grid grid-cols-2 gap-2 mb-2">
        <div className="bg-brand-600 rounded-xl p-3 text-white">
          <div className="flex items-center gap-1.5 mb-1">
            <Icon name="Chart" size={13} />
            <span className="text-[11px] font-semibold">총 매출</span>
          </div>
          <p className="text-base sm:text-lg font-extrabold tabular-nums">{formatPrice(periodSales.totalAll)}</p>
        </div>
        <div className="rounded-xl p-3 bg-brand-50 border border-brand-200">
          <div className="flex items-center gap-1.5 mb-1">
            <Icon name="Calendar" size={12} />
            <span className="text-[11px] font-bold text-brand-700">오늘 매출</span>
          </div>
          <p className="text-base sm:text-lg font-extrabold text-gray-900 tabular-nums">
            {formatPrice(periodSales.today)}
          </p>
        </div>
      </div>

      <div className="grid grid-cols-3 gap-2 mb-4">
        {([
          ["최근 1주", periodSales.week1],
          ["최근 1개월", periodSales.month1],
          ["최근 3개월", periodSales.month3],
        ] as const).map(([label, value]) => (
          <div key={label} className="bg-white rounded-xl border border-gray-100 p-3">
            <div className="flex items-center gap-1 mb-1">
              <Icon name="Calendar" size={11} />
              <span className="text-[11px] text-gray-400">{label}</span>
            </div>
            <p className="text-[13px] sm:text-base font-bold text-gray-900 tabular-nums">{formatPrice(value)}</p>
          </div>
        ))}
      </div>

      {/* 계좌이체 주문 매출 — 셀러가 직접 받은 돈이라 정산·출금과 무관하다.
          위 매출 카드(브랜드 색)와 확실히 구분되도록 하늘색 계열을 쓴다. */}
      {accountDeposit && (
        <div className="rounded-xl border border-sky-200 bg-sky-50/70 p-3.5 mb-4">
          <div className="flex items-start justify-between gap-3">
            <div className="min-w-0">
              <div className="flex items-center gap-1.5 mb-1 flex-wrap">
                <Building2 size={13} className="text-sky-600 shrink-0" />
                <span className="text-[11px] font-bold text-sky-800">계좌이체 주문 매출</span>
                <span className="px-1.5 py-0.5 rounded-full bg-white border border-sky-200 text-sky-700 text-[11px] font-bold">
                  정산 대상 아님
                </span>
              </div>
              <p className="text-base sm:text-lg font-extrabold text-sky-900 tabular-nums">
                {accountDepositLoading ? "…" : formatPrice(accountDeposit.total)}
              </p>
            </div>
            <div className="text-right shrink-0">
              <p className="text-[11px] text-sky-600/80">오늘</p>
              <p className="text-[13px] font-bold text-sky-800 tabular-nums">
                {accountDepositLoading ? "…" : formatPrice(accountDeposit.today)}
              </p>
              <p className="text-[11px] text-sky-600/80 mt-1">
                {accountDepositLoading ? "…" : `입금 완료 ${accountDeposit.count}건`}
              </p>
            </div>
          </div>
          <div className="mt-3 pt-3 border-t border-sky-200/70 flex items-start gap-1.5">
            <Icon name="Info" size={12} className="mt-0.5 shrink-0" />
            <p className="text-[11px] leading-relaxed text-sky-800/90">
              계좌이체 주문서로 받은 금액은 <b>구매자가 셀러님 계좌로 직접 입금</b>한 돈입니다.
              K LIVE BOX를 거치지 않은 금액이라 <b>위 매출·정산·출금 가능 금액에 포함되지 않고</b>,
              여기에서 얼마가 들어왔는지 확인만 하실 수 있습니다.
            </p>
          </div>
        </div>
      )}

      {/* 배송 단계 카드 — 아래 '배송상태' 필터의 바로가기 (같은 건수 · 같은 필터) */}
      <div className="grid grid-cols-2 sm:grid-cols-4 gap-2 mb-4">
        {DELIVERY_STAGE_CARDS.map(key => (
          <button
            key={key}
            type="button"
            onClick={() => setDeliveryStatusFilter(deliveryStatusFilter === key ? "all" : key)}
            aria-pressed={deliveryStatusFilter === key}
            className={`p-2.5 rounded-xl border text-center transition-all ${
              deliveryStatusFilter === key
                ? "border-brand-300 bg-brand-50 ring-1 ring-brand-200"
                : "border-gray-100 bg-white hover:border-gray-200"
            }`}
          >
            <p className="text-lg font-bold text-gray-900 tabular-nums">{deliveryCounts[key] || 0}</p>
            <p className="text-[11px] text-gray-500">{getDeliveryStatus(key).label}</p>
          </button>
        ))}
      </div>

      {/* 검색 · 필터 — 주문서 탭과 같은 조각(OrderFilterBar) */}
      <FilterPanel>
        <FilterSearchInput
          value={searchQuery}
          onChange={v => {
            setSearchQuery(v);
            if (!v && listInfo?.q) openList({ ...listConditions(), q: "" });
          }}
          placeholder={
            role === "SELLER"
              ? "주문번호 · 구매자 · 연락처 · 주소 · 상품명으로 검색"
              : "주문번호 · 구매자 · 연락처 · 라이브 셀러 · 상품명으로 검색"
          }
        />

        {/* 배송상태 — 셀렉박스 대신 버튼으로 펼쳐 둔다 */}
        <FilterRow label="배송상태">
          <FilterPillGroup
            value={deliveryStatusFilter}
            onChange={setDeliveryStatusFilter}
            options={DELIVERY_STATUS_FILTERS.map(f => ({
              ...f,
              count: f.value === "all" ? undefined : deliveryCounts[f.value] || 0,
            }))}
          />
        </FilterRow>

        {/* 라이브 셀러 · 브랜드 (관리자·브랜드 화면에서만) */}
        {((role === "SUPER_ADMIN" || role === "MIDDLE_ADMIN" || role === "BRAND_ADMIN") && sellers.length > 0) && (
          <FilterRow label="라이브 셀러">
            <select
              value={sellerFilter} onChange={e => setSellerFilter(e.target.value)}
              className="text-[11.5px] border border-gray-200 rounded-full px-3 py-1 bg-white focus:outline-none focus:ring-2 focus:ring-brand-200"
            >
              <option value="all">전체 라이브 셀러</option>
              {sellers.map(s => <option key={s.id} value={s.id}>{s.name}</option>)}
            </select>
            {(role === "SUPER_ADMIN" || role === "MIDDLE_ADMIN") && brands.length > 0 && (
              <select
                value={brandFilter} onChange={e => setBrandFilter(e.target.value)}
                className="text-[11.5px] border border-gray-200 rounded-full px-3 py-1 bg-white focus:outline-none focus:ring-2 focus:ring-brand-200"
              >
                <option value="all">전체 브랜드</option>
                {brands.map(b => <option key={b.id} value={b.id}>{b.name}</option>)}
              </select>
            )}
          </FilterRow>
        )}

        {/* 기간 · 정렬 — 주문서 탭과 같은 '적용' 표시 */}
        <FilterRow label="기간" icon={<Icon name="Calendar" size={11} />}>
          <BrandDateInput value={pendingDateFrom} onChange={setPendingDateFrom} ariaLabel="시작일" />
          <span className="text-[11px] text-gray-300">~</span>
          <BrandDateInput value={pendingDateTo} onChange={setPendingDateTo} ariaLabel="종료일" />
          <FilterPill
            active={dateDirty}
            tone="amber"
            onClick={() => { setDateFrom(pendingDateFrom); setDateTo(pendingDateTo); }}
            title="적용을 눌러야 목록에 반영됩니다"
          >
            {dateApplied ? <span className="inline-flex items-center gap-1"><Icon name="Check" size={12} />적용됨</span> : "적용"}
          </FilterPill>
          <select
            value={sort}
            onChange={e => setSort(e.target.value as SortKey)}
            aria-label="정렬"
            className="text-[11.5px] font-bold text-gray-600 border border-gray-200 rounded-full px-3 py-1 bg-white focus:outline-none focus:ring-2 focus:ring-brand-200"
          >
            {SORT_OPTIONS.map(o => <option key={o.value} value={o.value}>{o.label}</option>)}
          </select>

          {(filterOn || sort !== "date_desc") && <FilterResetButton onClick={resetFilters} />}
        </FilterRow>
        {dateDirty && (
          <p className="mt-1.5 text-[11px] text-brand-700">[적용]을 눌러야 목록에 반영됩니다 · 주문일 기준</p>
        )}

        {/* 일부만 불러온 목록 — 지금 조건으로 전체 주문에서 다시 찾기 */}
        {listInfo && (serverFiltered || listInfo.more) && (
          <div role="status" className="mt-3 flex flex-wrap items-center gap-2 rounded-xl border border-gray-200 bg-gray-50 px-3 py-2 text-[11.5px] text-gray-700">
            <span className="min-w-0 flex-1 basis-52">
              {conditionOn && conditionChanged
                ? "지금 보이는 결과는 불러온 주문 안에서 찾은 거예요. 오래된 주문까지 찾으려면 눌러 주세요."
                : serverFiltered
                  ? `전체 주문에서 찾은 결과예요.${listInfo.more ? ` 최근 ${listInfo.limit.toLocaleString("ko-KR")}건까지 표시 중이에요.` : ""}`
                  : `최근 주문 ${listInfo.limit.toLocaleString("ko-KR")}건과 처리할 주문을 보여 드려요. 매출은 전체 주문 기준이에요.`}
            </span>
            {conditionOn && conditionChanged && (
              <Button size="sm" loading={listMoving} onClick={() => openList(listConditions())}>전체 주문에서 찾기</Button>
            )}
            {serverFiltered && (
              <Button size="sm" variant="secondary" disabled={listMoving} onClick={resetFilters}>최근 주문 목록으로</Button>
            )}
          </div>
        )}

        {/* 내려받기 · 출력 — 4개 탭 공통 모양 */}
        <div className="flex flex-wrap items-center gap-2 mt-3 pt-3 border-t border-gray-100">
          <Button variant="secondary" size="sm" icon={<Eye size={14} />} onClick={handleOpenBulkSheet} title="현재 기간·필터의 주문서를 한 번에 모아 보기">
            주문서 모아보기
          </Button>
          <Button
            variant="secondary"
            size="sm"
            icon={<Download size={14} className="text-emerald-600" />}
            loading={exporting}
            onClick={handleExportExcel}
            title="현재 기간·필터의 주문서를 엑셀(xlsx)로 다운로드"
          >
            엑셀 다운로드
          </Button>
          <Button size="sm" icon={<Printer size={14} />} onClick={handlePrintSheets} title="현재 기간·필터의 주문서를 인쇄하거나 PDF로 저장">
            주문서 출력
          </Button>
          <span className="text-[11px] text-gray-400">현재 목록 {sheetOrders.length}건</span>
        </div>
      </FilterPanel>

      {/* 발주서 구분 필터 (파트너) */}
      {poFilter === "middle" && (
        <div className="flex flex-wrap items-center gap-2 mb-4 p-3 rounded-xl bg-gray-50 border border-gray-100">
          <span className="text-xs font-semibold text-gray-600 flex items-center gap-1">
            <Icon name="FileText" size={12} strokeWidth={1.5} />
            발주서 구분
          </span>
          <select
            value={poScope}
            onChange={e => { setPoScope(e.target.value as any); setPoScopeBrand("all"); }}
            className="text-xs border border-gray-200 rounded-xl px-3 py-2 bg-white focus:outline-none focus:ring-2 focus:ring-brand-200"
          >
            <option value="all">전체</option>
            <option value="mine">내가 등록한 상품</option>
            <option value="brand">하위 브랜드별</option>
          </select>
          {poScope === "brand" && (
            <select
              value={poScopeBrand}
              onChange={e => setPoScopeBrand(e.target.value)}
              className="text-xs border border-gray-200 rounded-xl px-3 py-2 bg-white focus:outline-none focus:ring-2 focus:ring-brand-200"
            >
              <option value="all">전체 하위 브랜드</option>
              {brands.map(b => <option key={b.id} value={b.id}>{b.name}</option>)}
            </select>
          )}
        </div>
      )}

      {/* 발주서 구분 필터 (최고관리자) */}
      {poFilter === "admin" && (
        <div className="flex flex-wrap items-center gap-2 mb-4 p-3 rounded-xl bg-gray-50 border border-gray-100">
          <span className="text-xs font-semibold text-gray-600 flex items-center gap-1">
            <Icon name="FileText" size={12} strokeWidth={1.5} />
            발주서 구분
          </span>
          <select
            value={poType}
            onChange={e => {
              setPoType(e.target.value as any);
              setPoSellerSel("all"); setPoMiddleSel("all"); setPoMiddleSub("all"); setPoBrandSel("all");
            }}
            className="text-xs border border-gray-200 rounded-xl px-3 py-2 bg-white focus:outline-none focus:ring-2 focus:ring-brand-200"
          >
            <option value="all">전체</option>
            <option value="seller">셀러별</option>
            <option value="middle">파트너별</option>
            <option value="brand">브랜드별</option>
            <option value="package">패키지 상품</option>
          </select>

          {poType === "seller" && (
            <select
              value={poSellerSel}
              onChange={e => setPoSellerSel(e.target.value)}
              className="text-xs border border-gray-200 rounded-xl px-3 py-2 bg-white focus:outline-none focus:ring-2 focus:ring-brand-200"
            >
              <option value="all">셀러 선택</option>
              {sellers.map(s => <option key={s.id} value={s.id}>{s.name}</option>)}
            </select>
          )}

          {poType === "middle" && (
            <>
              <select
                value={poMiddleSel}
                onChange={e => { setPoMiddleSel(e.target.value); setPoMiddleSub("all"); }}
                className="text-xs border border-gray-200 rounded-xl px-3 py-2 bg-white focus:outline-none focus:ring-2 focus:ring-brand-200"
              >
                <option value="all">파트너 선택</option>
                {middleAdmins.map(m => <option key={m.id} value={m.id}>{m.name}</option>)}
              </select>
              {poMiddleSel !== "all" && (
                <select
                  value={poMiddleSub}
                  onChange={e => setPoMiddleSub(e.target.value as any)}
                  className="text-xs border border-gray-200 rounded-xl px-3 py-2 bg-white focus:outline-none focus:ring-2 focus:ring-brand-200"
                >
                  <option value="all">전체</option>
                  <option value="own">본인 등록 상품</option>
                  <option value="subbrand">하위 브랜드 상품</option>
                </select>
              )}
            </>
          )}

          {poType === "brand" && (
            <>
              <select
                value={poBrandSel}
                onChange={e => setPoBrandSel(e.target.value)}
                className="text-xs border border-gray-200 rounded-xl px-3 py-2 bg-white focus:outline-none focus:ring-2 focus:ring-brand-200"
              >
                <option value="all">브랜드 선택</option>
                {brands.map(b => <option key={b.id} value={b.id}>{b.name}</option>)}
              </select>
              {poBrandSel !== "all" && brandManagerMap[poBrandSel] && (
                <span className="text-[11px] font-medium text-purple-600 bg-purple-50 border border-purple-100 rounded-lg px-2.5 py-1.5 flex items-center gap-1">
                  <Building2 size={12} /> 관리 파트너: {brandManagerMap[poBrandSel]}
                </span>
              )}
            </>
          )}
        </div>
      )}

      {/* Orders List */}
      {filtered.length === 0 ? (
        resultFiltered ? (
          <NoFilterResult message="조건에 맞는 주문이 없습니다" onReset={resetFilters} />
        ) : (
          <EmptyState
            icon={<Package size={24} />}
            title="아직 주문이 없습니다"
            description="구매자가 결제를 마친 주문이 여기에 표시됩니다."
          />
        )
      ) : (
        <div className="space-y-2.5">
          {pageItems.map(order => {
            const isExpanded = expandedOrder === order.id;
            const cartType = isCartType(order);
            const st = primaryStatus(order);
            const trackUrl = courierTrackUrl(order.deliveryCourier, order.deliveryTracking);

            return (
              <div key={order.id} className="bg-white rounded-xl border border-gray-100 overflow-hidden hover:shadow-sm transition-shadow">
                {/* Order Header */}
                <div
                  className="flex items-center gap-3 px-3 sm:px-4 py-3 cursor-pointer hover:bg-gray-50/50"
                  onClick={() => setExpandedOrder(isExpanded ? null : order.id)}
                  role="button"
                  tabIndex={0}
                  aria-expanded={isExpanded}
                  onKeyDown={e => { if (e.key === "Enter" || e.key === " ") { e.preventDefault(); setExpandedOrder(isExpanded ? null : order.id); } }}
                >
                  {/* 썸네일 */}
                  <div className="w-14 h-14 rounded-lg bg-gray-50 border border-gray-100 overflow-hidden flex-shrink-0 flex items-center justify-center">
                    {order.thumbnail ? (
                      // eslint-disable-next-line @next/next/no-img-element
                      <img src={order.thumbnail} alt="" className="w-full h-full object-cover" />
                    ) : (
                      <NoImagePlaceholder />
                    )}
                  </div>

                  <div className="flex-1 min-w-0">
                    {/* 주문번호(작게) + 배지 */}
                    <div className="flex items-center gap-1.5 flex-wrap">
                      <span className="text-[11px] text-gray-400 font-mono tracking-tight">{order.orderNumber}</span>
                      {getTypeBadge(order)}
                      <StatusBadge tone={st.tone}>{st.label}</StatusBadge>
                      {cartType && order.status === "PENDING" && (
                        <StatusBadge tone="pending" icon={<Icon name="Cart" size={10} />}>장바구니</StatusBadge>
                      )}
                      {(() => {
                        const cs = cancelUpdates[order.id]?.cancelStatus ?? order.cancelStatus;
                        if (!cs) return null;
                        const cf = cancelUpdates[order.id]?.cancelFromSettlement ?? order.cancelFromSettlement;
                        const key = getCancelBadgeKey(cs, cf);
                        if (!key) return null;
                        const badge = CANCEL_STATUS_MAP[key];
                        if (!badge) return null;
                        return (
                          <StatusBadge tone={badge.tone} icon={<Ban size={10} />}>{badge.label}</StatusBadge>
                        );
                      })()}
                      {/* 부분취소 이력 배지 */}
                      {(order.partialCancelAmount ?? 0) > 0 &&
                        !["CANCELLED", "REFUNDED"].includes(order.status) && (
                          <StatusBadge tone="neutral">
                            부분취소 -{formatPrice(order.partialCancelAmount ?? 0)}
                          </StatusBadge>
                        )}
                      {/* 부분취소 요청 상태 배지 (셀러 요청 → 관리자 승인 대기/반려) */}
                      {order.partialCancelRequest?.status === "REQUESTED" && (
                        <StatusBadge tone="pending">
                          부분취소 요청중 {formatPrice(order.partialCancelRequest.amount)}
                        </StatusBadge>
                      )}
                      {role === "SELLER" && order.partialCancelRequest?.status === "REJECTED" && (
                        <StatusBadge tone="danger" title={order.partialCancelRequest.rejectReason || undefined}>
                          부분취소 요청 반려
                        </StatusBadge>
                      )}
                    </div>
                    {/* 상품명(가장 크게 강조) */}
                    <p className="text-sm sm:text-[15px] font-bold text-gray-900 truncate mt-0.5">
                      {order.items[0]?.productName || "주문 상품"}
                      {order.items.length > 1 && <span className="text-xs font-normal text-gray-400"> 외 {order.items.length - 1}건</span>}
                    </p>
                    {/* 구매자 강조 */}
                    <p className="text-[13px] font-semibold text-gray-700 truncate">
                      {order.userName}
                      {(role === "SUPER_ADMIN" || role === "MIDDLE_ADMIN" || role === "BRAND_ADMIN") && (
                        <span className="text-xs font-medium text-brand-700"> → {order.sellerName}</span>
                      )}
                      {order.brandName && (role === "SUPER_ADMIN" || role === "MIDDLE_ADMIN") && (
                        <span className="text-[11px] font-medium text-purple-500"> · {order.brandName}</span>
                      )}
                    </p>
                    {/* 구매자(배송지) 연락처 — 목록에서 바로 확인 */}
                    {order.shippingPhone && (
                      <a
                        href={`tel:${order.shippingPhone}`}
                        onClick={e => e.stopPropagation()}
                        className="inline-flex items-center gap-0.5 text-[11px] font-medium text-gray-500 hover:text-brand-700 mt-0.5 tabular-nums"
                      >
                        <Phone size={10} /> {fmtPhone(order.shippingPhone)}
                      </a>
                    )}
                    {/* 결제일시(부각) + 결제수단 */}
                    <div className="flex items-center gap-2 mt-0.5 text-[11px] text-gray-500 flex-wrap">
                      <span className="inline-flex items-center gap-0.5 font-semibold text-gray-700 tabular-nums">
                        <Icon name="Calendar" size={10} /> {fmtDateTime(order.paidAt || order.createdAt)}
                      </span>
                      <span className="inline-flex items-center gap-0.5">
                        <Icon name="CreditCard" size={10} /> {paymentMethodLabel(order.paymentMethod)}
                      </span>
                    </div>
                    {/* 택배 송장 — 주문서 탭 목록과 같은 '택배사 · 송장' 표시 */}
                    {order.deliveryTracking && (
                      <div className="flex items-center gap-1.5 mt-0.5 text-[11px] text-gray-500 min-w-0">
                        <Truck size={11} className="shrink-0 text-gray-400" />
                        <span className="truncate">
                          {courierLabel(order.deliveryCourier) || "택배사 미지정"} · <span className="tabular-nums">{order.deliveryTracking}</span>
                        </span>
                        {trackUrl && (
                          <a
                            href={trackUrl}
                            target="_blank"
                            rel="noopener noreferrer"
                            onClick={e => e.stopPropagation()}
                            className="shrink-0 inline-flex items-center gap-0.5 font-bold text-brand-700 hover:underline"
                          >
                            <ExternalLink size={10} /> 조회
                          </a>
                        )}
                      </div>
                    )}
                  </div>
                  <div className="text-right flex-shrink-0">
                    <p className="text-base font-extrabold text-gray-900 tabular-nums">{formatPrice(order.finalAmount)}</p>
                    <p className="text-[11px] text-gray-400">{order.items.length}개 상품</p>
                  </div>
                  <ChevronDown size={16} className={`text-gray-300 flex-shrink-0 transition-transform ${isExpanded ? "rotate-180" : ""}`} />
                </div>

                {/* Expanded Content */}
                {isExpanded && (
                  <div className="border-t border-gray-50">
                    {/* Items */}
                    <div className="px-3 sm:px-4 py-3">
                      {order.discountType === "live" && (
                        <p className="text-[11px] text-pink-600 font-bold mb-2 flex items-center gap-1">
                          <Icon name="Live" size={10} /> 라이브 커머스 주문
                        </p>
                      )}
                      <div className="space-y-1.5">
                        {order.items.map(item => (
                          <div key={item.id} className="flex justify-between py-1">
                            <span className="text-xs text-gray-700">
                              {item.productName}
                              {item.isVoiceRegistered && <VoiceTag />}
                              {item.variantName && (
                                <span className="ml-1.5 inline-flex items-center text-[11px] font-medium text-brand-700 bg-brand-50 px-1.5 py-0.5 rounded">
                                  옵션 {item.variantName}
                                </span>
                              )}
                            </span>
                            <span className="text-xs text-gray-600 flex-shrink-0 ml-2">{item.quantity}개 · {formatPrice(item.totalPrice)}</span>
                          </div>
                        ))}
                      </div>
                      <div className="flex justify-between mt-2 pt-2 border-t border-gray-50 text-xs">
                        <span className="text-gray-400">합계</span>
                        <span className="font-bold">{formatPrice(order.finalAmount)}</span>
                      </div>
                      {order.discountAmount > 0 && (
                        <div className="flex justify-between text-xs">
                          <span className="text-gray-400">할인</span>
                          <span className="text-red-500">-{formatPrice(order.discountAmount)}</span>
                        </div>
                      )}
                      {order.feeInfo && (
                        <div className="mt-3">
                          <OrderFeeSection fee={order.feeInfo} />
                        </div>
                      )}
                    </div>

                    {/* Actions */}
                    <div className="px-3 sm:px-4 py-2.5 bg-gray-50/50 border-t border-gray-50 flex items-center gap-2 flex-wrap">
                      {order.canViewDetail && (
                        <button
                          type="button"
                          onClick={e => { e.stopPropagation(); setShowDetail(order.id); }}
                          className={rowBtn("primary")}
                        >
                          <Eye size={13} /> 상세보기
                        </button>
                      )}
                      {canManageDelivery && (
                        <button
                          type="button"
                          onClick={e => { e.stopPropagation(); setDeliveryOrderId(order.id); }}
                          className={rowBtn()}
                        >
                          <Truck size={13} /> 배송 처리
                        </button>
                      )}
                      <button
                        type="button"
                        onClick={e => { e.stopPropagation(); setPoOrderId(order.id); }}
                        className={rowBtn()}
                      >
                        <Icon name="File" size={12} /> 발주서
                      </button>
                      {cartType && (
                        <button
                          type="button"
                          onClick={e => { e.stopPropagation(); handleKakaoShare(order); }}
                          className={buttonClass("secondary", "sm", { className: "text-[12px] px-2.5 bg-[#FEE500] border-[#FEE500] text-gray-900 hover:bg-[#FADA0A]" })}
                        >
                          <Share2 size={12} /> 카카오톡 전달
                        </button>
                      )}
                      {/* ── 셀러: 결제취소 요청 버튼 ── */}
                      {role === "SELLER" && (() => {
                        const cs = cancelUpdates[order.id]?.cancelStatus ?? order.cancelStatus;
                        const payStatus = order.paymentStatus;
                        if (payStatus === "COMPLETED" && !cs) {
                          return (
                            <button
                              type="button"
                              onClick={e => { e.stopPropagation(); handleCancelRequest(order); }}
                              disabled={cancelRequesting === order.id}
                              className={rowBtn("danger")}
                            >
                              {cancelRequesting === order.id ? <Loader2 size={12} className="animate-spin" /> : <Ban size={12} />}
                              결제취소 요청
                            </button>
                          );
                        }
                        // 이미 취소 요청이 있으면 확인 버튼 + REQUESTED 상태면 철회 버튼도 표시
                        if (cs && cs !== "COMPLETED") {
                          return (
                            <>
                              <button
                                type="button"
                                onClick={e => { e.stopPropagation(); setCancelModalOrder(order); setCancelModalState({ cancelType: (cancelUpdates[order.id]?.cancelType ?? order.cancelType ?? "POST_DAY") as "SAME_DAY" | "POST_DAY", cancelStatus: cs, cancelAmount: cancelUpdates[order.id]?.cancelAmount ?? Number(order.cancelAmount ?? 0) }); }}
                                className={rowBtn()}
                              >
                                <Ban size={12} /> 취소 요청 확인
                              </button>
                              {cs === "REQUESTED" && (
                                <button
                                  type="button"
                                  onClick={e => { e.stopPropagation(); handleCancelWithdraw(order); }}
                                  disabled={cancelWithdrawing === order.id}
                                  className={rowBtn()}
                                >
                                  {cancelWithdrawing === order.id ? <Loader2 size={12} className="animate-spin" /> : <RotateCcw size={12} />}
                                  취소 요청 철회
                                </button>
                              )}
                            </>
                          );
                        }
                        return null;
                      })()}
                      {/* ── 셀러: 부분취소 요청 버튼 (관리자 승인 후 PG 환불) ── */}
                      {role === "SELLER" && (() => {
                        const cs = cancelUpdates[order.id]?.cancelStatus ?? order.cancelStatus;
                        const req = order.partialCancelRequest;
                        // 대기 중 요청이 있으면 철회 버튼만 노출 (진행 상태는 배지로 표시)
                        if (req?.status === "REQUESTED") {
                          return (
                            <button
                              type="button"
                              onClick={e => { e.stopPropagation(); handlePartialReqWithdraw(order); }}
                              disabled={partialReqProcessing === order.id}
                              className={rowBtn()}
                            >
                              {partialReqProcessing === order.id ? <Loader2 size={12} className="animate-spin" /> : <RotateCcw size={12} />}
                              부분취소 요청 철회
                            </button>
                          );
                        }
                        const remain = order.finalAmount - (order.partialCancelAmount ?? 0);
                        const requestable =
                          order.canPgCancel &&
                          order.paymentStatus === "COMPLETED" &&
                          !["CANCELLED", "REFUNDED", "REFUND_REQUESTED"].includes(order.status) &&
                          !cs && // 전액취소 워크플로 진행 중이면 충돌 방지 위해 숨김
                          remain > 0;
                        if (!requestable) return null;
                        return (
                          <button
                            type="button"
                            onClick={e => { e.stopPropagation(); setPartialCancelReqOrder(order); }}
                            className={rowBtn("danger")}
                          >
                            <Ban size={12} />
                            부분취소 요청
                          </button>
                        );
                      })()}
                      {/* ── 최고관리자: 결제취소 승인 버튼 ── */}
                      {role === "SUPER_ADMIN" && (() => {
                        const cs = cancelUpdates[order.id]?.cancelStatus ?? order.cancelStatus;
                        if (cs === "REQUESTED" || cs === "DEPOSIT_CONFIRMED") {
                          return (
                            <>
                            <button
                              type="button"
                              onClick={e => { e.stopPropagation(); handleCancelApprove(order); }}
                              disabled={cancelApproving === order.id}
                              className={buttonClass("danger", "sm", { className: "text-[12px] px-2.5 bg-red-600 border-red-600 text-white hover:bg-red-700" })}
                            >
                              {cancelApproving === order.id ? <Loader2 size={12} className="animate-spin" /> : <Ban size={12} />}
                              결제취소 승인
                            </button>
                            <button type="button" onClick={e => { e.stopPropagation(); void handleCancelReject(order); }}
                              disabled={cancelApproving === order.id} className={buttonClass("secondary", "sm")}>
                              결제취소 반려
                            </button>
                            </>
                          );
                        }
                        if (!cs && order.buyerCancelRequested) {
                          return <button type="button" onClick={e => { e.stopPropagation(); void handleCancelReject(order); }}
                            disabled={cancelApproving === order.id} className={buttonClass("secondary", "sm")}>
                            구매자 요청 반려
                          </button>;
                        }
                        return null;
                      })()}
                      {/* ── 최고관리자: 부분취소(PG 환불) 버튼 ── */}
                      {role === "SUPER_ADMIN" && (() => {
                        const cs = cancelUpdates[order.id]?.cancelStatus ?? order.cancelStatus;
                        const cancellable =
                          order.canPgCancel &&
                          order.paymentStatus === "COMPLETED" &&
                          !["CANCELLED", "REFUNDED", "REFUND_REQUESTED"].includes(order.status) &&
                          !cs; // 취소 요청 워크플로 진행 중이면 충돌 방지 위해 숨김
                        if (!cancellable) return null;
                        // 셀러 부분취소 요청이 대기 중이면 승인/반려 버튼으로 전환
                        if (order.partialCancelRequest?.status === "REQUESTED") {
                          return (
                            <>
                              <button
                                type="button"
                                onClick={e => { e.stopPropagation(); setPartialCancelOrder(order); }}
                                className={rowBtn("primary")}
                              >
                                <Ban size={12} />
                                부분취소 승인
                              </button>
                              <button
                                type="button"
                                onClick={e => { e.stopPropagation(); handlePartialReqReject(order); }}
                                disabled={partialReqProcessing === order.id}
                                className={rowBtn()}
                              >
                                {partialReqProcessing === order.id ? <Loader2 size={12} className="animate-spin" /> : <RotateCcw size={12} />}
                                요청 반려
                              </button>
                            </>
                          );
                        }
                        return (
                          <button
                            type="button"
                            onClick={e => { e.stopPropagation(); setPartialCancelOrder(order); }}
                            className={rowBtn("danger")}
                          >
                            <Ban size={12} />
                            부분취소
                          </button>
                        );
                      })()}
                    </div>
                  </div>
                )}
              </div>
            );
          })}
          <Pagination currentPage={page} totalPages={totalPages} onPageChange={setPage} />
        </div>
      )}
      {listInfo?.more && listInfo.limit < listInfo.max && (
        <div className="mt-3 text-center">
          <Button variant="secondary" loading={listMoving} onClick={() => openList({
            q: listInfo.q, from: listInfo.from, to: listInfo.to, seller: listInfo.seller, n: String(listInfo.limit + listInfo.step),
          })}>지난 주문 더 불러오기</Button>
        </div>
      )}

      {/* ★ Order Detail Modal */}
      {detailOrder && detailOrder.canViewDetail && (() => {
        const dTrackUrl = courierTrackUrl(detailOrder.deliveryCourier, detailOrder.deliveryTracking);
        const dStatus = primaryStatus(detailOrder);
        return (
          <Modal
            open
            onClose={() => setShowDetail(null)}
            title="주문 상세"
            description={detailOrder.orderNumber}
            size="lg"
            closeOnBackdrop
            footer={
              <div className="flex gap-2">
                <Button variant="secondary" size="lg" className="flex-1" onClick={() => setShowDetail(null)}>닫기</Button>
                {canManageDelivery && (
                  <Button
                    size="lg"
                    className="flex-1"
                    icon={<Truck size={15} />}
                    onClick={() => { setShowDetail(null); setDeliveryOrderId(detailOrder.id); }}
                  >
                    배송 처리
                  </Button>
                )}
              </div>
            }
          >
            <div className="space-y-4">
              {/* Order Info */}
              <div className="bg-gray-50 rounded-xl p-4 space-y-2">
                <p className="text-xs font-bold text-gray-700 mb-2 flex items-center gap-1"><Icon name="File" size={12} /> 주문 정보</p>
                <div className="flex justify-between text-xs">
                  <span className="text-gray-500">주문번호</span>
                  <span className="font-bold text-gray-900">{detailOrder.orderNumber}</span>
                </div>
                <div className="flex justify-between text-xs">
                  <span className="text-gray-500">주문일시</span>
                  <span className="text-gray-700 tabular-nums">{fmtDateTime(detailOrder.createdAt)}</span>
                </div>
                <div className="flex justify-between text-xs">
                  <span className="text-gray-500">결제수단</span>
                  <span className="text-gray-700">{paymentMethodLabel(detailOrder.paymentMethod)}</span>
                </div>
                <div className="flex justify-between items-center text-xs">
                  <span className="text-gray-500">상태</span>
                  <StatusBadge tone={dStatus.tone}>{dStatus.label}</StatusBadge>
                </div>
                {detailOrder.paidAt && (
                  <div className="flex justify-between text-xs">
                    <span className="text-gray-500">결제일시</span>
                    <span className="text-gray-700 tabular-nums">{fmtDateTime(detailOrder.paidAt)}</span>
                  </div>
                )}
                {detailOrder.shippedAt && (
                  <div className="flex justify-between text-xs">
                    <span className="text-gray-500">배송 시작</span>
                    <span className="text-gray-700 tabular-nums">{fmtDateTime(detailOrder.shippedAt)}</span>
                  </div>
                )}
                {detailOrder.deliveredAt && (
                  <div className="flex justify-between text-xs">
                    <span className="text-gray-500">배송 완료</span>
                    <span className="text-gray-700 tabular-nums">{fmtDateTime(detailOrder.deliveredAt)}</span>
                  </div>
                )}
              </div>

              {/* Buyer Info */}
              <div className="bg-gray-50 rounded-xl p-4 space-y-2">
                <p className="text-xs font-bold text-gray-700 mb-1 flex items-center gap-1"><UserIcon size={12} className="text-gray-400" /> 구매자 정보</p>
                <div className="flex justify-between text-xs">
                  <span className="text-gray-500">이름</span>
                  <span className="text-gray-700">{detailOrder.userName}</span>
                </div>
                {detailOrder.userEmail && (
                  <div className="flex justify-between text-xs">
                    <span className="text-gray-500">이메일</span>
                    <span className="text-gray-700 break-all text-right">{detailOrder.userEmail}</span>
                  </div>
                )}
              </div>

              {/* Shipping Info */}
              {(detailOrder.shippingName || detailOrder.deliveryTracking) && (
                <div className="bg-gray-50 rounded-xl p-4 space-y-2">
                  <p className="text-xs font-bold text-gray-700 mb-1 flex items-center gap-1"><Truck size={12} className="text-gray-400" /> 배송 정보</p>
                  {detailOrder.shippingName && (
                    <>
                      <div className="flex justify-between text-xs">
                        <span className="text-gray-500">수령인</span>
                        <span className="text-gray-700">{detailOrder.shippingName}</span>
                      </div>
                      <div className="flex justify-between text-xs">
                        <span className="text-gray-500">연락처</span>
                        {detailOrder.shippingPhone ? (
                          <a href={`tel:${detailOrder.shippingPhone}`} className="text-gray-700 tabular-nums hover:text-brand-700">
                            {fmtPhone(detailOrder.shippingPhone)}
                          </a>
                        ) : (
                          <span className="text-gray-700">-</span>
                        )}
                      </div>
                      <div className="flex justify-between gap-3 text-xs">
                        <span className="text-gray-500 shrink-0">주소</span>
                        <span className="text-gray-700 text-right break-words">{detailOrder.shippingAddress}</span>
                      </div>
                      {detailOrder.shippingMemo && (
                        <div className="flex justify-between gap-3 text-xs">
                          <span className="text-gray-500 shrink-0">배송메모</span>
                          <span className="text-gray-700 text-right break-words">{detailOrder.shippingMemo}</span>
                        </div>
                      )}
                      {detailOrder.snsAccounts && detailOrder.snsAccounts.length > 0 && (
                        <div className="flex justify-between gap-3 text-xs">
                          <span className="text-gray-500 shrink-0">SNS 계정</span>
                          <span className="text-gray-700 text-right break-words">
                            {detailOrder.snsAccounts.map((s) => `${s.platform}: ${s.handle}`).join(", ")}
                          </span>
                        </div>
                      )}
                    </>
                  )}
                  <div className="flex justify-between items-center gap-3 text-xs">
                    <span className="text-gray-500 shrink-0">택배 송장</span>
                    {detailOrder.deliveryTracking ? (
                      <span className="flex items-center gap-2 min-w-0">
                        <span className="text-gray-700 truncate">
                          {courierLabel(detailOrder.deliveryCourier) || "택배사 미지정"} · <span className="select-all tabular-nums">{detailOrder.deliveryTracking}</span>
                        </span>
                        {dTrackUrl && (
                          <a href={dTrackUrl} target="_blank" rel="noopener noreferrer" className={buttonClass("secondary", "sm", { className: "shrink-0 h-7 px-2 text-[11px]" })}>
                            <ExternalLink size={11} /> 배송조회
                          </a>
                        )}
                      </span>
                    ) : (
                      <span className="text-gray-400">아직 입력하지 않음</span>
                    )}
                  </div>
                </div>
              )}

              {/* Order Items */}
              <div>
                <p className="text-xs font-bold text-gray-700 mb-2 flex items-center gap-1"><Package size={12} className="text-gray-400" /> 주문 상품</p>
                <div className="bg-gray-50 rounded-xl overflow-hidden">
                  {detailOrder.items.map(item => (
                    <div key={item.id} className="flex justify-between p-3 border-b border-gray-100 last:border-0">
                      <div className="flex items-start gap-2.5 flex-1 min-w-0">
                        <div className="w-10 h-10 rounded-md bg-white border border-gray-100 overflow-hidden flex-shrink-0 flex items-center justify-center">
                          {item.thumbnail ? (
                            // eslint-disable-next-line @next/next/no-img-element
                            <img src={item.thumbnail} alt="" className="w-full h-full object-cover" />
                          ) : (
                            <NoImagePlaceholder />
                          )}
                        </div>
                        <div className="min-w-0">
                          <p className="text-xs font-medium text-gray-900">{item.productName}{item.isVoiceRegistered && <VoiceTag />}</p>
                          {item.variantName && (
                            <p className="text-[11px] text-gray-500 mt-0.5">
                              <span className="font-semibold text-brand-700">옵션</span> · {item.variantName}
                            </p>
                          )}
                        </div>
                      </div>
                      <div className="text-right flex-shrink-0 ml-3">
                        <p className="text-xs text-gray-700">{formatPrice(item.price)} x {item.quantity}</p>
                        <p className="text-xs font-bold">{formatPrice(item.totalPrice)}</p>
                      </div>
                    </div>
                  ))}
                </div>
              </div>

              {/* Total */}
              <div className="bg-brand-50 rounded-xl p-4 space-y-1.5">
                <div className="flex justify-between text-xs">
                  <span className="text-gray-600">상품 합계</span>
                  <span>{formatPrice(detailOrder.totalAmount)}</span>
                </div>
                <div className="flex justify-between text-xs">
                  <span className="text-gray-600">배송비</span>
                  <span>{orderShippingText(detailOrder.shippingFee, "0원")}</span>
                </div>
                {detailOrder.discountAmount > 0 && (
                  <div className="flex justify-between text-xs">
                    <span className="text-gray-600">할인</span>
                    <span className="text-red-500">-{formatPrice(detailOrder.discountAmount)}</span>
                  </div>
                )}
                <div className="flex justify-between pt-2 border-t border-brand-100">
                  <span className="text-sm font-bold text-gray-900">최종 결제금액</span>
                  <span className="text-sm font-extrabold text-brand-700">{formatPrice(detailOrder.finalAmount)}</span>
                </div>
              </div>

              {/* 정산 수수료 안내 */}
              {detailOrder.feeInfo && <OrderFeeSection fee={detailOrder.feeInfo} />}
            </div>
          </Modal>
        );
      })()}

      {/* ★ 날짜별 주문서 일괄 미리보기 모달 — 인쇄 버튼은 머리에 하나만 */}
      <Modal
        open={showBulkSheet}
        onClose={() => setShowBulkSheet(false)}
        title="주문서 모아보기"
        description={`${rangeLabel} · 총 ${sheetOrders.length}건`}
        size="2xl"
        closeOnBackdrop
        bodyClassName="p-0 bg-gray-100"
        footer={
          <div className="flex gap-2">
            <Button variant="secondary" size="lg" className="flex-1 sm:flex-none sm:min-w-[96px]" onClick={() => setShowBulkSheet(false)}>닫기</Button>
            <Button size="lg" className="flex-1" icon={<Printer size={15} />} onClick={handlePrintSheets}>인쇄 / PDF 저장</Button>
          </div>
        }
      >
        {showBulkSheet && (
          <iframe title="주문서 모아보기" srcDoc={sheetHtml} className="w-full h-[65dvh] border-0 block" />
        )}
      </Modal>

      {/* ★ 발주서 개별 확인 모달 */}
      {poOrderId && (
        <PurchaseOrderModal orderId={poOrderId} role={role} onClose={() => setPoOrderId(null)} />
      )}

      {/* ★ 배송 처리 모달 */}
      {deliveryOrderId && (() => {
        const o = orders.find(x => x.id === deliveryOrderId);
        if (!o) return null;
        return (
          <DeliveryModal
            orderId={deliveryOrderId}
            orderNumber={o.orderNumber}
            current={{
              // 저장된 값이 있으면 그대로(취소·환불 주문의 값이 몰래 바뀌지 않게), 없으면 보정 단계
              status: o.deliveryStatus || orderDeliveryStage(o) || "PAYMENT_COMPLETED",
              courier: o.deliveryCourier,
              tracking: o.deliveryTracking,
            }}
            alreadyShipped={!!o.shippedAt}
            shippingAlimtalkEnabled={shippingAlimtalkEnabled}
            // 별도 취소 흐름이 있는 셀러·최고관리자(poFilter="admin")만 새 규칙, 그 밖(브랜드·파트너·총판)은 예전처럼 취소 단계 선택 허용
            allowCancelStatus={role !== "SELLER" && poFilter !== "admin"}
            onClose={() => setDeliveryOrderId(null)}
            onSaved={updated => {
              setDeliveryUpdates(prev => ({ ...prev, [deliveryOrderId]: updated }));
              onDeliveryChange?.(deliveryOrderId, updated);
            }}
          />
        );
      })()}

      {/* ★ 결제취소 요청 결과 모달 */}
      {cancelModalOrder && cancelModalState && (
        <CancelRequestModal
          orderId={cancelModalOrder.id}
          cancelAmount={cancelModalState.cancelAmount}
          cancelType={cancelModalState.cancelType}
          cancelStatus={cancelUpdates[cancelModalOrder.id]?.cancelStatus ?? cancelModalState.cancelStatus}
          onClose={() => { setCancelModalOrder(null); setCancelModalState(null); }}
          onDepositConfirmed={() => {
            if (!cancelModalOrder) return;
            setCancelUpdates(prev => ({
              ...prev,
              [cancelModalOrder.id]: { ...prev[cancelModalOrder.id], cancelStatus: "DEPOSIT_CONFIRMED" },
            }));
          }}
        />
      )}

      {/* ★ 부분취소 모달 (관리자) — 셀러 요청 대기 건이면 요청 금액·사유가 미리 채워진다 */}
      {partialCancelOrder && (
        <PartialCancelModal
          order={partialCancelOrder}
          request={
            partialCancelOrder.partialCancelRequest?.status === "REQUESTED"
              ? partialCancelOrder.partialCancelRequest
              : null
          }
          onClose={() => setPartialCancelOrder(null)}
          onDone={(msg, result) => {
            const o = partialCancelOrder;
            const wasRequest = o.partialCancelRequest?.status === "REQUESTED";
            setPartialCancelOrder(null);
            // 관리자가 직접 한 부분취소는 예전처럼 토스트, 셀러 요청 승인은 완료 모달
            if (!wasRequest || !result) { refreshAfter(msg); return; }
            router.refresh();
            const paid = o.finalAmount;
            const prev = o.partialCancelAmount ?? 0;
            const remain = Math.max(0, paid - prev - result.amount);
            setApproved({
              kind: remain === 0 ? "full" : "partial",
              subject: `주문번호 ${o.orderNumber}`,
              subjectSub: [o.sellerName, o.userName && `구매자 ${o.userName}`].filter(Boolean).join(" · "),
              lines: [
                { label: "결제 금액", value: formatPrice(paid) },
                ...(prev > 0 ? [{ label: "이전 부분취소", value: `−${formatPrice(prev)}` }] : []),
                { label: "이번 부분취소", value: `−${formatPrice(result.amount)}`, tone: "minus" as const },
                { label: "남은 결제 금액", value: formatPrice(remain), tone: "strong" as const },
              ],
              refund: result.skipPg ? "manual" : "auto",
            });
          }}
        />
      )}

      <CancelApprovedModal info={approved} onClose={() => setApproved(null)} />

      {/* ★ 부분취소 요청 모달 (셀러) */}
      {partialCancelReqOrder && (
        <PartialCancelRequestModal
          order={partialCancelReqOrder}
          onClose={() => setPartialCancelReqOrder(null)}
          onDone={(msg) => { setPartialCancelReqOrder(null); refreshAfter(msg); }}
        />
      )}
    </>
  );
}
