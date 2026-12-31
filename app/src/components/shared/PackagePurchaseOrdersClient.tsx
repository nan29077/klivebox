"use client";

import { useState } from "react";
import { useRouter } from "next/navigation";
import { Package, CheckCircle2, Clock, Truck } from "lucide-react";
import { useAppDialog } from "@/components/shared/AppDialog";
import Pagination, { usePagination } from "@/components/shared/Pagination";
import { FilterPillGroup } from "@/components/shared/OrderFilterBar";
import { formatPrice, fmtDate, fmtPhone } from "@/lib/format";
import { getPackageOrderStatus, PACKAGE_ORDER_STATUS } from "@/lib/statusLabels";
import { StatusBadge } from "@/components/ui/StatusBadge";
import { Button } from "@/components/ui/Button";
import { EmptyState } from "@/components/ui/States";
import { useToast } from "@/components/ui/Toast";

interface PurchaseOrder {
  id: string;
  recipientType: string;
  productName: string | null;
  amount: number;
  status: string;
  createdAt: string;
  packageOrderItem: {
    id: string;
    quantity: number;
    status?: string;
    packagePrice: number;
    paidAt: string | null;
    buyerName: string | null;
    buyerPhone: string | null;
    buyerAddress: string | null;
    buyerMemo: string | null;
    package: {
      id: string;
      name: string;
      packagePrice: number;
    };
  };
  recipient: {
    id: string;
    name: string;
    email: string;
  };
}

/** 발주서 단계 (라벨·색은 lib/statusLabels 의 PACKAGE_ORDER_STATUS) */
const STATUS_KEYS = ["PENDING", "CONFIRMED", "SHIPPED", "COMPLETED"] as const;
const STATUS_ICON: Record<string, typeof Clock> = {
  PENDING: Clock,
  CONFIRMED: CheckCircle2,
  SHIPPED: Truck,
  COMPLETED: CheckCircle2,
};

/** 다음 단계 버튼 (셀러·브랜드·관리자 공통 흐름) */
const NEXT_STEP: Record<string, { status: string; label: string }> = {
  PENDING: { status: "CONFIRMED", label: "발주 확인" },
  CONFIRMED: { status: "SHIPPED", label: "배송 시작" },
  SHIPPED: { status: "COMPLETED", label: "배송 완료" },
};

/** 취소된 주문의 발주서는 '전체'에서만 보이고 단계별 개수·합계에는 넣지 않는다 */
const isCancelled = (po: PurchaseOrder) => po.packageOrderItem.status === "CANCELLED";

interface Props {
  purchaseOrders: PurchaseOrder[];
  role: string;
}

export default function PackagePurchaseOrdersClient({ purchaseOrders, role }: Props) {
  const [filter, setFilter] = useState("ALL");
  const [updatingId, setUpdatingId] = useState<string | null>(null);
  const { appAlert, appConfirm } = useAppDialog();
  const toast = useToast();
  const router = useRouter();

  const filtered =
    filter === "ALL" ? purchaseOrders : purchaseOrders.filter((po) => po.status === filter && !isCancelled(po));

  // 페이지 넘기기 — 다른 목록과 같이 20건씩
  const { pageItems, page, setPage, totalPages } = usePagination(filtered, 20);

  // 되돌릴 수 없는 전환(완료 처리)은 한 번 더 묻는다
  const IRREVERSIBLE_CONFIRM: Record<string, { title: string; message: string; confirmText: string }> = {
    COMPLETED: {
      title: "완료로 바꿀까요?",
      message: "완료로 바꾸면 다시 이전 상태로 되돌릴 수 없습니다.",
      confirmText: "완료 처리",
    },
  };

  const updateStatus = async (id: string, status: string, confirmOpts = IRREVERSIBLE_CONFIRM[status]) => {
    if (updatingId) return;
    if (confirmOpts) {
      const ok = await appConfirm({ ...confirmOpts, type: "warning", cancelText: "취소" });
      if (!ok) return;
    }
    setUpdatingId(id);
    try {
      const res = await fetch(`/api/package-purchase-orders/${id}`, {
        method: "PATCH",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ status }),
      });
      if (res.ok) {
        // 페이지 전체를 새로 고치지 않고 목록만 다시 불러온다
        toast.success("저장되었습니다");
        router.refresh();
        return;
      }
      const data = await res.json().catch(() => ({}));
      await appAlert({
        type: "warning",
        title: "상태를 바꾸지 못했습니다",
        message: data?.error || "잠시 후 다시 시도해 주세요.",
      });
    } catch {
      await appAlert({
        type: "warning",
        title: "상태를 바꾸지 못했습니다",
        message: "네트워크 연결을 확인한 뒤 다시 시도해 주세요.",
      });
    } finally {
      setUpdatingId(null);
    }
  };

  const processOrder = async (po: PurchaseOrder, action: "paid" | "cancel") => {
    if (updatingId) return;
    const ok = await appConfirm(action === "paid"
      ? { title: "입금을 확인했나요?", message: "입금 확인으로 바꾸면 배송 관리에 나타납니다.", confirmText: "입금 확인", cancelText: "닫기" }
      : { title: "이 주문을 취소할까요?", message: `패키지 재고 ${po.packageOrderItem.quantity}개가 다시 채워집니다. 이미 받은 돈이 있으면 따로 돌려주세요.`, type: "warning", confirmText: "주문 취소", cancelText: "닫기" });
    if (!ok) return;
    setUpdatingId(po.id);
    try {
      const res = await fetch(`/api/package-orders/${po.packageOrderItem.id}`, {
        method: "PATCH", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ action }),
      });
      if (res.ok) {
        toast.success(action === "paid" ? "입금 확인으로 바꿨어요" : "주문을 취소하고 재고를 되돌렸어요");
        router.refresh();
        return;
      }
      const data = await res.json().catch(() => ({}));
      await appAlert({ type: "warning", title: "처리하지 못했습니다", message: data?.error || "잠시 후 다시 시도해 주세요." });
    } catch {
      await appAlert({ type: "warning", title: "처리하지 못했습니다", message: "네트워크 연결을 확인한 뒤 다시 시도해 주세요." });
    } finally {
      setUpdatingId(null);
    }
  };

  const totalAmount = filtered.filter((po) => po.packageOrderItem.status !== "CANCELLED").reduce((sum, po) => sum + po.amount, 0);

  return (
    <div>
      {/* 상단 통계 — 누르면 그 단계만 거른다(아래 필터와 같은 값) */}
      <div className="grid grid-cols-2 sm:grid-cols-4 gap-2 mb-4">
        {STATUS_KEYS.map((key) => {
          const count = purchaseOrders.filter((po) => po.status === key && !isCancelled(po)).length;
          const Icon = STATUS_ICON[key];
          const active = filter === key;
          return (
            <button
              key={key}
              type="button"
              onClick={() => setFilter(active ? "ALL" : key)}
              aria-pressed={active}
              className={`text-left bg-white rounded-xl border p-3 transition-all ${
                active ? "border-brand-300 bg-brand-50 ring-1 ring-brand-200" : "border-gray-100 hover:border-gray-200"
              }`}
            >
              <div className="flex items-center gap-1.5 mb-1">
                <Icon size={14} className="text-gray-400" />
                <span className="text-xs text-gray-500">{PACKAGE_ORDER_STATUS[key].label}</span>
              </div>
              <p className="text-lg font-bold text-gray-900 tabular-nums">{count}</p>
            </button>
          );
        })}
      </div>

      {/* 필터 — 공용 필터 알약(주문 관리와 같은 모양) */}
      <div className="flex flex-wrap items-center gap-1.5 mb-4">
        <FilterPillGroup
          value={filter}
          onChange={setFilter}
          options={[
            { value: "ALL", label: "전체" },
            ...STATUS_KEYS.map((k) => ({ value: k, label: PACKAGE_ORDER_STATUS[k].label })),
          ]}
        />
        <span className="ml-auto text-xs text-gray-400 break-keep">
          합계: <span className="font-bold text-gray-700 tabular-nums">{formatPrice(totalAmount)}</span>
        </span>
      </div>

      {/* 발주서 목록 */}
      {filtered.length === 0 ? (
        <EmptyState
          icon={<Package size={24} />}
          title={purchaseOrders.length === 0 ? "패키지 발주서가 없습니다" : "해당 상태의 발주서가 없습니다"}
          description={purchaseOrders.length === 0 ? "패키지 상품이 판매되면 발주서가 여기에 표시됩니다." : undefined}
        />
      ) : (
        <div className="space-y-3">
          {pageItems.map((po) => {
            const statusInfo = getPackageOrderStatus(po.status);
            const orderStatus = po.packageOrderItem.status;
            const cancelled = orderStatus === "CANCELLED";
            const next = cancelled ? undefined : NEXT_STEP[po.status];
            return (
              <div key={po.id} className="bg-white rounded-xl border border-gray-100 overflow-hidden">
                <div className="px-4 py-3 border-b border-gray-50">
                  <div className="flex items-start justify-between gap-3">
                    <div className="flex-1 min-w-0">
                      <div className="flex items-center gap-2 mb-1">
                        <Package size={14} className="text-gray-400 flex-shrink-0" />
                        <p className="text-sm font-bold text-gray-900 truncate">
                          {po.packageOrderItem.package.name}
                        </p>
                      </div>
                      <div className="flex flex-wrap items-center gap-2 text-xs text-gray-500">
                        <span>수량: {po.packageOrderItem.quantity}개</span>
                        {po.productName && (
                          <span className="text-gray-400">· 구성품: {po.productName}</span>
                        )}
                        {!cancelled && <StatusBadge tone={statusInfo.tone}>{statusInfo.label}</StatusBadge>}
                        {cancelled ? <StatusBadge tone="neutral">주문 취소</StatusBadge>
                          : orderStatus === "PAID" ? <StatusBadge tone="success">입금 확인</StatusBadge>
                          : <StatusBadge tone="pending">입금 확인 전</StatusBadge>}
                        {po.recipientType === "CREATOR" && (
                          <StatusBadge tone="neutral">패키지 등록자 발주</StatusBadge>
                        )}
                        {po.recipientType === "BRAND" && (
                          <StatusBadge tone="neutral">브랜드 발주</StatusBadge>
                        )}
                      </div>
                    </div>
                    <div className="text-right flex-shrink-0">
                      <p className="text-base font-bold text-gray-900 tabular-nums">{formatPrice(po.amount)}</p>
                      <p className="text-[11px] text-gray-400 mt-0.5 tabular-nums">{fmtDate(po.createdAt)}</p>
                    </div>
                  </div>
                </div>

                {/* 배송 정보 */}
                {po.packageOrderItem.buyerName && (
                  <div className="px-4 py-2 bg-gray-50 text-xs text-gray-600">
                    <span className="font-medium">배송:</span>{" "}
                    {po.packageOrderItem.buyerName} ·{" "}
                    {po.packageOrderItem.buyerPhone ? fmtPhone(po.packageOrderItem.buyerPhone) : "-"} ·{" "}
                    {po.packageOrderItem.buyerAddress}
                    {po.packageOrderItem.buyerMemo && ` (${po.packageOrderItem.buyerMemo})`}
                  </div>
                )}

                {/* 수신자 (관리자 뷰) */}
                {role === "SUPER_ADMIN" && (
                  <div className="px-4 py-2 bg-sky-50 text-xs text-sky-700">
                    수신: {po.recipient.name} ({po.recipient.email})
                  </div>
                )}

                {/* 주문 처리(최고관리자) — 같은 주문의 발주서가 함께 바뀐다 */}
                {role === "SUPER_ADMIN" && !cancelled && po.recipientType === "CREATOR" && (
                  <div className="px-4 py-3 border-t border-gray-50 flex flex-wrap items-center gap-2">
                    <span className="text-xs text-gray-500">주문 처리</span>
                    {orderStatus !== "PAID" && (
                      <Button size="sm" onClick={() => processOrder(po, "paid")} disabled={updatingId !== null}>입금 확인</Button>
                    )}
                    <Button variant="secondary" size="sm" onClick={() => processOrder(po, "cancel")} disabled={updatingId !== null}>주문 취소</Button>
                  </div>
                )}

                {/* 상태 변경 — 다음 단계 하나만 주 버튼으로 */}
                {po.status !== "COMPLETED" && !cancelled && (
                  <div className="px-4 py-3 border-t border-gray-50 flex items-center gap-2">
                    {next && (
                      <Button
                        size="sm"
                        onClick={() => updateStatus(po.id, next.status)}
                        loading={updatingId === po.id}
                        disabled={updatingId !== null && updatingId !== po.id}
                      >
                        {next.label}
                      </Button>
                    )}
                    {role === "SUPER_ADMIN" && (
                      <Button
                        variant="secondary"
                        size="sm"
                        className="ml-auto"
                        onClick={() =>
                          updateStatus(po.id, "COMPLETED", {
                            title: "강제 완료할까요?",
                            message: "배송 단계와 관계없이 완료로 바뀌며, 다시 되돌릴 수 없습니다.",
                            confirmText: "강제 완료",
                          })
                        }
                        disabled={updatingId === po.id}
                      >
                        강제 완료
                      </Button>
                    )}
                  </div>
                )}
              </div>
            );
          })}
          <Pagination currentPage={page} totalPages={totalPages} onPageChange={setPage} />
        </div>
      )}
    </div>
  );
}
