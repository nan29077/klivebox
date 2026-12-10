"use client";

import { Icon } from '@/components/shared/Icon';
import { useRouter, useSearchParams } from "next/navigation";
;
import { formatPrice } from "@/lib/utils";
import Pagination, { usePagination } from "@/components/shared/Pagination";

import type { PlatformRevenue } from "@/lib/revenue";

interface Props {
  revenue: PlatformRevenue;
  period: string;
}

const PERIOD_LABELS: Record<string, string> = {
  this_month: "이번 달",
  last_month: "저번 달",
  all: "전체",
};

export default function AdminRevenueClient({ revenue, period }: Props) {
  const router = useRouter();

  const handlePeriodChange = (p: string) => {
    router.push(`/admin/revenue?period=${p}`);
  };

  const {
    rows,
    rowsTruncated,
    orderCount,
    totalSales,
    totalSellerFee,
    totalSupplierFee,
    totalPlatformFee,
    totalMarginRevenue,
    totalPgFee,
    netRevenue,
  } = revenue;
  // 플랫폼 몫에서 나가는 커미션 (2026-11-22)
  const totalMiddleCommission = revenue.totalMiddleCommission ?? 0;
  const totalPartnerCommission = revenue.totalPartnerCommission ?? 0;
  // K 라이브 박스: 본사(공급 사업자)는 다른 사업자 — K 라이브 박스 수익과 본사 정산을 나눠 보여 준다 (2026-11-28)
  const iz = revenue.izbeau;

  const { pageItems, page, setPage, totalPages } = usePagination(rows, 20);

  return (
    <>
      {/* 헤더 */}
      <div className="flex flex-col sm:flex-row sm:items-center sm:justify-between gap-3 mb-5">
        <div>
          <h1 className="text-lg sm:text-xl font-bold text-gray-900">관리자 수익</h1>
          <p className="text-xs sm:text-sm text-gray-500">
            {iz
              ? "K 라이브 박스 수익 = 셀러 수수료 + 본사 수수료 − 카드 결제 수수료 · 파트너 추가 수수료·에이전시 수수료는 본사가 내요"
              : "주문 시점 요율 기준 · 셀러 수수료 + 공급자 수수료 + 마진 − PG 수수료 − 파트너 마진 − 총판 커미션"}
          </p>
        </div>
        {/* 기간 필터 */}
        <div className="flex items-center gap-1.5">
          {(["this_month", "last_month", "all"] as const).map((p) => (
            <button
              key={p}
              onClick={() => handlePeriodChange(p)}
              className={`px-3 py-1.5 text-xs font-semibold rounded-full border transition-colors ${
                period === p
                  ? "bg-brand-600 text-white border-brand-600 tone-on"
                  : "bg-white text-gray-600 border-gray-200 hover:border-brand-300"
              }`}
            >
              {PERIOD_LABELS[p]}
            </button>
          ))}
        </div>
      </div>

      {/* 요약 카드 */}
      <div className="grid grid-cols-1 sm:grid-cols-3 gap-4 mb-6">
        <div className="bg-white rounded-xl border border-gray-100 p-4">
          <div className="flex items-center gap-3 mb-3">
            <div className="w-9 h-9 rounded-lg bg-brand-50 flex items-center justify-center">
              <Icon name="Chart" size={18} className="text-gray-700" strokeWidth={1.5} />
            </div>
            <p className="text-sm font-medium text-gray-600">{iz ? "K 라이브 박스 순수익" : "순수익"}</p>
          </div>
          <p className="text-2xl font-bold text-gray-900" data-testid="rev-net">{formatPrice(netRevenue)}</p>
          <p className="text-[11px] text-gray-400 mt-1">{iz ? "카드 결제 수수료 차감 후" : "PG 수수료·파트너 마진·총판 커미션 차감 후"} · 주문 {orderCount}건</p>
        </div>

        <div className="bg-white rounded-xl border border-gray-100 p-4">
          <div className="flex items-center gap-3 mb-3">
            <div className="w-9 h-9 rounded-lg bg-emerald-50 flex items-center justify-center">
              <Icon name="Discount" size={18} className="text-emerald-600" strokeWidth={1.5} />
            </div>
            <p className="text-sm font-medium text-gray-600">{iz ? "K 라이브 박스 수수료 수익" : "플랫폼 수수료 수익"}</p>
          </div>
          <p className="text-2xl font-bold text-gray-900">{formatPrice(totalPlatformFee)}</p>
          <p className="text-[11px] text-gray-400 mt-1">
            {iz
              ? `셀러 ${formatPrice(totalSellerFee)} + 본사 ${formatPrice(iz.fee + iz.mall.fee)}${totalSupplierFee ? ` + 공급자 ${formatPrice(totalSupplierFee)}` : ""}`
              : `셀러 ${formatPrice(totalSellerFee)} + 공급자 ${formatPrice(totalSupplierFee)}`}
          </p>
        </div>

        {iz ? (
          <div className="bg-white rounded-xl border border-gray-100 p-4">
            <div className="flex items-center gap-3 mb-3">
              <div className="w-9 h-9 rounded-lg bg-brand-50 flex items-center justify-center">
                <Icon name="Wallet" size={18} className="text-brand-600" strokeWidth={1.5} />
              </div>
              <p className="text-sm font-medium text-gray-600">본사 정산 (K 라이브 박스 판매분)</p>
            </div>
            <p className="text-2xl font-bold text-gray-900" data-testid="rev-izbeau-settle">{formatPrice(iz.settle)}</p>
            <p className="text-[11px] text-gray-400 mt-1">공급가 − K 라이브 박스 수수료 − 파트너·에이전시 수수료</p>
          </div>
        ) : (
        <div className="bg-white rounded-xl border border-gray-100 p-4">
          <div className="flex items-center gap-3 mb-3">
            <div className="w-9 h-9 rounded-lg bg-brand-50 flex items-center justify-center">
              <Icon name="Wallet" size={18} className="text-brand-600" strokeWidth={1.5} />
            </div>
            <p className="text-sm font-medium text-gray-600">상품 마진 수익</p>
          </div>
          <p className="text-2xl font-bold text-gray-900">{formatPrice(totalMarginRevenue)}</p>
          <p className="text-[11px] text-gray-400 mt-1">adminMargin × 판매수량 합계</p>
        </div>
        )}
      </div>

      {iz ? (
        <div className="grid gap-4 lg:grid-cols-2 mb-6">
          <div className="bg-white rounded-xl border border-gray-100 p-4" data-testid="rev-sellerda">
            <h2 className="text-sm font-bold text-gray-900 mb-3">K 라이브 박스 수익 구성</h2>
            <dl className="space-y-1.5 text-[13px]">
              <div className="flex justify-between"><dt className="text-gray-500">K 라이브 박스 판매금액 (결제액)</dt><dd className="font-medium text-gray-900">{formatPrice(totalSales)}</dd></div>
              <div className="flex justify-between"><dt className="text-gray-500">셀러 수수료</dt><dd className="text-emerald-700">+ {formatPrice(totalSellerFee)}</dd></div>
              <div className="flex justify-between"><dt className="text-gray-500">본사 수수료 (K 라이브 박스 판매분)</dt><dd className="text-emerald-700">+ {formatPrice(iz.fee)}</dd></div>
              <div className="flex justify-between"><dt className="text-gray-500">본사 수수료 (K 브랜드몰 판매분, 카드 수수료 뺀 금액 기준)</dt><dd className="text-emerald-700" data-testid="rev-mall-izfee">+ {formatPrice(iz.mall.izbeauFee ?? iz.mall.fee)}</dd></div>
              {(iz.mall.rewardBySellerda ?? 0) !== 0 && <div className="flex justify-between"><dt className="text-gray-500">K 브랜드몰 셀러 적립금 (K 라이브 박스 부담)</dt><dd className="text-rose-600">− {formatPrice(iz.mall.rewardBySellerda ?? 0)}</dd></div>}
              {totalSupplierFee !== 0 && <div className="flex justify-between"><dt className="text-gray-500">공급자 수수료</dt><dd className="text-emerald-700">+ {formatPrice(totalSupplierFee)}</dd></div>}
              {totalMarginRevenue !== 0 && <div className="flex justify-between"><dt className="text-gray-500">상품 마진 수익</dt><dd className="text-brand-700">+ {formatPrice(totalMarginRevenue)}</dd></div>}
              <div className="flex justify-between"><dt className="text-gray-500">카드 결제 수수료 (주문별 적용률{revenue.estimatedPgOrders > 0 ? ` · 과거 ${revenue.estimatedPgOrders}건은 2.86% 추정` : ""}, K 라이브 박스 판매분 · K 라이브 박스 부담)</dt><dd className="text-rose-600">− {formatPrice(totalPgFee)}</dd></div>
              {totalMiddleCommission !== 0 && <div className="flex justify-between"><dt className="text-gray-500">파트너 영업 마진 (플랫폼 부담)</dt><dd className="text-rose-600">− {formatPrice(totalMiddleCommission)}</dd></div>}
              {totalPartnerCommission !== 0 && <div className="flex justify-between"><dt className="text-gray-500">총판 커미션 (플랫폼 부담)</dt><dd className="text-rose-600">− {formatPrice(totalPartnerCommission)}</dd></div>}
              <div className="flex justify-between border-t border-gray-100 pt-2 mt-2"><dt className="font-bold text-gray-900">K 라이브 박스 순수익</dt><dd className="font-bold text-blue-700">{formatPrice(netRevenue)}</dd></div>
            </dl>
            <p className="text-[11px] text-gray-400 mt-3">본사 수수료율은 수수료 설정(기본 {iz.rate}%, 카테고리별 변경 가능)에서 정해요. 파트너 직접 소싱·셀러 직접 상품에는 붙지 않아요.</p>
          </div>
          <div className="bg-white rounded-xl border border-gray-100 p-4" data-testid="rev-izbeau">
            <h2 className="text-sm font-bold text-gray-900 mb-3">본사 정산 (공급 사업자)</h2>
            <dl className="space-y-1.5 text-[13px]">
              <div className="flex justify-between"><dt className="text-gray-500">본사 공급가 (K 라이브 박스 판매분)</dt><dd className="font-medium text-gray-900">{formatPrice(iz.supply)}</dd></div>
              <div className="flex justify-between"><dt className="text-gray-500">K 라이브 박스 수수료</dt><dd className="text-rose-600">− {formatPrice(iz.fee)}</dd></div>
              <div className="flex justify-between"><dt className="text-gray-500">파트너 추가 수수료</dt><dd className="text-rose-600">− {formatPrice(iz.bonus)}</dd></div>
              <div className="flex justify-between"><dt className="text-gray-500">에이전시 수수료 ({iz.agencyBase === "SUPPLY" ? "공급가" : "판매가"} 기준)</dt><dd className="text-rose-600">− {formatPrice(iz.agencyFee)}</dd></div>
              <div className="flex justify-between border-t border-gray-100 pt-2 mt-2"><dt className="font-bold text-gray-900">본사 정산액 (K 라이브 박스 판매분)</dt><dd className="font-bold text-blue-700">{formatPrice(iz.settle)}</dd></div>
            </dl>
            <div className="mt-3 rounded-lg bg-gray-50 p-3 text-[12px]" data-testid="rev-mall">
              <p className="font-semibold text-gray-700">K 브랜드몰 판매분 ({iz.mall.orderCount}건)</p>
              <div className="mt-1 flex justify-between"><span className="text-gray-500">판매금액 (상품)</span><span className="text-gray-900">{formatPrice(iz.mall.sales)}</span></div>
              <div className="flex justify-between"><span className="text-gray-500">카드 결제 수수료 (상품분)</span><span className="text-rose-600">− {formatPrice(iz.mall.sales - (iz.mall.netBase ?? iz.mall.sales))}</span></div>
              <div className="flex justify-between border-t border-gray-200 pt-1 mt-1"><span className="text-gray-700">나누는 기준 금액</span><span className="font-medium text-gray-900" data-testid="rev-mall-base">{formatPrice(iz.mall.netBase ?? iz.mall.sales)}</span></div>
              <div className="flex justify-between"><span className="text-gray-500">K 라이브 박스 수수료 (본사 → K 라이브 박스)</span><span className="text-rose-600">− {formatPrice(iz.mall.izbeauFee ?? iz.mall.fee)}</span></div>
              <div className="flex justify-between"><span className="text-gray-500">셀러 적립금 (본사 부담)</span><span className="text-rose-600">− {formatPrice((iz.mall.reward ?? 0) - (iz.mall.rewardBySellerda ?? 0))}</span></div>
              <div className="flex justify-between"><span className="text-gray-500">에이전시 수수료 (본사 부담)</span><span className="text-rose-600">− {formatPrice(iz.mall.agencyFee)}</span></div>
              <div className="flex justify-between"><span className="text-gray-500">파트너 수수료 (본사 부담)</span><span className="text-rose-600">− {formatPrice(iz.mall.partnerFee ?? 0)}</span></div>
              <div className="flex justify-between"><span className="text-gray-500">배송비 (카드 수수료 뺀 금액)</span><span className="text-emerald-700">+ {formatPrice((iz.mall.shipping ?? 0) - ((iz.mall.cardFee ?? 0) - (iz.mall.sales - (iz.mall.netBase ?? iz.mall.sales))))}</span></div>
              <div className="flex justify-between border-t border-gray-200 pt-1 mt-1"><span className="font-semibold text-gray-800">본사 정산 (K 브랜드몰 판매분)</span><span className="font-bold text-blue-700" data-testid="rev-mall-settle">{formatPrice(iz.mall.izbeauSettle ?? 0)}</span></div>
              <p className="mt-1 text-[11px] text-gray-400">카드 결제 수수료 {iz.mall.cardRate ?? 2.86}%는 K 라이브 박스가 결제 금액에서 먼저 빼고, 남은 금액을 본사가 나눠요. 셀러 적립금 부담: {iz.mall.rewardPayer === "SELLERDA" ? "K 라이브 박스" : "본사"} (수수료 설정에서 바꿀 수 있어요)</p>
            </div>
            <p className="text-[11px] text-gray-400 mt-3">파트너·에이전시 수수료는 K 라이브 박스가 대신 지급하고 본사 정산에서 빼요. 에이전시 수수료는 달마다 에이전시 관리에서 확정해요.</p>
          </div>
        </div>
      ) : (
      <>
      {/* 수익 구성 — 결제액에서 순수익까지 */}
      <div className="bg-white rounded-xl border border-gray-100 p-4 mb-6">
        <h2 className="text-sm font-bold text-gray-900 mb-3">수익 구성</h2>
        <dl className="space-y-1.5 text-[13px]">
          <div className="flex justify-between">
            <dt className="text-gray-500">총 결제액 (GMV)</dt>
            <dd className="font-medium text-gray-900">{formatPrice(totalSales)}</dd>
          </div>
          <div className="flex justify-between">
            <dt className="text-gray-500">셀러 수수료 수익</dt>
            <dd className="text-emerald-700">+ {formatPrice(totalSellerFee)}</dd>
          </div>
          <div className="flex justify-between">
            <dt className="text-gray-500">공급자(브랜드·파트너) 수수료 수익</dt>
            <dd className="text-emerald-700">+ {formatPrice(totalSupplierFee)}</dd>
          </div>
          <div className="flex justify-between">
            <dt className="text-gray-500">상품 마진 수익</dt>
            <dd className="text-brand-700">+ {formatPrice(totalMarginRevenue)}</dd>
          </div>
          <div className="flex justify-between">
            <dt className="text-gray-500">PG 수수료 (주문별 적용률{revenue.estimatedPgOrders > 0 ? ` · 과거 ${revenue.estimatedPgOrders}건은 2.86% 추정` : ""}, 실비용)</dt>
            <dd className="text-rose-600">− {formatPrice(totalPgFee)}</dd>
          </div>
          <div className="flex justify-between">
            <dt className="text-gray-500">파트너 영업 마진 (플랫폼 부담)</dt>
            <dd className="text-rose-600">− {formatPrice(totalMiddleCommission)}</dd>
          </div>
          <div className="flex justify-between">
            <dt className="text-gray-500">총판 커미션 (플랫폼 부담)</dt>
            <dd className="text-rose-600">− {formatPrice(totalPartnerCommission)}</dd>
          </div>
          <div className="flex justify-between border-t border-gray-100 pt-2 mt-2">
            <dt className="font-bold text-gray-900">순수익</dt>
            <dd className="font-bold text-blue-700">{formatPrice(netRevenue)}</dd>
          </div>
        </dl>
        <p className="text-[11px] text-gray-400 mt-3">
          수수료는 주문 시점에 고정된 요율로 계산됩니다. 이후 요율을 바꿔도 과거 수치는 변하지 않습니다.
        </p>
      </div>
      </>
      )}

      {/* 주문별 내역 테이블 */}
      <div className="bg-white rounded-xl border border-gray-100 overflow-hidden">
        <div className="px-4 py-3 border-b border-gray-100 flex items-center gap-2">
          <Icon name="Receipt" size={15} className="text-gray-400" strokeWidth={1.5} />
          <h2 className="text-sm font-bold text-gray-900">
            주문별 수익 내역 ({orderCount}건)
          </h2>
          {rowsTruncated && (
            <span className="text-[11px] text-brand-600">
              목록은 최근 {rows.length}건만 표시 (합계는 전체 {orderCount}건 기준)
            </span>
          )}
        </div>

        {rows.length === 0 ? (
          <div className="text-center py-12 text-gray-400">
            <Icon name="Cart" size={36} className="mx-auto mb-2 opacity-30" strokeWidth={1.5} />
            <p className="text-sm">해당 기간에 완료된 주문이 없습니다.</p>
          </div>
        ) : (
          <>
          {/* 모바일(md 미만): 카드 리스트 */}
          <div className="md:hidden">
            <div className="divide-y divide-gray-100">
              {pageItems.map((row) => (
                <div key={row.orderId} className="px-4 py-3">
                  <div className="flex items-start justify-between gap-2 mb-1.5">
                    <div className="min-w-0">
                      <p className="text-[13px] font-semibold text-gray-900 truncate">{row.sellerName}</p>
                      <p className="text-[11px] text-gray-400 font-mono truncate">{row.orderNumber}</p>
                    </div>
                    <p className="text-[11px] text-gray-400 flex-shrink-0 whitespace-nowrap">
                      {new Date(row.createdAt).toLocaleDateString("ko-KR", { month: "2-digit", day: "2-digit", hour: "2-digit", minute: "2-digit" })}
                    </p>
                  </div>
                  <div className="flex items-center justify-between gap-2 py-1.5 border-t border-gray-50">
                    <span className="text-[11px] text-gray-400">판매금액</span>
                    <span className="text-[12px] font-medium text-gray-900">{formatPrice(row.finalAmount)}</span>
                  </div>
                  <div className="grid grid-cols-3 gap-1.5 text-center">
                    <div className="bg-emerald-50 rounded-lg py-1.5 px-1">
                      <p className="text-[10px] text-emerald-600/70 mb-0.5">{iz ? "K 라이브 박스 수수료" : "플랫폼 수수료"}</p>
                      <p className="text-[12px] font-semibold text-emerald-700">{formatPrice(row.platformFee)}</p>
                    </div>
                    {iz ? (
                      <div className="bg-brand-50 rounded-lg py-1.5 px-1">
                        <p className="text-[10px] text-brand-600/70 mb-0.5">본사 정산</p>
                        <p className="text-[12px] font-semibold text-brand-700">{row.izbeauSupply ? formatPrice(row.izbeauSettle ?? 0) : "—"}</p>
                      </div>
                    ) : (
                    <div className="bg-brand-50 rounded-lg py-1.5 px-1">
                      <p className="text-[10px] text-brand-600/70 mb-0.5">마진 수익</p>
                      <p className="text-[12px] font-semibold text-brand-700">
                        {row.marginRevenue > 0 ? formatPrice(row.marginRevenue) : "—"}
                      </p>
                    </div>
                    )}
                    {iz ? (
                      <div className="bg-blue-50 rounded-lg py-1.5 px-1">
                        <p className="text-[10px] text-blue-600/70 mb-0.5">파트너·에이전시</p>
                        <p className="text-[12px] font-bold text-blue-700">{(row.izbeauBonus ?? 0) + (row.agencyFee ?? 0) ? formatPrice((row.izbeauBonus ?? 0) + (row.agencyFee ?? 0)) : "—"}</p>
                      </div>
                    ) : (
                    <div className="bg-blue-50 rounded-lg py-1.5 px-1">
                      <p className="text-[10px] text-blue-600/70 mb-0.5">합계</p>
                      <p className="text-[12px] font-bold text-blue-700">{formatPrice(row.platformFee + row.marginRevenue)}</p>
                    </div>
                    )}
                  </div>
                </div>
              ))}
            </div>
            {/* 모바일 합계 */}
            <div className="border-t-2 border-gray-200 bg-gray-50 px-4 py-3">
              <p className="text-[12px] font-bold text-gray-700 mb-2">합계 (전체 {orderCount}건)</p>
              <div className="space-y-1 text-[12px]">
                <div className="flex justify-between"><span className="text-gray-500">판매금액</span><span className="font-bold text-gray-900">{formatPrice(totalSales)}</span></div>
                {iz ? (
                  <>
                    <div className="flex justify-between"><span className="text-gray-500">K 라이브 박스 수수료 (K 라이브 박스 판매분)</span><span className="font-bold text-emerald-700">{formatPrice(totalSellerFee + totalSupplierFee + iz.fee)}</span></div>
                    <div className="flex justify-between"><span className="text-gray-500">본사 정산</span><span className="font-bold text-brand-700">{formatPrice(iz.settle)}</span></div>
                    <div className="flex justify-between"><span className="text-gray-500">파트너·에이전시 (본사 부담)</span><span className="font-bold text-blue-700">{formatPrice(iz.bonus + iz.agencyFee)}</span></div>
                  </>
                ) : (
                  <>
                <div className="flex justify-between"><span className="text-gray-500">플랫폼 수수료</span><span className="font-bold text-emerald-700">{formatPrice(totalPlatformFee)}</span></div>
                <div className="flex justify-between"><span className="text-gray-500">마진 수익</span><span className="font-bold text-brand-700">{formatPrice(totalMarginRevenue)}</span></div>
                <div className="flex justify-between border-t border-gray-200 pt-1 mt-1"><span className="text-gray-600 font-semibold">합계</span><span className="font-bold text-blue-700">{formatPrice(totalPlatformFee + totalMarginRevenue)}</span></div>
                  </>
                )}
              </div>
            </div>
            <Pagination currentPage={page} totalPages={totalPages} onPageChange={setPage} />
          </div>

          {/* PC(md 이상): 표 */}
          <div className="hidden md:block overflow-x-auto">
            <table className="w-full text-sm">
              <thead>
                <tr className="border-b border-gray-100 bg-gray-50/50">
                  <th className="text-left px-4 py-2.5 text-[11px] font-semibold text-gray-500 whitespace-nowrap">주문번호</th>
                  <th className="text-left px-4 py-2.5 text-[11px] font-semibold text-gray-500 whitespace-nowrap">셀러</th>
                  <th className="text-left px-4 py-2.5 text-[11px] font-semibold text-gray-500 whitespace-nowrap">주문일</th>
                  <th className="text-right px-4 py-2.5 text-[11px] font-semibold text-gray-500 whitespace-nowrap">판매금액</th>
                  <th className="text-right px-4 py-2.5 text-[11px] font-semibold text-gray-500 whitespace-nowrap">{iz ? "K 라이브 박스 수수료" : "플랫폼 수수료"}</th>
                  <th className="text-right px-4 py-2.5 text-[11px] font-semibold text-gray-500 whitespace-nowrap">{iz ? "본사 정산" : "마진 수익"}</th>
                  <th className="text-right px-4 py-2.5 text-[11px] font-semibold text-gray-500 whitespace-nowrap">{iz ? "파트너·에이전시 (본사 부담)" : "합계"}</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-gray-50">
                {pageItems.map((row) => (
                  <tr key={row.orderId} className="hover:bg-gray-50/50 transition-colors">
                    <td className="px-4 py-2.5 text-[12px] text-gray-500 font-mono whitespace-nowrap">
                      {row.orderNumber}
                    </td>
                    <td className="px-4 py-2.5 text-[12px] text-gray-700 whitespace-nowrap">
                      {row.sellerName}
                    </td>
                    <td className="px-4 py-2.5 text-[12px] text-gray-400 whitespace-nowrap">
                      {new Date(row.createdAt).toLocaleDateString("ko-KR", {
                        month: "2-digit",
                        day: "2-digit",
                        hour: "2-digit",
                        minute: "2-digit",
                      })}
                    </td>
                    <td className="px-4 py-2.5 text-[12px] text-gray-900 text-right whitespace-nowrap font-medium">
                      {formatPrice(row.finalAmount)}
                    </td>
                    <td className="px-4 py-2.5 text-[12px] text-emerald-700 text-right whitespace-nowrap">
                      {formatPrice(row.platformFee)}
                    </td>
                    <td className="px-4 py-2.5 text-[12px] text-brand-700 text-right whitespace-nowrap">
                      {iz ? (row.izbeauSupply ? formatPrice(row.izbeauSettle ?? 0) : <span className="text-gray-300">—</span>) : row.marginRevenue > 0 ? formatPrice(row.marginRevenue) : (
                        <span className="text-gray-300">—</span>
                      )}
                    </td>
                    <td className="px-4 py-2.5 text-[12px] text-blue-700 text-right whitespace-nowrap font-bold">
                      {iz ? ((row.izbeauBonus ?? 0) + (row.agencyFee ?? 0) ? formatPrice((row.izbeauBonus ?? 0) + (row.agencyFee ?? 0)) : <span className="text-gray-300 font-normal">—</span>) : formatPrice(row.platformFee + row.marginRevenue)}
                    </td>
                  </tr>
                ))}
              </tbody>
              <tfoot>
                <tr className="border-t-2 border-gray-200 bg-gray-50">
                  <td colSpan={3} className="px-4 py-3 text-[12px] font-bold text-gray-700">
                    합계 (전체 {orderCount}건)
                  </td>
                  <td className="px-4 py-3 text-[12px] font-bold text-gray-900 text-right">
                    {formatPrice(totalSales)}
                  </td>
                  <td className="px-4 py-3 text-[12px] font-bold text-emerald-700 text-right">
                    {formatPrice(iz ? totalSellerFee + totalSupplierFee + iz.fee : totalPlatformFee)}
                  </td>
                  <td className="px-4 py-3 text-[12px] font-bold text-brand-700 text-right">
                    {formatPrice(iz ? iz.settle : totalMarginRevenue)}
                  </td>
                  <td className="px-4 py-3 text-[12px] font-bold text-blue-700 text-right">
                    {formatPrice(iz ? iz.bonus + iz.agencyFee : totalPlatformFee + totalMarginRevenue)}
                  </td>
                </tr>
              </tfoot>
            </table>
            <Pagination currentPage={page} totalPages={totalPages} onPageChange={setPage} />
          </div>
          </>
        )}
      </div>
    </>
  );
}
