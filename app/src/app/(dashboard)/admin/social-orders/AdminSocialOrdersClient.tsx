"use client";

import { useCallback, useEffect, useMemo, useState } from "react";
import PartialCancelSummary, { NetAmount } from "@/components/shared/PartialCancelSummary";
import InstallmentNotice from "@/components/shared/InstallmentNotice";
import { isInstallment } from "@/lib/seedpayCancelHint";
import CancelApprovedModal, { SETTLEMENT_NOTE_FULL, type CancelApprovedInfo } from "@/components/shared/CancelApprovedModal";
import AdminSocialOrderDetailModal from "@/components/admin/AdminSocialOrderDetailModal";
import { useRouter } from "next/navigation";
import { Loader2, Search, CreditCard, Landmark, AlertCircle, Info, ChevronDown, SlidersHorizontal, Hourglass, Clock } from "lucide-react";
import { useAppDialog } from "@/components/shared/AppDialog";
import { fetchCancelImpactMessage, withImpactNote } from "@/lib/cancelImpactClient";
import Pagination from "@/components/shared/Pagination";
import { cancelStatusLabel } from "@/lib/socialOrderCancel";
import { shippingStatusLabel } from "@/lib/shopOrderForm";
import { courierLabel } from "@/lib/courier";
import { SHOP_SALES_MODE, SHOP_SALES_MODE_OPTIONS, type ShopSalesMode } from "@/lib/shopSalesMode";
import {
  PRODUCT_INPUT_MODE_OPTIONS,
  productInputModeLabel,
  type ProductInputMode,
} from "@/lib/quickProduct";

type Tab = "CARD" | "ACCOUNT";

/** 계좌이체 주문서로 입금 확인된 금액 — 조회 전용 (K 라이브 박스 매출 아님) */
interface AccountDepositSummary {
  total: number;
  count: number;
  today: number;
  sellers: {
    sellerId: string;
    shopName: string;
    sellerName: string;
    total: number;
    count: number;
    today: number;
  }[];
}

/** 셀러 드롭다운·그룹 머리글용 */
interface SellerOption {
  sellerId: string;
  shopName: string;
  sellerName: string;
  count: number;
}

interface Row {
  id: string;
  sellerId?: string;
  title: string;
  /** 주문 상품 요약 (간편 상품 또는 구매자가 적은 상품명) */
  items?: { name: string; quantity: number | null; option: string | null }[];
  orderType: string;
  sellerName: string;
  shopName: string;
  buyerName: string;
  phone: string;
  address: string;
  amount: number | null;
  paymentStatus: string;
  shippingStatus: string;
  /** 택배사 · 운송장 · 발송일 */
  deliveryCourier?: string | null;
  deliveryTracking?: string | null;
  shippedAt?: string | null;
  pgTid: string | null;
  paidAt: string | null;
  cancelStatus: string | null;
  cancelReason: string | null;
  cancelRejectReason: string | null;
  cancelRequestedAt: string | null;
  cancelledAt: string | null;
  /** 품절주문대기 — 재고 마감 상태로 접수만 된 건 (재고를 잡고 있지 않다) */
  isWaiting?: boolean | null;
  waitingAt?: string | null;
  /** 대기 중인 부분취소 요청 */
  pendingPartialCancel?: { id: string; amount: number; reason: string; status: string } | null;
  /** 이미 승인된 부분취소 누적액 */
  partialCancelledAmount?: number | null;
  /** 할부개월 (일시불 0, 모르면 null) — 할부 건은 카드사가 부분취소를 거절할 수 있다 */
  installmentMonths?: number | null;
  createdAt: string | null;
}

const won = (n: number | null) => (n == null ? "-" : `${n.toLocaleString("ko-KR")}원`);
const fmt = (d: string | null) =>
  d
    ? new Date(d).toLocaleString("ko-KR", {
        year: "2-digit",
        month: "2-digit",
        day: "2-digit",
        hour: "2-digit",
        minute: "2-digit",
      })
    : "-";

export default function AdminSocialOrdersClient({
  initialTab = "CARD",
  initialQ = "",
  initialPgStatus = "",
  initialShippingStatus = "",
  initialSellerId = "",
  initialSort = "",
  initialId = "",
}: {
  initialTab?: "CARD" | "ACCOUNT";
  initialQ?: string;
  initialPgStatus?: string;
  initialShippingStatus?: string;
  initialSellerId?: string;
  initialSort?: string;
  /** 대시보드 '최근 주문'에서 눌러 들어온 주문서 id — 그 1건만 보여준다 */
  initialId?: string;
}) {
  const { appConfirm, appAlert, appPrompt } = useAppDialog();
  const router = useRouter();
  const [tab, setTab] = useState<Tab>(initialTab);
  const [rows, setRows] = useState<Row[]>([]);
  const [pendingCount, setPendingCount] = useState(0);
  const [deposits, setDeposits] = useState<AccountDepositSummary | null>(null);
  const [depositOpen, setDepositOpen] = useState(false);
  const [loading, setLoading] = useState(true);
  const [q, setQ] = useState(initialQ);
  // 대시보드에서 고른 주문서 1건만 보기 (전체 보기를 누르면 해제)
  const [focusId, setFocusId] = useState(initialId);
  const [onlyPending, setOnlyPending] = useState(false);
  // 진행상태 필터 — 결제상태+취소+부분취소를 하나의 드롭박스로 통합 (CARD 탭 전용)
  const [pgStatusFilter, setPgStatusFilter] = useState(initialPgStatus);
  const [shippingStatus, setShippingStatus] = useState(initialShippingStatus);
  // 셀러별 보기 — 특정 셀러만 거르기 + 셀러별로 묶어 정렬
  const [sellerId, setSellerId] = useState(initialSellerId);
  const [sortBySeller, setSortBySeller] = useState(initialSort === "seller");
  const [sellerOptions, setSellerOptions] = useState<SellerOption[]>([]);
  const [sellerGroups, setSellerGroups] = useState<SellerOption[]>([]);
  const [busyId, setBusyId] = useState<string | null>(null);
  const [detailId, setDetailId] = useState<string | null>(null);
  const closeDetail = useCallback(() => setDetailId(null), []);
  const [toast, setToast] = useState<string | null>(null);
  // 취소/부분취소 승인 완료 모달 (성공 시에만)
  const [approved, setApproved] = useState<CancelApprovedInfo | null>(null);
  // 서버 페이지네이션 (예전에는 500건에서 잘려 그 뒤 주문서를 볼 수 없었다)
  const [page, setPage] = useState(1);
  const [totalPages, setTotalPages] = useState(1);
  const [totalCount, setTotalCount] = useState(0);

  // URL 쿼리파라미터 갱신 (새로고침 시에도 필터 유지)
  const goUrl = (overrides: {
    tab?: Tab;
    q?: string;
    pgStatus?: string;
    shippingStatus?: string;
    sellerId?: string;
    sort?: string;
  }) => {
    const sp = new URLSearchParams();
    const t = overrides.tab ?? tab;
    const qv = overrides.q !== undefined ? overrides.q : q;
    const ps = overrides.pgStatus !== undefined ? overrides.pgStatus : pgStatusFilter;
    const ss = overrides.shippingStatus !== undefined ? overrides.shippingStatus : shippingStatus;
    if (t !== "CARD") sp.set("tab", t);
    if (qv) sp.set("q", qv);
    if (ps) sp.set("pgStatus", ps);
    if (ss) sp.set("shippingStatus", ss);
    const sid = overrides.sellerId !== undefined ? overrides.sellerId : sellerId;
    const so = overrides.sort !== undefined ? overrides.sort : sortBySeller ? "seller" : "";
    if (sid) sp.set("seller", sid);
    if (so) sp.set("sort", so);
    const search = sp.toString();
    router.replace(search ? `/admin/social-orders?${search}` : "/admin/social-orders", { scroll: false });
  };

  const flash = (m: string) => {
    setToast(m);
    setTimeout(() => setToast(null), 3000);
  };

  const shopOf = (row: Row) => [row.shopName, row.buyerName && `구매자 ${row.buyerName}`].filter(Boolean).join(" · ");

  /** 전액취소 승인 완료 모달 */
  const showFullApproved = (row: Row, refund: CancelApprovedInfo["refund"]) =>
    setApproved({
      kind: "full",
      subject: row.title,
      subjectSub: shopOf(row),
      lines: [{ label: "취소 금액", value: `−${won(row.amount ?? 0)}`, tone: "minus" }],
      refund,
      note: SETTLEMENT_NOTE_FULL,
    });

  /** 부분취소 승인 완료 모달 — 금액은 승인 전 행 데이터로 계산 */
  const showPartialApproved = (row: Row, refund: CancelApprovedInfo["refund"]) => {
    const paid = row.amount ?? 0;
    const prev = row.partialCancelledAmount ?? 0;
    const now = row.pendingPartialCancel?.amount ?? 0;
    setApproved({
      kind: "partial",
      subject: row.title,
      subjectSub: shopOf(row),
      lines: [
        { label: "결제 금액", value: won(paid) },
        ...(prev > 0 ? [{ label: "이전 부분취소", value: `−${won(prev)}` }] : []),
        { label: "이번 부분취소", value: `−${won(now)}`, tone: "minus" as const },
        { label: "남은 결제 금액", value: won(Math.max(0, paid - prev - now)), tone: "strong" as const },
      ],
      refund,
    });
  };

  const load = useCallback(async () => {
    setLoading(true);
    try {
      const params = new URLSearchParams({ type: tab, page: String(page), limit: "50" });
      if (focusId) params.set("id", focusId);
      if (q) params.set("q", q);
      if (onlyPending && tab === "CARD") params.set("pending", "1");
      if (shippingStatus) params.set("shippingStatus", shippingStatus);
      if (sellerId) params.set("sellerId", sellerId);
      if (sortBySeller) params.set("sort", "seller");
      // pgStatusFilter → 올바른 API 파라미터로 매핑 (CARD 탭 전용)
      if (tab === "CARD" && pgStatusFilter) {
        if (pgStatusFilter === "PENDING") params.set("paymentStatus", "PENDING");
        else if (pgStatusFilter === "PAID") params.set("paymentStatus", "PAID");
        else if (pgStatusFilter === "REFUNDED") params.set("paymentStatus", "REFUNDED");
        else if (pgStatusFilter === "cancel_requesting") params.set("cancelFilter", "requesting");
        else if (pgStatusFilter === "cancel_completed") params.set("cancelFilter", "completed");
        else if (pgStatusFilter === "partial_requesting") params.set("partialCancel", "requesting");
        else if (pgStatusFilter === "partial_completed") params.set("partialCancel", "completed");
      }
      const res = await fetch(`/api/admin/social-orders?${params.toString()}`, { cache: "no-store" });
      const data = await res.json();
      if (!res.ok) throw new Error(data.error || "불러오지 못했습니다.");
      setRows(data.orders || []);
      setPendingCount(data.pendingCount ?? 0);
      setDeposits(data.accountDeposits ?? null);
      setSellerOptions(data.sellerOptions ?? []);
      setSellerGroups(data.sellerGroups ?? []);
      setTotalPages(data.totalPages ?? 1);
      setTotalCount(data.total ?? (data.orders?.length ?? 0));
      // 서버가 마지막 페이지로 보정했으면 화면 상태도 맞춘다
      if (typeof data.page === "number" && data.page !== page) setPage(data.page);
    } catch (e: any) {
      flash(e.message);
    } finally {
      setLoading(false);
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [tab, q, onlyPending, pgStatusFilter, shippingStatus, sellerId, sortBySeller, page, focusId]);

  useEffect(() => {
    load();
  }, [load]);

  // 필터/탭/검색이 바뀌면 1페이지부터 다시 본다
  useEffect(() => {
    setPage(1);
  }, [tab, q, onlyPending, pgStatusFilter, shippingStatus, sellerId, sortBySeller]);

  const process = async (row: Row, action: "approve" | "reject") => {
    if (action === "approve") {
      // 셀러 출금 가능 금액이 모자란 상태면 부족분 안내만 덧붙인다(승인은 막지 않음)
      const impactNote = await fetchCancelImpactMessage("SOCIAL", row.id);
      const ok = await appConfirm({
        title: "취소를 승인하시겠습니까?",
        message: withImpactNote(
          `${row.title}\n${won(row.amount)}\n\n승인하면 시드페이로 실제 결제 취소가 요청됩니다.\n이 작업은 되돌릴 수 없습니다.`,
          impactNote,
        ),
        type: "confirm",
        confirmText: "승인하고 환불",
        cancelText: "취소",
      });
      if (!ok) return;
    }

    let rejectReason = "";
    if (action === "reject") {
      const input = await appPrompt({
        title: "반려 사유",
        message: "셀러에게 그대로 표시됩니다.",
        placeholder: "예: 이미 배송이 시작되어 취소가 어렵습니다",
        required: true,
        maxLength: 500,
        confirmText: "반려",
      });
      if (!input || !input.trim()) return;
      rejectReason = input.trim();
    }

    setBusyId(row.id);
    try {
      const res = await fetch(`/api/admin/social-orders/${encodeURIComponent(row.id)}/cancel-process`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ action, rejectReason }),
      });
      const data = await res.json();
      if (!res.ok) {
        if (data.pgSettledCannotCancel) {
          // 시드페이 정산 확정 건 — 입금 후 취소(수동) 안내
          const retry = await appConfirm({
            title: "입금 후 취소 안내",
            message:
              "시드페이 정산이 확정된 건입니다.\n시드페이에 연락하여 입금 후 취소를 진행해 주세요.\n\n처리 완료 후 '수동 처리 완료' 버튼을 눌러 주세요.",
            type: "warning",
            confirmText: "수동 처리 완료",
            cancelText: "닫기",
          });
          if (retry) {
            const res2 = await fetch(
              `/api/admin/social-orders/${encodeURIComponent(row.id)}/cancel-process`,
              {
                method: "POST",
                headers: { "Content-Type": "application/json" },
                body: JSON.stringify({ action: "approve", skipPgCancel: true }),
              },
            );
            const d2 = await res2.json();
            if (!res2.ok) throw new Error(d2.error || "처리에 실패했습니다.");
            showFullApproved(row, "manual");
            await load();
          }
          return;
        }
        // 일반 시드페이 취소 실패 — 이미 콘솔에서 환불한 건이면 승인만 처리할 수 있게 안내
        if (data.pgCancelFailed) {
          const retry = await appConfirm({
            title: "시드페이 취소에 실패했습니다",
            message: `${data.error}\n\n이미 시드페이에서 직접 환불하셨다면, 환불 없이 승인 처리만 할 수 있습니다.`,
            type: "confirm",
            confirmText: "환불 없이 승인 처리",
            cancelText: "닫기",
          });
          if (retry) {
            const res2 = await fetch(
              `/api/admin/social-orders/${encodeURIComponent(row.id)}/cancel-process`,
              {
                method: "POST",
                headers: { "Content-Type": "application/json" },
                body: JSON.stringify({ action: "approve", skipPgCancel: true }),
              },
            );
            const d2 = await res2.json();
            if (!res2.ok) throw new Error(d2.error || "처리에 실패했습니다.");
            showFullApproved(row, "manual");
            await load();
            return;
          }
          return;
        }
        throw new Error(data.error || "처리에 실패했습니다.");
      }
      if (action === "approve") showFullApproved(row, "auto");
      else flash("반려했습니다.");
      await load();
    } catch (e: any) {
      await appAlert(e.message);
    } finally {
      setBusyId(null);
    }
  };

  /* ── 부분취소 요청 승인 / 반려 ── */
  const processPartial = async (row: Row, action: "partial-approve" | "partial-reject") => {
    if (action === "partial-approve") {
      const partialAmt = row.pendingPartialCancel?.amount ?? 0;
      // 셀러 출금 가능 금액이 모자라지면 부족분 안내만 덧붙인다(승인은 막지 않음)
      const impactNote = await fetchCancelImpactMessage("SOCIAL", row.id, partialAmt);
      const ok = await appConfirm({
        title: "부분취소를 승인하시겠습니까?",
        message: withImpactNote(`${row.title}\n\n결제금액: ${won(row.amount ?? 0)}${
          (row.partialCancelledAmount ?? 0) > 0
            ? `\n이미 부분취소: −${won(row.partialCancelledAmount ?? 0)}`
            : ""
        }\n이번 부분취소: −${won(partialAmt)}\n승인 후 남는 금액: ${won(
          Math.max(0, (row.amount ?? 0) - (row.partialCancelledAmount ?? 0) - partialAmt),
        )}${
          isInstallment(row.installmentMonths)
            ? `\n\n⚠ ${row.installmentMonths}개월 할부 결제입니다. 카드사가 할부 거래의 부분취소를 거절(시드페이 9999)할 수 있습니다.`
            : ""
        }\n\n승인하면 시드페이로 실제 부분 환불이 요청됩니다.\n이 작업은 되돌릴 수 없습니다.`, impactNote),
        type: "confirm",
        confirmText: "승인하고 부분환불",
        cancelText: "취소",
      });
      if (!ok) return;
    }

    let rejectReason = "";
    if (action === "partial-reject") {
      const input = await appPrompt({
        title: "부분취소 반려 사유",
        message: "셀러에게 그대로 표시됩니다.",
        placeholder: "예: 결제 조건상 부분 취소가 불가합니다",
        required: true,
        maxLength: 500,
        confirmText: "반려",
      });
      if (!input || !input.trim()) return;
      rejectReason = input.trim();
    }

    setBusyId(row.id);
    try {
      const res = await fetch(`/api/admin/social-orders/${encodeURIComponent(row.id)}/cancel-process`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ action, rejectReason }),
      });
      const data = await res.json();
      if (!res.ok) {
        if (data.pgSettledCannotCancel) {
          const retry = await appConfirm({
            title: "입금 후 취소 안내",
            message:
              "시드페이 정산이 확정된 건입니다.\n시드페이에 연락하여 입금 후 취소를 진행해 주세요.\n\n처리 완료 후 '수동 처리 완료' 버튼을 눌러 주세요.",
            type: "warning",
            confirmText: "수동 처리 완료",
            cancelText: "닫기",
          });
          if (retry) {
            const res2 = await fetch(
              `/api/admin/social-orders/${encodeURIComponent(row.id)}/cancel-process`,
              {
                method: "POST",
                headers: { "Content-Type": "application/json" },
                body: JSON.stringify({ action: "partial-approve", skipPgCancel: true }),
              },
            );
            const d2 = await res2.json();
            if (!res2.ok) throw new Error(d2.error || "처리에 실패했습니다.");
            showPartialApproved(row, "manual");
            await load();
          }
          return;
        }
        if (data.pgCancelFailed) {
          const retry = await appConfirm({
            title: "시드페이 부분취소에 실패했습니다",
            message: `${data.error}\n\n이미 시드페이에서 직접 처리하셨다면, PG 취소 없이 승인 처리만 할 수 있습니다.`,
            type: "confirm",
            confirmText: "PG 취소 없이 승인 처리",
            cancelText: "닫기",
          });
          if (retry) {
            const res2 = await fetch(
              `/api/admin/social-orders/${encodeURIComponent(row.id)}/cancel-process`,
              {
                method: "POST",
                headers: { "Content-Type": "application/json" },
                body: JSON.stringify({ action: "partial-approve", skipPgCancel: true }),
              },
            );
            const d2 = await res2.json();
            if (!res2.ok) throw new Error(d2.error || "처리에 실패했습니다.");
            showPartialApproved(row, "manual");
            await load();
            return;
          }
          return;
        }
        throw new Error(data.error || "처리에 실패했습니다.");
      }
      if (action === "partial-approve") showPartialApproved(row, "auto");
      else flash("부분취소를 반려했습니다.");
      await load();
    } catch (e: any) {
      await appAlert(e.message);
    } finally {
      setBusyId(null);
    }
  };

  const isCard = tab === "CARD";

  return (
    <div className="w-full overflow-x-hidden">
      <h1 className="text-xl font-extrabold text-gray-900">주문서 관리</h1>
      <p className="text-[13px] text-gray-500 mt-1">
        셀러샵에서 접수된 주문서를 확인합니다. 카드 결제 주문서만 취소 승인·반려가 가능합니다.
      </p>

      {/* 탭 */}
      <div className="flex flex-wrap gap-1.5 mt-5 mb-4">
        <button
          onClick={() => {
            setTab("CARD");
            setPgStatusFilter("");
            setShippingStatus("");
            setSellerId("");
            goUrl({ tab: "CARD", pgStatus: "", shippingStatus: "", sellerId: "" });
          }}
          className={`inline-flex items-center gap-1.5 px-4 py-2 rounded-full text-[13px] font-bold whitespace-nowrap transition-colors ${
            isCard ? "bg-brand-500 text-white shadow-sm tone-on" : "bg-white border border-gray-200 text-gray-500 hover:bg-brand-50"
          }`}
        >
          <CreditCard size={14} /> 카드 결제 주문서
          {pendingCount > 0 && (
            <span className="ml-0.5 px-1.5 py-0.5 rounded-full bg-red-500 text-white text-[10px] font-extrabold">
              {pendingCount}
            </span>
          )}
        </button>
        <button
          onClick={() => {
            setTab("ACCOUNT");
            setPgStatusFilter("");
            setShippingStatus("");
            setSellerId("");
            goUrl({ tab: "ACCOUNT", pgStatus: "", shippingStatus: "", sellerId: "" });
          }}
          className={`inline-flex items-center gap-1.5 px-4 py-2 rounded-full text-[13px] font-bold whitespace-nowrap transition-colors ${
            !isCard ? "bg-brand-500 text-white shadow-sm tone-on" : "bg-white border border-gray-200 text-gray-500 hover:bg-brand-50"
          }`}
        >
          <Landmark size={14} /> 계좌 입금 주문서
        </button>
      </div>

      {/* 셀러별 주문서 상품 입력 방식 */}
      <SellerModePanel />


      {!isCard && (
        <div className="flex items-start gap-2 rounded-xl bg-gray-50 border border-gray-200 px-4 py-3 mb-4">
          <AlertCircle size={16} className="text-gray-400 mt-0.5 shrink-0" />
          <p className="text-[12.5px] text-gray-600 leading-relaxed">
            계좌 입금 주문서는 실제 결제가 연동되지 않아 <b>조회만 가능</b>합니다. 환불은 셀러가 직접
            송금한 뒤 주문서를 취소 처리합니다.
          </p>
        </div>
      )}

      {/* 전체 셀러 계좌이체 입금 확인 금액 — 조회 전용.
          ★ 셀러가 자기 계좌로 직접 받은 돈이라 K LIVE BOX 매출도 정산 대상도 아니다.
          매출로 오인하지 않도록 하늘색 + '조회 전용' 배지로 확실히 구분한다. */}
      {!isCard && deposits && (
        <div className="rounded-2xl border border-sky-200 bg-sky-50/70 p-4 mb-4">
          <div className="flex items-start justify-between gap-3 flex-wrap">
            <div className="min-w-0">
              <div className="flex items-center gap-1.5 flex-wrap mb-1">
                <Landmark size={14} className="text-sky-600 shrink-0" />
                <span className="text-[12px] font-bold text-sky-800">전체 셀러 계좌이체 입금 금액</span>
                <span className="px-1.5 py-0.5 rounded-full bg-white border border-sky-200 text-sky-700 text-[10px] font-bold">
                  조회 전용
                </span>
              </div>
              <p className="text-xl font-extrabold text-sky-900 tabular-nums">
                {won(deposits.total)}
              </p>
              <p className="text-[11.5px] text-sky-700/80 mt-0.5">
                입금 확인 {deposits.count.toLocaleString("ko-KR")}건 · 셀러 {deposits.sellers.length}명
              </p>
            </div>
            <div className="text-right shrink-0">
              <p className="text-[11px] text-sky-600/80">오늘</p>
              <p className="text-[15px] font-bold text-sky-800 tabular-nums">{won(deposits.today)}</p>
            </div>
          </div>

          <div className="mt-3 pt-3 border-t border-sky-200/70 flex items-start gap-1.5">
            <Info size={13} className="text-sky-500 mt-0.5 shrink-0" />
            <p className="text-[11.5px] leading-relaxed text-sky-800/90">
              구매자가 <b>셀러 계좌로 직접 입금</b>한 금액입니다. K LIVE BOX 결제망을 거치지 않아
              <b> 플랫폼 매출도, 정산·수수료 대상도 아닙니다.</b> 셀러별 규모를 확인하는 용도로만 표시하며,
              여기서 처리할 수 있는 것은 없습니다.
            </p>
          </div>

          {deposits.sellers.length > 0 && (
            <>
              <button
                onClick={() => setDepositOpen((v) => !v)}
                className="mt-3 w-full flex items-center justify-center gap-1 py-2 rounded-lg bg-white/70 hover:bg-white border border-sky-200 text-sky-700 text-[12px] font-bold transition-colors"
              >
                셀러별 보기 ({deposits.sellers.length}명)
                <ChevronDown
                  size={13}
                  className={`transition-transform ${depositOpen ? "rotate-180" : ""}`}
                />
              </button>

              {depositOpen && (
                <div className="mt-2 rounded-xl bg-white border border-sky-100 overflow-hidden">
                  {deposits.sellers.map((s, i) => (
                    <div
                      key={s.sellerId}
                      className={`flex items-center justify-between gap-3 px-3.5 py-2.5 ${
                        i > 0 ? "border-t border-sky-50" : ""
                      }`}
                    >
                      <div className="min-w-0">
                        <p className="text-[12.5px] font-bold text-gray-800 truncate">{s.shopName}</p>
                        <p className="text-[11px] text-gray-400 truncate">
                          {s.sellerName || "-"} · {s.count}건
                          {s.today > 0 ? ` · 오늘 ${won(s.today)}` : ""}
                        </p>
                      </div>
                      <p className="text-[13px] font-bold text-sky-800 tabular-nums shrink-0">
                        {won(s.total)}
                      </p>
                    </div>
                  ))}
                </div>
              )}
            </>
          )}
        </div>
      )}

      {/* 상태 필터 — URL 쿼리파라미터로 관리하여 새로고침 후에도 유지 */}
      <div className="flex flex-wrap items-center gap-3 mb-4">
        {/* 진행상태 드롭박스 — 카드 탭 전용 (결제+취소+부분취소 통합) */}
        {isCard && (
          <div className="flex items-center gap-1.5">
            <span className="text-[11.5px] text-gray-400 font-medium shrink-0">진행상태</span>
            <select
              value={pgStatusFilter}
              onChange={(e) => {
                setPgStatusFilter(e.target.value);
                goUrl({ pgStatus: e.target.value });
              }}
              className="text-[12px] border border-gray-200 rounded-xl px-3 py-1.5 bg-white focus:outline-none focus:ring-2 focus:ring-brand-300"
            >
              <option value="">전체</option>
              {/* 아직 결제가 안 된 주문서만 모아 본다. 화면의 '결제 대기' 배지와 같은 기준이다. */}
              <option value="PENDING">결제 대기</option>
              <option value="PAID">결제완료</option>
              <option value="REFUNDED">환불됨</option>
              <option value="cancel_requesting">취소요청중</option>
              <option value="cancel_completed">취소완료</option>
              <option value="partial_requesting">부분취소요청중</option>
              <option value="partial_completed">부분취소완료</option>
            </select>
          </div>
        )}
        {/* 배송상태 드롭박스 */}
        <div className="flex items-center gap-1.5">
          <span className="text-[11.5px] text-gray-400 font-medium shrink-0">배송상태</span>
          <select
            value={shippingStatus}
            onChange={(e) => {
              setShippingStatus(e.target.value);
              goUrl({ shippingStatus: e.target.value });
            }}
            className="text-[12px] border border-gray-200 rounded-xl px-3 py-1.5 bg-white focus:outline-none focus:ring-2 focus:ring-brand-300"
          >
            <option value="">전체</option>
            <option value="PENDING">배송대기</option>
            <option value="PREPARING">배송준비중</option>
            <option value="SHIPPING">배송중</option>
            <option value="DELIVERED">배송완료</option>
          </select>
        </div>
        {/* 셀러 드롭박스 — 이 탭에 주문서가 있는 셀러만, 가나다순 */}
        <div className="flex items-center gap-1.5 min-w-0">
          <span className="text-[11.5px] text-gray-400 font-medium shrink-0">셀러</span>
          <select
            value={sellerId}
            onChange={(e) => {
              setSellerId(e.target.value);
              goUrl({ sellerId: e.target.value });
            }}
            className="text-[12px] border border-gray-200 rounded-xl px-3 py-1.5 bg-white focus:outline-none focus:ring-2 focus:ring-brand-300 max-w-[220px]"
          >
            <option value="">전체 셀러</option>
            {/* 새로고침 직후 목록이 오기 전에도 선택값이 비어 보이지 않게 */}
            {sellerId && !sellerOptions.some((s) => s.sellerId === sellerId) && (
              <option value={sellerId}>선택한 셀러</option>
            )}
            {sellerOptions.map((s) => (
              <option key={s.sellerId} value={s.sellerId}>
                {s.shopName}
                {s.sellerName ? ` (${s.sellerName})` : ""} · {s.count}건
              </option>
            ))}
          </select>
        </div>
        {/* 정렬 — 기본(최신·상태순) / 셀러별로 묶어 보기 */}
        <div className="flex items-center gap-1.5">
          <span className="text-[11.5px] text-gray-400 font-medium shrink-0">정렬</span>
          <select
            value={sortBySeller ? "seller" : ""}
            onChange={(e) => {
              const v = e.target.value === "seller";
              setSortBySeller(v);
              goUrl({ sort: v ? "seller" : "" });
            }}
            className="text-[12px] border border-gray-200 rounded-xl px-3 py-1.5 bg-white focus:outline-none focus:ring-2 focus:ring-brand-300"
          >
            <option value="">기본 (최신순)</option>
            <option value="seller">셀러별로 묶어 보기</option>
          </select>
        </div>
      </div>

      {/* 대시보드 '최근 주문'에서 고른 주문서 1건만 보는 중 */}
      {focusId && (
        <div className="flex items-center justify-between gap-2 mb-3 rounded-xl border border-brand-200 bg-brand-50 px-3.5 py-2.5">
          <p className="text-[12px] font-semibold text-brand-800 min-w-0">대시보드에서 선택한 주문서만 보고 있어요.</p>
          <button
            type="button"
            onClick={() => {
              setFocusId("");
              router.replace("/admin/social-orders");
            }}
            className="shrink-0 h-8 px-3 rounded-full bg-white border border-brand-300 text-[12px] font-bold text-brand-800 hover:bg-brand-100"
          >
            전체 보기
          </button>
        </div>
      )}

      {/* 검색 — 모바일: 1줄 검색칸+버튼, 2줄 체크박스 / PC: 한 줄.
          입력칸이 줄어들 수 있어야(min-w-0) 안내문구가 잘리지 않는다 */}
      <div className="flex flex-wrap items-center gap-x-2 gap-y-2.5 mb-4">
        <div className="flex items-center gap-2 min-w-0 flex-1 basis-full sm:basis-auto">
          <div className="flex items-center gap-2 rounded-full border border-gray-200 bg-white px-3.5 sm:px-4 h-10 sm:h-11 flex-1 min-w-0">
            <Search size={15} className="text-gray-400 shrink-0" />
            <input
              value={q}
              onChange={(e) => setQ(e.target.value)}
              onKeyDown={(e) => e.key === "Enter" && load()}
              placeholder="주문서 제목·구매자·연락처 검색"
              className="flex-1 min-w-0 w-full bg-transparent text-[13px] sm:text-[13.5px] outline-none text-ellipsis placeholder:text-gray-400"
            />
          </div>
          <button
            onClick={() => load()}
            className="shrink-0 h-10 sm:h-11 px-3.5 sm:px-5 rounded-full bg-gray-900 hover:bg-gray-800 text-white text-[12.5px] sm:text-[13px] font-bold whitespace-nowrap transition-colors"
          >
            검색
          </button>
        </div>
        {isCard && (
          <label className="flex items-center gap-2 text-[12.5px] font-semibold text-gray-600 cursor-pointer select-none whitespace-nowrap">
            <input
              type="checkbox"
              checked={onlyPending}
              onChange={(e) => setOnlyPending(e.target.checked)}
              className="w-4 h-4 rounded accent-brand-500"
            />
            취소·부분취소 요청만
          </label>
        )}
      </div>

      {loading ? (
        <div className="flex items-center justify-center py-20 text-gray-400">
          <Loader2 size={22} className="animate-spin" />
        </div>
      ) : rows.length === 0 ? (
        <p className="py-20 text-center text-sm text-gray-400">주문서가 없습니다.</p>
      ) : (
        <div className="space-y-6">
          {(sortBySeller ? groupRowsBySeller(rows) : [{ key: "_all", rows }]).map((grp) => {
            const info = sortBySeller ? sellerGroups.find((g) => g.sellerId === grp.key) : undefined;
            const first = grp.rows[0];
            return (
              <section key={grp.key} className="min-w-0">
                {sortBySeller && (
                  <div className="flex items-center justify-between gap-2 mb-2 px-1 pb-2 border-b-2 border-brand-200">
                    <div className="min-w-0">
                      <p className="text-[14px] font-extrabold text-gray-900 truncate">
                        {info?.shopName || first?.shopName || first?.sellerName || "(알 수 없음)"}
                      </p>
                      {(info?.sellerName || first?.sellerName) && (
                        <p className="text-[11.5px] text-gray-400 truncate">
                          {info?.sellerName || first?.sellerName}
                        </p>
                      )}
                    </div>
                    <span className="shrink-0 px-2.5 py-1 rounded-full bg-brand-50 border border-brand-200 text-brand-700 text-[11px] font-bold tabular-nums">
                      {info && info.count !== grp.rows.length
                        ? `이 페이지 ${grp.rows.length}건 / 전체 ${info.count}건`
                        : `${grp.rows.length}건`}
                    </span>
                  </div>
                )}
        <ul className="grid gap-3 sm:grid-cols-2 xl:grid-cols-3">
          {grp.rows.map((r) => {
            const pending = r.cancelStatus === "REQUESTED";
            const cancelled = r.cancelStatus === "COMPLETED";
            return (
              <li
                key={r.id}
                /* ★ min-w-0 이 없으면 격자 칸이 "내용보다 좁아지지 않는" 기본 성질 때문에
                     화면보다 넓어진다. 이 화면 바깥 상자는 overflow-x-hidden 이라
                     넘친 오른쪽이 스크롤 없이 잘려 나간다(모바일에서 금액이 사라졌던 이유). */
                className={`min-w-0 rounded-2xl border p-4 flex flex-col gap-2.5 ${
                  pending ? "border-red-300 bg-red-50/40" : cancelled ? "border-gray-200 bg-gray-50" : "border-gray-200 bg-white"
                }`}
              >
                <div className="flex items-start gap-2">
                  <div className="min-w-0 flex-1">
                    <div className="flex items-center gap-1.5 flex-wrap">
                      <p className="text-[14px] font-bold text-gray-900 break-words">{r.title}</p>
                      {/* 재고를 못 잡은 건 — 일반 미입금 건과 구분되어야 한다 */}
                      {r.isWaiting && (
                        <span className="shrink-0 inline-flex items-center gap-0.5 px-1.5 py-0.5 rounded-full bg-brand-100 text-brand-800 ring-1 ring-brand-300 text-[10px] font-bold whitespace-nowrap">
                          <Hourglass size={9} strokeWidth={2.2} /> 품절주문대기
                        </span>
                      )}
                    </div>
                    <p className="text-[11.5px] text-gray-500 mt-0.5 truncate">
                      {r.sellerName || r.shopName}
                      {r.shopName && r.sellerName ? ` · ${r.shopName}` : ""}
                    </p>
                  </div>
                  <button
                    type="button"
                    onClick={() => setDetailId(r.id)}
                    className="shrink-0 px-2.5 py-1 rounded-lg border border-gray-200 bg-white hover:bg-gray-50 text-gray-600 text-[11.5px] font-bold"
                  >
                    상세 보기
                  </button>
                </div>

                {/* ★ 금액은 제목 옆(오른쪽 끝)이 아니라 별도 줄에 둔다.
                     오른쪽 끝에 붙여 두면 화면이 좁아질 때마다 제일 먼저 잘린다. */}
                <div className="flex items-baseline gap-2 flex-wrap">
                  <span className="text-[15px] font-extrabold text-brand-700 tabular-nums">
                    {/* 부분취소가 끝난 건은 실결제를 크게, 원래 금액은 줄 그어 보여 준다 */}
                    <NetAmount
                      source={{ amount: r.amount, partialCancelledAmount: r.partialCancelledAmount }}
                    >
                      {won(r.amount)}
                    </NetAmount>
                  </span>
                </div>

                {/* 무엇을 주문했는지 — 3줄까지 보이고 나머지는 상세에서 */}
                {r.items && r.items.length > 0 && (
                  <ul className="min-w-0 rounded-lg bg-gray-50 border border-gray-100 px-3 py-2 space-y-0.5">
                    {r.items.slice(0, 3).map((it, i) => (
                      <li key={i} className="flex items-start justify-between gap-2 text-[12px]">
                        <span className="min-w-0 text-gray-800 break-words">
                          {it.name}
                          {it.option && <span className="text-violet-600 font-semibold"> · {it.option}</span>}
                        </span>
                        {it.quantity != null && (
                          <span className="shrink-0 text-gray-500 font-semibold tabular-nums">×{it.quantity}</span>
                        )}
                      </li>
                    ))}
                    {r.items.length > 3 && (
                      <li className="text-[11px] text-gray-400">외 {r.items.length - 3}개 상품</li>
                    )}
                  </ul>
                )}

                <div className="min-w-0 text-[12.5px] text-gray-600 space-y-0.5">
                  <p className="break-words">구매자 {r.buyerName} · {r.phone}</p>
                  <p className="text-gray-400 truncate">{r.address}</p>
                  <p className="text-gray-400">{fmt(r.createdAt)} 접수</p>
                  {/* 결제 완료 시각 — 결제 전(paidAt null)에는 아예 표시하지 않는다 */}
                  {r.paidAt && (
                    <p className="flex items-center gap-1 text-emerald-600 font-semibold">
                      <Clock size={11} strokeWidth={1.8} className="shrink-0" />
                      결제완료: {fmt(r.paidAt)}
                    </p>
                  )}
                </div>

                <div className="flex flex-wrap gap-1.5">
                  <Pill tone={r.paymentStatus === "PAID" ? "green" : cancelled ? "gray" : "gray"}>
                    {r.paymentStatus === "PAID"
                      ? isCard ? "결제완료" : "입금완료"
                      : r.paymentStatus === "REFUNDED"
                        ? "환불됨"
                        : r.paymentStatus === "CANCELLED"
                          ? "취소됨"
                          /* 그냥 '대기' 라고 하면 품절주문대기와 헷갈린다 */
                          : isCard ? "결제 대기" : "입금 대기"}
                  </Pill>
                  {r.cancelStatus && <Pill tone={pending ? "red" : "gray"}>{cancelStatusLabel(r.cancelStatus)}</Pill>}
                  {/* 배송 상태 — 결제(입금)가 끝난 건만. 결제 전에는 배송 단계가 성립하지 않는다 */}
                  {r.paymentStatus === "PAID" && !cancelled && (
                    <Pill tone="gray">{shippingStatusLabel(r.shippingStatus, isCard)}</Pill>
                  )}
                  {isCard && r.pgTid && (
                    <span className="text-[10.5px] text-gray-400 self-center">TID {r.pgTid.slice(-10)}</span>
                  )}
                </div>
                {/* 택배사 · 송장번호 */}
                {r.paymentStatus === "PAID" && !cancelled && r.deliveryTracking && (
                  <p className="text-[11.5px] text-gray-500 break-all">
                    송장 {courierLabel(r.deliveryCourier) || "택배"} ·{" "}
                    <span className="tabular-nums select-all">{r.deliveryTracking}</span>
                  </p>
                )}

                {r.cancelReason && (
                  <p className="text-[12px] text-gray-600 bg-white border border-gray-100 rounded-lg px-3 py-2">
                    <b className="text-gray-400">취소 사유</b> {r.cancelReason}
                  </p>
                )}
                {r.cancelRejectReason && (
                  <p className="text-[12px] text-red-600 bg-white border border-red-100 rounded-lg px-3 py-2">
                    <b className="text-red-400">반려 사유</b> {r.cancelRejectReason}
                  </p>
                )}

                {/* 카드 결제 주문서: 전액취소 승인·반려 */}
                {isCard && pending && (
                  <div className="grid grid-cols-2 gap-2 mt-auto pt-1">
                    <button
                      onClick={() => process(r, "approve")}
                      disabled={busyId === r.id}
                      className="py-2.5 rounded-xl bg-red-500 hover:bg-red-600 disabled:opacity-60 text-white text-[12.5px] font-bold transition-colors inline-flex items-center justify-center gap-1.5"
                    >
                      {busyId === r.id ? <Loader2 size={13} className="animate-spin" /> : null}
                      승인 · 전액환불
                    </button>
                    <button
                      onClick={() => process(r, "reject")}
                      disabled={busyId === r.id}
                      className="py-2.5 rounded-xl bg-white border border-gray-300 hover:bg-gray-50 disabled:opacity-60 text-gray-600 text-[12.5px] font-bold transition-colors"
                    >
                      반려
                    </button>
                  </div>
                )}

                {/* 카드 결제 주문서: 부분취소가 끝난 건 — 대기 중인 요청이 없을 때만(있으면 아래 블록이 함께 보여 준다) */}
                {isCard && !r.pendingPartialCancel && (r.partialCancelledAmount ?? 0) > 0 && (
                  <PartialCancelSummary
                    tone="admin"
                    className="mt-2"
                    source={{ amount: r.amount, partialCancelledAmount: r.partialCancelledAmount }}
                  />
                )}

                {/* 카드 결제 주문서: 부분취소 요청 승인·반려 */}
                {isCard && !pending && r.pendingPartialCancel && (
                  <div className="mt-2 rounded-xl border border-blue-100 bg-blue-50 p-3">
                    {/* 결제 얼마 중 이미 얼마 취소됐고, 이번에 얼마를 요청했는지 —
                        승인 전에 남는 금액을 보고 판단할 수 있어야 한다 */}
                    <PartialCancelSummary
                      tone="admin"
                      className="mb-2 !border-0 !bg-transparent !px-0 !py-0"
                      source={{
                        amount: r.amount,
                        partialCancelledAmount: r.partialCancelledAmount,
                        pendingAmount: r.pendingPartialCancel.amount,
                      }}
                      reason={r.pendingPartialCancel.reason}
                    />
                    {/* 할부 건은 승인 전에 카드사 거절 가능성을 알린다 */}
                    <InstallmentNotice months={r.installmentMonths} className="mb-2" />
                    <div className="grid grid-cols-2 gap-2">
                      <button
                        onClick={() => processPartial(r, "partial-approve")}
                        disabled={busyId === r.id}
                        className="py-2 rounded-lg bg-blue-500 hover:bg-blue-600 disabled:opacity-60 text-white text-[12px] font-bold transition-colors inline-flex items-center justify-center gap-1"
                      >
                        {busyId === r.id ? <Loader2 size={12} className="animate-spin" /> : null}
                        승인 · 부분환불
                      </button>
                      <button
                        onClick={() => processPartial(r, "partial-reject")}
                        disabled={busyId === r.id}
                        className="py-2 rounded-lg bg-white border border-blue-200 hover:bg-blue-50 disabled:opacity-60 text-blue-700 text-[12px] font-bold transition-colors"
                      >
                        반려
                      </button>
                    </div>
                  </div>
                )}
              </li>
            );
          })}
        </ul>
              </section>
            );
          })}
        </div>
      )}

      {!loading && totalCount > 0 && (
        <>
          <p className="mt-4 text-center text-[11.5px] text-gray-400">
            전체 {totalCount.toLocaleString()}건 · {page}/{totalPages} 페이지
          </p>
          <Pagination currentPage={page} totalPages={totalPages} onPageChange={setPage} />
        </>
      )}

      <CancelApprovedModal info={approved} onClose={() => setApproved(null)} />
      <AdminSocialOrderDetailModal orderId={detailId} onClose={closeDetail} />

      {toast && (
        <div className="fixed top-5 left-1/2 -translate-x-1/2 z-[70]">
          <div className="bg-gray-900 text-white text-[13px] font-medium px-5 py-3 rounded-full shadow-xl">
            {toast}
          </div>
        </div>
      )}
    </div>
  );
}

/* ───────────────── 셀러별 주문서 상품 입력 방식 ───────────────── */

interface SellerModeRow {
  sellerId: string;
  shopName: string;
  slug: string;
  sellerName: string;
  email: string | null;
  mode: ProductInputMode;
  /** 셀러샵 판매 방식 (ORDER_FORM / PRODUCTS / BOTH) */
  salesMode?: ShopSalesMode;
  quickProductCount: number;
}

/**
 * 셀러마다 주문서에서 상품을 어떻게 받을지 정한다.
 *  - 상품 입력 없음(NONE) : 예외 셀러 — 주문서에 상품 항목이 나오지 않는다
 *  - 상품명 직접 입력(TEXT): 일반 셀러 기본값
 *  - 간편 상품 선택(QUICK) : 셀러가 등록한 상품을 고르게 한다
 *
 * 목록이 길어 기본은 접어 두고, 필요할 때만 펼쳐서 검색해 바꾼다.
 */
function SellerModePanel() {
  const { appAlert } = useAppDialog();
  const [open, setOpen] = useState(false);
  const [loading, setLoading] = useState(false);
  const [rows, setRows] = useState<SellerModeRow[]>([]);
  const [truncated, setTruncated] = useState(false);
  const [q, setQ] = useState("");
  const [busyId, setBusyId] = useState<string | null>(null);

  // 검색은 서버에서 한다 — 셀러가 많아져 목록이 잘려도 검색으로 모두 찾아갈 수 있어야 한다.
  const load = useCallback(
    async (keyword: string) => {
      setLoading(true);
      try {
        const params = keyword.trim() ? `?q=${encodeURIComponent(keyword.trim())}` : "";
        const res = await fetch(`/api/admin/seller-mode${params}`, { cache: "no-store" });
        const data = await res.json();
        if (!res.ok) throw new Error(data.error || "불러오지 못했습니다.");
        setRows(data.sellers || []);
        setTruncated(Boolean(data.truncated));
      } catch (e: any) {
        await appAlert(e.message);
      } finally {
        setLoading(false);
      }
    },
    [appAlert],
  );

  // 펼칠 때 + 검색어가 바뀔 때. 타이핑마다 부르지 않도록 잠깐 기다렸다 보낸다.
  useEffect(() => {
    if (!open) return;
    const t = setTimeout(() => load(q), 300);
    return () => clearTimeout(t);
  }, [open, q, load]);

  const changeSales = async (row: SellerModeRow, salesMode: ShopSalesMode) => {
    if ((row.salesMode ?? SHOP_SALES_MODE.BOTH) === salesMode) return;
    setBusyId(row.sellerId);
    try {
      const res = await fetch("/api/admin/seller-mode", {
        method: "PATCH",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ sellerId: row.sellerId, shopSalesMode: salesMode }),
      });
      const data = await res.json();
      if (!res.ok) throw new Error(data.error || "변경에 실패했습니다.");
      setRows((prev) =>
        prev.map((r) => (r.sellerId === row.sellerId ? { ...r, salesMode: data.salesMode } : r)),
      );
    } catch (e: any) {
      await appAlert(e.message);
    } finally {
      setBusyId(null);
    }
  };

  const change = async (row: SellerModeRow, mode: ProductInputMode) => {
    if (row.mode === mode) return;
    setBusyId(row.sellerId);
    try {
      const res = await fetch("/api/admin/seller-mode", {
        method: "PATCH",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ sellerId: row.sellerId, productInputMode: mode }),
      });
      const data = await res.json();
      if (!res.ok) throw new Error(data.error || "변경에 실패했습니다.");
      setRows((prev) =>
        prev.map((r) => (r.sellerId === row.sellerId ? { ...r, mode: data.mode } : r)),
      );
    } catch (e: any) {
      await appAlert(e.message);
    } finally {
      setBusyId(null);
    }
  };

  return (
    <div className="rounded-2xl border border-gray-200 bg-white mb-4 overflow-hidden">
      <button
        onClick={() => setOpen((v) => !v)}
        className="w-full flex items-center justify-between gap-2 px-4 py-3 hover:bg-gray-50 transition-colors"
      >
        <span className="flex items-center gap-1.5 min-w-0">
          <SlidersHorizontal size={15} className="text-gray-400 shrink-0" strokeWidth={1.8} />
          <span className="text-[13.5px] font-bold text-gray-800">셀러별 주문서 상품 입력 방식 · 셀러샵 판매 방식</span>
        </span>
        <ChevronDown
          size={15}
          className={`text-gray-400 shrink-0 transition-transform ${open ? "rotate-180" : ""}`}
        />
      </button>

      {open && (
        <div className="px-4 pb-4 border-t border-gray-100">
          <p className="text-[12px] text-gray-500 leading-relaxed mt-3">
            셀러의 주문서에서 상품을 어떻게 받을지 정합니다. <b>모든 셀러</b>에 대해 세 가지 중
            하나를 지정할 수 있고, 바꾸는 즉시 해당 셀러의 주문서에 반영됩니다.
          </p>

          {/* 세 가지 방식 안내 — 어떤 셀러를 고르든 선택지는 같다 */}
          <ul className="mt-3 rounded-xl border border-gray-200 bg-gray-50 divide-y divide-gray-200">
            {PRODUCT_INPUT_MODE_OPTIONS.map((opt) => (
              <li key={opt.value} className="px-3.5 py-2">
                <p className="text-[12px] font-bold text-gray-700">{opt.label}</p>
                <p className="text-[11.5px] text-gray-500 leading-relaxed">{opt.desc}</p>
              </li>
            ))}
          </ul>

          <div className="w-full flex items-center gap-2 rounded-full border border-gray-200 bg-white px-4 h-10 mt-3">
            <Search size={14} className="text-gray-400 shrink-0" />
            <input
              value={q}
              onChange={(e) => setQ(e.target.value)}
              placeholder="셀러 · 샵 이름 · 이메일 검색"
              className="flex-1 min-w-0 text-[13px] outline-none"
            />
            {loading && <Loader2 size={13} className="animate-spin text-gray-300 shrink-0" />}
          </div>

          {truncated && (
            <p className="mt-2 text-[11.5px] text-gray-500 leading-relaxed">
              셀러가 많아 일부만 표시했습니다. 찾는 셀러가 없으면 위에서 검색해 주세요.
            </p>
          )}

          {loading && rows.length === 0 ? (
            <div className="flex items-center justify-center py-10 text-gray-400">
              <Loader2 size={18} className="animate-spin" />
            </div>
          ) : rows.length === 0 ? (
            <p className="py-10 text-center text-[13px] text-gray-400">
              {q.trim() ? "검색 결과가 없습니다." : "셀러가 없습니다."}
            </p>
          ) : (
            <ul className="mt-3 rounded-xl border border-gray-200 max-h-[520px] overflow-y-auto">
              {rows.map((r, i) => (
                <li
                  key={r.sellerId}
                  className={`px-3.5 py-3 ${i > 0 ? "border-t border-gray-100" : ""}`}
                >
                  <div className="flex items-start justify-between gap-2 mb-2">
                    <div className="min-w-0">
                      <p className="text-[13px] font-bold text-gray-900 truncate">{r.shopName}</p>
                      <p className="text-[11px] text-gray-400 truncate">
                        {r.sellerName}
                        {r.email ? ` · ${r.email}` : ""}
                      </p>
                    </div>
                    <div className="flex items-center gap-1.5 shrink-0">
                      {r.quickProductCount > 0 && (
                        <span className="px-2 py-0.5 rounded-full bg-brand-50 border border-brand-200 text-brand-700 text-[10.5px] font-bold">
                          간편상품 {r.quickProductCount}개
                        </span>
                      )}
                      {/* 지금 적용된 방식을 코드값이 아니라 한국어로 보여준다 */}
                      <span className="px-2 py-0.5 rounded-full bg-gray-900 text-white text-[10.5px] font-bold">
                        {productInputModeLabel(r.mode)}
                      </span>
                    </div>
                  </div>

                  <div className="grid gap-1.5 sm:grid-cols-3">
                    {PRODUCT_INPUT_MODE_OPTIONS.map((opt) => {
                      const on = r.mode === opt.value;
                      return (
                        <button
                          key={opt.value}
                          onClick={() => change(r, opt.value)}
                          disabled={busyId === r.sellerId}
                          aria-pressed={on}
                          className={`text-left px-3 py-2 rounded-lg border transition-colors disabled:opacity-50 ${
                            on
                              ? "bg-brand-500 border-brand-500 tone-on"
                              : "bg-white border-gray-200 hover:border-brand-300"
                          }`}
                        >
                          <span
                            className={`flex items-center gap-1 text-[12px] font-bold ${
                              on ? "text-white" : "text-gray-700"
                            }`}
                          >
                            {busyId === r.sellerId && on ? (
                              <Loader2 size={11} className="animate-spin" />
                            ) : null}
                            {opt.label}
                          </span>
                          <span
                            className={`block text-[10.5px] leading-snug mt-0.5 ${
                              on ? "text-brand-50" : "text-gray-400"
                            }`}
                          >
                            {opt.desc}
                          </span>
                        </button>
                      );
                    })}
                  </div>

                  {/* 셀러샵 판매 방식 — 셀러가 샵 관리에서 고르는 값을 대신 바꿔 줄 수 있다 */}
                  <div className="mt-2 flex flex-wrap items-center gap-1.5">
                    <span className="text-[11px] font-bold text-gray-500 mr-0.5">셀러샵 판매 방식</span>
                    {SHOP_SALES_MODE_OPTIONS.map((opt) => {
                      const on = (r.salesMode ?? SHOP_SALES_MODE.BOTH) === opt.value;
                      return (
                        <button
                          key={opt.value}
                          onClick={() => changeSales(r, opt.value)}
                          disabled={busyId === r.sellerId}
                          aria-pressed={on}
                          title={opt.desc}
                          className={`px-2.5 py-1 rounded-full border text-[11px] font-bold transition-colors disabled:opacity-50 ${
                            on
                              ? "bg-gray-900 border-gray-900 text-white tone-on"
                              : "bg-white border-gray-200 text-gray-600 hover:border-brand-300"
                          }`}
                        >
                          {opt.label}
                        </button>
                      );
                    })}
                  </div>
                </li>
              ))}
            </ul>
          )}
        </div>
      )}
    </div>
  );
}

/** 이미 셀러순으로 정렬돼 온 목록을 연속된 셀러끼리 묶는다 (순서 유지) */
function groupRowsBySeller(rows: Row[]): { key: string; rows: Row[] }[] {
  const out: { key: string; rows: Row[] }[] = [];
  for (const r of rows) {
    const key = r.sellerId || `${r.shopName}|${r.sellerName}`;
    const last = out[out.length - 1];
    if (last && last.key === key) last.rows.push(r);
    else out.push({ key, rows: [r] });
  }
  return out;
}

function Pill({ tone, children }: { tone: "green" | "red" | "gray"; children: React.ReactNode }) {
  const cls =
    tone === "green"
      ? "bg-emerald-50 border-emerald-200 text-emerald-700"
      : tone === "red"
        ? "bg-red-50 border-red-200 text-red-600"
        : "bg-gray-50 border-gray-200 text-gray-500";
  return (
    <span className={`inline-flex items-center px-2 py-0.5 rounded-full border text-[11px] font-semibold ${cls}`}>
      {children}
    </span>
  );
}
