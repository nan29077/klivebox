"use client";

import NoImagePlaceholder from "@/components/shared/NoImagePlaceholder";
import { Icon } from '@/components/shared/Icon';
import { useState } from "react";
import { useRouter } from "next/navigation";
import {Loader2, Building2} from 'lucide-react';
import { useAppDialog } from "@/components/shared/AppDialog";
import Pagination, { usePagination } from "@/components/shared/Pagination";

type NodeProduct = {
  id: string;
  name: string;
  thumbnail: string | null;
  brandName: string | null;
  middleAdminName: string | null;
  viaMiddleAdmin: boolean;
  categoryName: string | null;
  supplyPrice: number | null;
  basePrice: number;
  middleAdminMargin: number | null;
  nodeMargin: number | null;
  nodeMarginType: string | null;
  nodeApprovedAt: string | null;
  createdAt: string;
};

const won = (n: number | null | undefined) =>
  n == null ? "-" : `${Math.round(n).toLocaleString("ko-KR")}원`;

export default function NodeProductsClient({
  initialPending,
  initialApproved,
}: {
  initialPending: NodeProduct[];
  initialApproved: NodeProduct[];
}) {
  const router = useRouter();
  const { appAlert, appConfirm } = useAppDialog();
  const [pending, setPending] = useState<NodeProduct[]>(initialPending);
  const [approved, setApproved] = useState<NodeProduct[]>(initialApproved);

  const [busyId, setBusyId] = useState<string | null>(null);

  const {
    pageItems: pendingItems,
    page: pendingPage,
    setPage: setPendingPage,
    totalPages: pendingTotalPages,
  } = usePagination(pending, 20);
  const {
    pageItems: approvedItems,
    page: approvedPage,
    setPage: setApprovedPage,
    totalPages: approvedTotalPages,
  } = usePagination(approved, 20);

  // 총판 단계는 '검토 후 최종 등록'만 한다 (2026-11-22).
  // 상품별 총판 마진은 판매가·정산에 쓰이지 않아 입력을 없앴다 — 총판 수익은 수익률(%) 자동 정산으로 지급된다.
  async function finalizeProduct(p: NodeProduct) {
    const ok = await appConfirm(
      `"${p.name}" 상품을 검토 완료로 최종 등록할까요?\n최종 등록 후 최고관리자 승인 단계로 넘어갑니다.`,
    );
    if (!ok) return;

    setBusyId(p.id);
    try {
      const res = await fetch("/api/node/products", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ productId: p.id, finalize: true }),
      });
      const data = await res.json().catch(() => ({}));
      if (!res.ok) {
        await appAlert(data.error || "처리에 실패했습니다.");
        return;
      }
      // 대기 목록 → 최종 등록 완료 목록으로 이동
      setPending((prev) => prev.filter((x) => x.id !== p.id));
      setApproved((prev) => [
        { ...p, nodeApprovedAt: data.product?.nodeApprovedAt || new Date().toISOString() },
        ...prev,
      ]);
      router.refresh();
    } catch {
      await appAlert("처리 중 오류가 발생했습니다.");
    } finally {
      setBusyId(null);
    }
  }

  return (
    <div className="space-y-6">
      <div className="rounded-xl border border-gray-100 bg-gray-50/70 px-4 py-3 text-[12px] text-gray-600 leading-relaxed">
        <b className="text-gray-800">총판 수익 안내</b> · 상품별 마진은 입력하지 않습니다. 총판 수익은 배정된 하위 주문의
        실결제금액 × 수익률(%)로 자동 적립되며, <b>정산 관리</b>에서 확인할 수 있습니다. 여기서는 상품을 검토한 뒤 최종 등록만 하면 됩니다.
      </div>

      {/* 검토 대기 */}
      <section>
        <div className="flex items-center gap-2 mb-3">
          <Icon name="Clock" size={16} strokeWidth={1.75} className="text-brand-500" />
          <h2 className="text-sm font-bold text-gray-700">검토 대기 ({pending.length})</h2>
        </div>

        {pending.length === 0 ? (
          <div className="bg-white rounded-xl border border-gray-100 p-8 text-center">
            <Icon name="Package" size={22} strokeWidth={1.5} className="text-gray-300 mx-auto mb-2" />
            <p className="text-sm text-gray-400">총판으로 들어온 대기 상품이 없습니다.</p>
          </div>
        ) : (
          <div className="space-y-3">
            {pendingItems.map((p) => {
              const busy = busyId === p.id;
              return (
                <div key={p.id} className="bg-white rounded-xl border border-gray-100 p-4">
                  <div className="flex items-start gap-3">
                    {p.thumbnail ? (
                      // eslint-disable-next-line @next/next/no-img-element
                      <img src={p.thumbnail} alt={p.name} className="w-14 h-14 rounded-lg object-cover flex-shrink-0" />
                    ) : (
                      <NoImagePlaceholder className="w-14 h-14 rounded-lg flex-shrink-0" />
                    )}
                    <div className="flex-1 min-w-0">
                      <p className="text-sm font-semibold text-gray-900 truncate">{p.name}</p>
                      <div className="flex flex-wrap items-center gap-1.5 mt-1">
                        <span className="inline-flex items-center gap-1 text-[11px] text-gray-500 bg-gray-50 rounded px-1.5 py-0.5">
                          {p.viaMiddleAdmin ? <Building2 size={11} strokeWidth={1.75} /> : <Icon name="Store" size={11} strokeWidth={1.75} />}
                          {p.viaMiddleAdmin
                            ? `파트너${p.middleAdminName ? ` · ${p.middleAdminName}` : ""}`
                            : "브랜드 단독"}
                        </span>
                        {p.brandName && (
                          <span className="text-[11px] text-gray-400">{p.brandName}</span>
                        )}
                        {p.categoryName && (
                          <span className="text-[11px] text-gray-300">· {p.categoryName}</span>
                        )}
                      </div>
                    </div>
                  </div>

                  {/* 가격 정보 */}
                  <div className="grid grid-cols-3 gap-2 mt-3 text-center">
                    <div className="rounded-lg bg-gray-50 py-2">
                      <p className="text-[10px] text-gray-400">공급가</p>
                      <p className="text-[13px] font-semibold text-gray-700">{won(p.supplyPrice)}</p>
                    </div>
                    <div className="rounded-lg bg-gray-50 py-2">
                      <p className="text-[10px] text-gray-400">파트너 마진</p>
                      <p className="text-[13px] font-semibold text-gray-700">{won(p.middleAdminMargin)}</p>
                    </div>
                    <div className="rounded-lg bg-gray-50 py-2">
                      <p className="text-[10px] text-gray-400">현재 판매가</p>
                      <p className="text-[13px] font-semibold text-gray-700">{won(p.basePrice)}</p>
                    </div>
                  </div>

                  {/* 액션 */}
                  <div className="flex items-center justify-end gap-2 mt-3">
                    <button
                      type="button"
                      onClick={() => finalizeProduct(p)}
                      disabled={busy}
                      className="inline-flex items-center gap-1.5 text-[13px] font-medium bg-gray-900 text-white px-3 py-1.5 rounded-lg hover:bg-gray-800 disabled:opacity-60 transition-colors"
                    >
                      {busy ? <Loader2 size={14} className="animate-spin" /> : <Icon name="Share" size={14} strokeWidth={1.75} />}
                      검토 완료 · 최종 등록
                    </button>
                  </div>
                </div>
              );
            })}
            <Pagination currentPage={pendingPage} totalPages={pendingTotalPages} onPageChange={setPendingPage} />
          </div>
        )}
      </section>

      {/* 최종 등록 완료 (최고관리자 승인 대기) */}
      <section>
        <div className="flex items-center gap-2 mb-3">
          <Icon name="Check" size={16} strokeWidth={1.75} className="text-emerald-500" />
          <h2 className="text-sm font-bold text-gray-700">최종 등록 완료 · 최고관리자 승인 대기 ({approved.length})</h2>
        </div>
        {approved.length === 0 ? (
          <div className="bg-white rounded-xl border border-gray-100 p-6 text-center">
            <p className="text-sm text-gray-400">최종 등록한 상품이 없습니다.</p>
          </div>
        ) : (
          <div className="space-y-2">
            {approvedItems.map((p) => (
              <div key={p.id} className="bg-white rounded-xl border border-gray-100 p-3 flex items-center gap-3">
                {p.thumbnail ? (
                  // eslint-disable-next-line @next/next/no-img-element
                  <img src={p.thumbnail} alt={p.name} className="w-11 h-11 rounded-lg object-cover flex-shrink-0" />
                ) : (
                  <NoImagePlaceholder className="w-11 h-11 rounded-lg flex-shrink-0" />
                )}
                <div className="flex-1 min-w-0">
                  <p className="text-sm font-semibold text-gray-900 truncate">{p.name}</p>
                  <p className="text-[11px] text-gray-400">
                    {p.brandName ? `${p.brandName} · ` : ""}판매가 {won(p.basePrice)}
                  </p>
                </div>
                <span className="inline-flex items-center gap-1 text-[11px] font-medium text-emerald-600 bg-emerald-50 rounded-full px-2.5 py-1">
                  <Icon name="Check" size={12} strokeWidth={1.75} /> 등록 완료
                </span>
              </div>
            ))}
            <Pagination currentPage={approvedPage} totalPages={approvedTotalPages} onPageChange={setApprovedPage} />
          </div>
        )}
      </section>
    </div>
  );
}
