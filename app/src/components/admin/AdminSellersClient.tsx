"use client";

import { Icon } from '@/components/shared/Icon';
import { useState, useMemo } from "react";
import { useRouter } from "next/navigation";
import {X, Loader2, Minus, Plus} from 'lucide-react';
import SafeImage from "@/components/shared/SafeImage";
import { pickSellerAvatar, shouldUseAvatar } from "@/lib/defaults";
import ApproveSellerButton from "@/components/shared/ApproveSellerButton";
import RejectSellerButton from "@/components/shared/RejectSellerButton";
import RecommendSellerButton from "@/components/shared/RecommendSellerButton";
import SelfStreamToggleButton from "@/components/admin/SelfStreamToggleButton";
import { useAppDialog } from "@/components/shared/AppDialog";
import { useAdminImpersonation } from "@/components/admin/useAdminImpersonation";
import { phoneMatches } from "@/lib/userSearch";
import { withVatRate } from "@/lib/utils";
import { PARTNER_ENABLED } from "@/lib/accountLabels";
import Pagination, { usePagination } from "@/components/shared/Pagination";
import SellerChannelTotals from "@/components/admin/SellerChannelTotals";

export interface Seller {
  id: string; userId: string; shopName: string; shopLogo: string | null;
  userName: string; userEmail: string; userImage: string | null;
  userPhone?: string | null; userCreatedAt?: string;
  isApproved: boolean; isRecommended: boolean; totalFans: number;
  selfStreamEnabled?: boolean; // 자체 송출(IVS) 유료 플랜
  followersCount: number; shopProductsCount: number; ordersCount: number;
  commissionRate: number | null;
  middleAdminId: string | null; middleAdminName: string | null; middleAdminMarginRate: number;
  mentorId: string | null; mentorName: string | null;
  createdAt: string;
  /** 셀러 정산 화면의 "출금 가능 금액"과 같은 값 (수기 조정 포함, 지급완료·진행 중 출금 차감) */
  settlementAvailable: number;
  /** 정산일 미도래 금액 */
  settlementScheduled: number;
  /** 결제취소 진행 중(승인 전) 금액 — 승인되면 사라진다 */
  settlementCancelPending?: number;
  /** 이미 출금한 주문의 취소로 생긴 초과 지급분 — 다음 정산 확정액에서 먼저 차감된다 */
  settlementDeficit?: number;
  /** 계좌이체 주문서로 셀러가 자기 계좌에 직접 받은 금액 — 정산 대상 아님 */
  accountDepositTotal?: number;
  accountDepositCount?: number;
  /** 평생번호 관련 */
  moCode?: string | null;
  moNumber?: string | null;
  moEnabled?: boolean;
  /** 고정 앞번호 "1588-1234" (서버 설정값) */
  moRepDisplay?: string;
  /** 2026-11-26 K 라이브 박스: 가입처(K 라이브 박스=라이브 셀러, K 브랜드몰=인플루언서 셀러) · K 라이브 박스 이용 승인 · 에이전시 — 관리자 화면에서만 */
  origin?: "KLIVEBOX" | "BRANDMALL";
  kliveboxEnabled?: boolean;
  agencyName?: string | null;
  registeredByAgency?: boolean;
}

interface MiddleAdminOption {
  id: string;
  name: string;
}

const won = (n: number) => Math.round(n).toLocaleString("ko-KR") + "원";

function ImpersonateButton({ userId, shopName }: { userId: string; shopName: string }) {
  const { start, pendingUserId } = useAdminImpersonation();
  const loading = pendingUserId === userId;

  return (
    <button
      onClick={() => { void start(userId, shopName); }}
      disabled={loading}
      title="임시 로그인"
      className="flex items-center gap-1 text-xs px-2 py-1.5 rounded-lg bg-brand-50 text-brand-700 hover:bg-brand-100 disabled:opacity-50 transition-colors"
    >
      {loading ? <Loader2 size={12} className="animate-spin" /> : <Icon name="Login" size={12} />}
      임시 로그인
    </button>
  );
}

export default function AdminSellersClient({
  sellers,
  middleAdmins,
  title = "라이브 셀러 관리",
  hideHeader = false,
}: {
  sellers: Seller[];
  middleAdmins: MiddleAdminOption[];
  /** 화면 제목(기본: 라이브 셀러 관리) */
  title?: string;
  /** 위쪽 제목·인원 줄을 숨긴다(상위 화면이 탭·요약을 그릴 때) */
  hideHeader?: boolean;
}) {
  const router = useRouter();
  const { appConfirm, appAlert } = useAppDialog();
  const [searchQuery, setSearchQuery] = useState("");
  const [expandedSeller, setExpandedSeller] = useState<string | null>(null);
  const [detailSeller, setDetailSeller] = useState<Seller | null>(null);

  // 평생번호 모달 상태
  const [moTarget, setMoTarget] = useState<Seller | null>(null);
  const [moInput, setMoInput] = useState("");
  const [moLoading, setMoLoading] = useState(false);

  const openMoModal = (seller: Seller) => {
    setMoTarget(seller);
    setMoInput(seller.moCode ?? "");
  };
  const closeMoModal = () => { setMoTarget(null); setMoInput(""); };

  const handleMoSave = async (auto?: boolean) => {
    if (!moTarget) return;
    setMoLoading(true);
    try {
      const body = auto
        ? { sellerId: moTarget.id, auto: true }
        : { sellerId: moTarget.id, moCode: moInput.trim() === "" ? null : moInput.trim() };
      const res = await fetch("/api/admin/mo-numbers", {
        method: "PATCH",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify(body),
      });
      const data = await res.json().catch(() => ({}));
      if (res.ok) {
        closeMoModal();
        appAlert({ message: data.moNumber ? `평생번호 ${data.moNumber} 배정 완료` : "평생번호 해제 완료", type: "success" });
        router.refresh();
      } else {
        appAlert({ message: data.error || "배정 실패", type: "warning" });
      }
    } catch {
      appAlert({ message: "오류가 발생했습니다.", type: "warning" });
    } finally {
      setMoLoading(false);
    }
  };

  // +/- 조정 모달 상태
  const [adjustTarget, setAdjustTarget] = useState<{ seller: Seller; mode: "add" | "sub" } | null>(null);
  const [adjustAmount, setAdjustAmount] = useState("");
  const [adjustReason, setAdjustReason] = useState("");
  const [adjustTotpCode, setAdjustTotpCode] = useState("");
  const [adjustStep, setAdjustStep] = useState<1 | 2>(1);
  const [adjustLoading, setAdjustLoading] = useState(false);

  const filtered = useMemo(() => {
    if (!searchQuery.trim()) return sellers;
    const q = searchQuery.trim().toLowerCase();
    return sellers.filter(
      (s) =>
        (s.shopName || "").toLowerCase().includes(q) ||
        (s.userName || "").toLowerCase().includes(q) ||
        (s.userEmail || "").toLowerCase().includes(q) ||
        phoneMatches(s.userPhone, searchQuery)
    );
  }, [sellers, searchQuery]);

  const pending = useMemo(() => sellers.filter((s) => !s.isApproved), [sellers]);
  const { pageItems, page, setPage, totalPages } = usePagination(filtered, 20);

  const openAdjust = (seller: Seller, mode: "add" | "sub") => {
    setAdjustTarget({ seller, mode });
    setAdjustAmount("");
    setAdjustReason("");
    setAdjustTotpCode("");
    setAdjustStep(1);
  };
  const closeAdjust = () => {
    setAdjustTarget(null);
    setAdjustAmount("");
    setAdjustReason("");
    setAdjustTotpCode("");
    setAdjustStep(1);
  };

  const handleAdjustNext = () => {
    if (!adjustTarget) return;
    const num = parseInt(adjustAmount.replace(/,/g, ""), 10);
    if (!Number.isFinite(num) || num <= 0) {
      appAlert({ message: "올바른 금액을 입력해주세요.", type: "warning" });
      return;
    }
    if (!adjustReason.trim()) {
      appAlert({ message: "조정 사유를 입력해주세요.", type: "warning" });
      return;
    }
    setAdjustStep(2);
  };

  const handleAdjustSubmit = async () => {
    if (!adjustTarget) return;
    const num = parseInt(adjustAmount.replace(/,/g, ""), 10);
    const finalAmount = adjustTarget.mode === "sub" ? -num : num;
    const label = adjustTarget.mode === "add" ? "추가" : "차감";

    setAdjustLoading(true);
    try {
      const res = await fetch("/api/admin/balance-adjustment", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          recipientType: "SELLER",
          userId: adjustTarget.seller.userId,
          amount: finalAmount,
          reason: adjustReason.trim(),
          totpCode: adjustTotpCode.trim(),
        }),
      });
      if (res.ok) {
        closeAdjust();
        appAlert({ message: `정산 가능 금액이 ${label}되었습니다.`, type: "success" });
        router.refresh();
      } else {
        const data = await res.json().catch(() => ({}));
        if (data.totpFailed) {
          appAlert({ message: data.error || "OTP 인증에 실패했습니다.", type: "warning" });
          setAdjustTotpCode("");
        } else {
          appAlert({ message: data.error || "조정에 실패했습니다.", type: "warning" });
        }
      }
    } catch {
      appAlert({ message: "조정 중 오류가 발생했습니다.", type: "warning" });
    } finally {
      setAdjustLoading(false);
    }
  };

  return (
    <>
      {!hideHeader && (
        <div className="mb-5">
          <h1 className="text-lg sm:text-xl font-bold text-gray-900">{title}</h1>
          <p className="text-xs sm:text-sm text-gray-500">
            총 {sellers.length}명 · 승인 대기 {pending.length}명
          </p>
        </div>
      )}

      {pending.length > 0 && (
        <div className="mb-5 rounded-xl border border-brand-200 bg-brand-50/60 p-3 sm:p-4">
          <div className="flex items-center gap-1.5 mb-3">
            <Icon name="Clock" size={15} className="text-brand-600" />
            <h2 className="text-sm font-bold text-gray-900">라이브 셀러 입점 신청</h2>
            <span className="text-[10px] font-bold bg-yellow-500 text-white px-1.5 py-0.5 rounded-full">{pending.length}</span>
          </div>
          <div className="space-y-2">
            {pending.map((seller) => (
              <div key={seller.id} className="flex items-center gap-2.5 bg-white rounded-lg border border-gray-100 p-2.5 sm:p-3">
                <div className="w-9 h-9 sm:w-10 sm:h-10 rounded-full bg-gray-100 overflow-hidden flex-shrink-0">
                  <SafeImage src={seller.userImage || seller.shopLogo || (shouldUseAvatar(seller.userName, seller.shopName) ? pickSellerAvatar(seller.userId) : undefined)} alt={seller.shopName} width={40} height={40} fallbackText={seller.shopName.charAt(0)} />
                </div>
                <div className="flex-1 min-w-0">
                  <p className="text-[13px] font-bold text-gray-900 truncate">{seller.shopName}</p>
                  <p className="text-[11px] font-semibold text-gray-700 truncate">{seller.userName || "이름 미등록"}</p>
                  <p className="text-[10px] text-gray-400 truncate">{seller.userEmail}</p>
                </div>
                <div className="flex flex-wrap items-center justify-end gap-1.5 flex-shrink-0">
                  <ApproveSellerButton sellerId={seller.id} />
                  <RejectSellerButton sellerId={seller.id} sellerName={seller.shopName} />
                </div>
              </div>
            ))}
          </div>
        </div>
      )}

      <div className="flex items-center gap-2 mb-4">
        <div className="relative flex-1">
          <Icon name="Search" size={14} className="absolute left-3 top-1/2 -translate-y-1/2 text-gray-400" />
          <input type="text" value={searchQuery} onChange={(e) => setSearchQuery(e.target.value)}
            placeholder="라이브 셀러명, 이름, 이메일, 전화번호 검색..."
            className="w-full pl-9 pr-8 py-2 text-sm border border-gray-200 rounded-lg focus:outline-none focus:ring-2 focus:ring-brand-500 bg-white" />
          {searchQuery && <button onClick={() => setSearchQuery("")} className="absolute right-2.5 top-1/2 -translate-y-1/2 text-gray-400 hover:text-gray-600"><X size={14} /></button>}
        </div>
      </div>

      <div className="space-y-3">
        {filtered.length === 0 ? (
          <div className="text-center py-12 text-gray-400 bg-white rounded-xl border border-gray-100">
            <p className="text-sm">{searchQuery ? "검색 결과가 없습니다." : "등록된 라이브 셀러가 없습니다."}</p>
          </div>
        ) : pageItems.map((seller) => (
          <div key={seller.id} className="bg-white rounded-xl border border-gray-100 p-3 sm:p-4">
            <div className="flex flex-wrap items-start sm:items-center gap-2.5 sm:gap-3 mb-3">
              <div className="w-10 h-10 sm:w-12 sm:h-12 rounded-full bg-gray-100 overflow-hidden flex-shrink-0">
                <SafeImage src={seller.userImage || seller.shopLogo || (shouldUseAvatar(seller.userName, seller.shopName) ? pickSellerAvatar(seller.userId) : undefined)} alt={seller.shopName} width={48} height={48} fallbackText={seller.shopName.charAt(0)} />
              </div>
              <div className="flex-1 min-w-0">
                <div className="flex items-center gap-1.5 flex-wrap">
                  <p className="text-[13px] sm:text-sm font-bold text-gray-900 truncate">{seller.shopName}</p>
                  <span className={`text-[9px] sm:text-[10px] font-medium px-1.5 sm:px-2 py-0.5 rounded-full flex-shrink-0 ${seller.isApproved ? "bg-green-50 text-green-600" : "bg-brand-50 text-brand-600"}`}>
                    {seller.isApproved ? "승인됨" : "대기중"}
                  </span>
                  {/* 2026-11-26 K 라이브 박스: 가입처·K 라이브 박스 이용 승인·소속 파트너·에이전시 (관리자 화면에서만) */}
                  {seller.origin && (
                    <span className={`text-[9px] sm:text-[10px] font-semibold px-1.5 py-0.5 rounded-full flex-shrink-0 ${seller.origin === "BRANDMALL" ? "bg-pink-50 text-pink-700" : "bg-sky-50 text-sky-700"}`} data-testid="seller-origin">
                      {seller.origin === "BRANDMALL" ? "K 브랜드몰 가입" : "K 라이브 박스 가입"}
                    </span>
                  )}
                  {seller.origin === "BRANDMALL" && (
                    <span className={`text-[9px] sm:text-[10px] font-medium px-1.5 py-0.5 rounded-full flex-shrink-0 ${seller.kliveboxEnabled ? "bg-emerald-50 text-emerald-700" : "bg-gray-100 text-gray-500"}`}>
                      {seller.kliveboxEnabled ? "K 라이브 박스 이용 승인" : "K 라이브 박스 승인 전"}
                    </span>
                  )}
                  {seller.middleAdminName && (
                    <span className="text-[9px] sm:text-[10px] font-medium px-1.5 py-0.5 rounded-full flex-shrink-0 bg-violet-50 text-violet-700" data-testid="seller-partner">
                      파트너: {seller.middleAdminName}
                    </span>
                  )}
                  {/* 2026-12-04 K 라이브 박스: 파트너·에이전시가 없으면 K 라이브 박스(본사) 직속 — 마이페이지 입점 신청 셀러 포함 */}
                  {PARTNER_ENABLED && !seller.middleAdminName && !seller.agencyName && (
                    <span className="text-[9px] sm:text-[10px] font-medium px-1.5 py-0.5 rounded-full flex-shrink-0 bg-blue-50 text-[#0050c8]" data-testid="seller-direct">
                      K 라이브 박스 직속
                    </span>
                  )}
                  {seller.agencyName && (
                    <span className="text-[9px] sm:text-[10px] font-medium px-1.5 py-0.5 rounded-full flex-shrink-0 bg-amber-50 text-amber-700" data-testid="seller-agency">
                      {seller.registeredByAgency ? "에이전시 등록: " : "에이전시: "}{seller.agencyName}
                    </span>
                  )}
                  {seller.mentorId && seller.mentorName ? (
                    <span className="text-[9px] sm:text-[10px] font-medium px-1.5 py-0.5 rounded-full flex-shrink-0 bg-blue-50 text-blue-600">
                      멘토: {seller.mentorName}
                    </span>
                  ) : (
                    <span className="text-[9px] sm:text-[10px] font-medium px-1.5 py-0.5 rounded-full flex-shrink-0 bg-gray-100 text-gray-400">
                      멘토없음
                    </span>
                  )}
                  <span className="text-[9px] sm:text-[10px] font-medium px-1.5 py-0.5 rounded-full flex-shrink-0 bg-indigo-50 text-indigo-600 flex items-center gap-0.5">
                    <Icon name="Discount" size={9} />
                    {withVatRate(seller.commissionRate ?? 5)}% (부가세 포함)
                  </span>
                  {seller.moNumber ? (
                    <span className="text-[9px] sm:text-[10px] font-medium px-1.5 py-0.5 rounded-full flex-shrink-0 bg-purple-50 text-purple-600 flex items-center gap-0.5">
                      <Icon name="Phone" size={9} />
                      {seller.moNumber}
                    </span>
                  ) : (
                    <span className="text-[9px] sm:text-[10px] font-medium px-1.5 py-0.5 rounded-full flex-shrink-0 bg-gray-100 text-gray-400">
                      번호 미배정
                    </span>
                  )}
                </div>
                {/* 셀러 본인 정보 - 이름은 상세보기를 열지 않아도 바로 보이게 강조 */}
                <div className="flex items-center gap-x-2 gap-y-0.5 flex-wrap mt-0.5 min-w-0">
                  <span className="inline-flex items-center gap-1 text-[12px] sm:text-[13px] font-semibold text-gray-700 flex-shrink-0">
                    <Icon name="Users" size={11} className="text-gray-400" />
                    {seller.userName || "이름 미등록"}
                  </span>
                  {seller.userPhone && (
                    <span className="inline-flex items-center gap-1 text-[10px] sm:text-[11px] text-gray-500 flex-shrink-0">
                      <Icon name="Phone" size={10} className="text-gray-400" />
                      {seller.userPhone}
                    </span>
                  )}
                  <span className="text-[10px] sm:text-[11px] text-gray-400 truncate min-w-0">{seller.userEmail}</span>
                </div>
              </div>
              <div className="flex flex-wrap items-center gap-1.5 sm:gap-2 w-full sm:w-auto min-w-0 justify-end sm:flex-shrink-0">
                <button
                  onClick={() => setDetailSeller(seller)}
                  className="flex items-center gap-1 text-xs px-2 py-1.5 rounded-lg bg-gray-50 text-gray-600 hover:bg-gray-100 transition-colors"
                >
                  <Icon name="Info" size={12} /> 상세보기
                </button>
                <ImpersonateButton userId={seller.userId} shopName={seller.shopName} />
                <RecommendSellerButton sellerId={seller.id} initialRecommended={seller.isRecommended} />
                <SelfStreamToggleButton sellerId={seller.id} initialEnabled={Boolean(seller.selfStreamEnabled)} />
                {!seller.isApproved && <ApproveSellerButton sellerId={seller.id} />}
                {!seller.isApproved && <RejectSellerButton sellerId={seller.id} sellerName={seller.shopName} />}
                <button
                  onClick={() => openMoModal(seller)}
                  className="flex items-center gap-1 text-xs px-2 py-1.5 rounded-lg bg-purple-50 text-purple-700 hover:bg-purple-100 transition-colors"
                >
                  <Icon name="Phone" size={12} /> 평생번호
                </button>
                <button
                  onClick={() => setExpandedSeller(expandedSeller === seller.id ? null : seller.id)}
                  className="text-xs px-2.5 py-1.5 rounded-lg bg-gray-50 text-gray-600 hover:bg-gray-100"
                >
                  {expandedSeller === seller.id ? "접기" : "마진 설정"}
                </button>
              </div>
            </div>

            {/* 통계 */}
            <div className="grid grid-cols-3 sm:grid-cols-5 gap-1.5 sm:gap-2">
              {[
                { label: "팔로워", value: seller.followersCount },
                { label: "크루", value: seller.totalFans },
                { label: "상품", value: seller.shopProductsCount },
                { label: "주문", value: seller.ordersCount },
              ].map((stat) => (
                <div key={stat.label} className="text-center py-1.5 sm:py-2 px-1 bg-gray-50 rounded-lg">
                  <p className="text-[13px] sm:text-sm font-bold text-gray-900">{stat.value}</p>
                  <p className="text-[8px] sm:text-[9px] text-gray-400">{stat.label}</p>
                </div>
              ))}
            </div>

            {/* 정산 금액 요약 */}
            <div className="mt-2.5 pt-2.5 border-t border-gray-50">
              <div className="grid grid-cols-3 gap-1.5">
                <div className="bg-emerald-50 rounded-lg px-2.5 py-2 text-center">
                  <p className="text-[10px] text-emerald-600 mb-0.5">출금 가능</p>
                  <p className="text-[11px] font-bold text-emerald-700">{won(seller.settlementAvailable)}</p>
                </div>
                <div className="bg-orange-50 rounded-lg px-2.5 py-2 text-center">
                  <p className="text-[10px] text-orange-500 mb-0.5">정산 예정</p>
                  <p className="text-[11px] font-bold text-orange-600">{won(seller.settlementScheduled)}</p>
                  {(seller.settlementDeficit ?? 0) > 0 && (
                    <p className="text-[9px] text-rose-500 mt-0.5 whitespace-nowrap">취소 차감 -{won(seller.settlementDeficit ?? 0)}</p>
                  )}
                </div>
                <div className="bg-gray-50 rounded-lg px-2.5 py-2">
                  <p className="text-[10px] text-gray-500 mb-0.5">합계</p>
                  <div className="flex items-center justify-between gap-1">
                    <p className="text-[11px] font-bold text-gray-800">{won(seller.settlementAvailable + Math.max(0, seller.settlementScheduled - (seller.settlementDeficit ?? 0)))}</p>
                    <div className="flex items-center gap-0.5">
                      <button
                        onClick={() => openAdjust(seller, "add")}
                        className="w-5 h-5 flex items-center justify-center rounded bg-emerald-100 text-emerald-700 hover:bg-emerald-200 transition-colors"
                        title="정산 가능 금액 추가"
                      >
                        <Plus size={10} strokeWidth={2.5} />
                      </button>
                      <button
                        onClick={() => openAdjust(seller, "sub")}
                        className="w-5 h-5 flex items-center justify-center rounded bg-red-100 text-red-600 hover:bg-red-200 transition-colors"
                        title="정산 가능 금액 차감"
                      >
                        <Minus size={10} strokeWidth={2.5} />
                      </button>
                    </div>
                  </div>
                </div>
              </div>

              {/* 계좌입금 — 셀러가 자기 계좌로 직접 받은 돈. 정산·출금 금액과 별개다. */}
              {(seller.accountDepositTotal ?? 0) > 0 && (
                <div className="mt-1.5 flex items-center justify-between gap-2 rounded-lg bg-sky-50 border border-sky-100 px-2.5 py-1.5">
                  <span className="text-[10px] text-sky-700 font-semibold">
                    계좌입금
                    <span className="ml-1 font-normal text-sky-500">정산 대상 아님</span>
                  </span>
                  <span className="text-[11px] font-bold text-sky-700 whitespace-nowrap">
                    {won(seller.accountDepositTotal ?? 0)}
                    <span className="ml-1 font-normal text-sky-500">
                      {seller.accountDepositCount ?? 0}건
                    </span>
                  </span>
                </div>
              )}
            </div>

            {expandedSeller === seller.id && (
              <SellerMarginPanel seller={seller} middleAdmins={middleAdmins} />
            )}
          </div>
        ))}
        <Pagination currentPage={page} totalPages={totalPages} onPageChange={setPage} />
      </div>

      {/* 상세보기 모달 */}
      {detailSeller && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/40 px-4 py-4" onClick={() => setDetailSeller(null)}>
          <div className="bg-white rounded-2xl shadow-xl w-full max-w-sm p-5 max-h-[90vh] overflow-y-auto" onClick={(e) => e.stopPropagation()}>
            <div className="flex items-center justify-between mb-4">
              <h3 className="text-sm font-bold text-gray-900 flex items-center gap-1.5">
                <Icon name="Info" size={15} className="text-gray-500" /> 라이브 셀러 상세
              </h3>
              <button onClick={() => setDetailSeller(null)} className="text-gray-400 hover:text-gray-600"><X size={17} /></button>
            </div>

            <div className="flex items-center gap-3 mb-4">
              <div className="w-12 h-12 rounded-xl bg-gray-100 overflow-hidden flex-shrink-0">
                <SafeImage src={detailSeller.userImage || detailSeller.shopLogo || (shouldUseAvatar(detailSeller.userName, detailSeller.shopName) ? pickSellerAvatar(detailSeller.userId) : undefined)} alt={detailSeller.shopName} width={48} height={48} fallbackText={detailSeller.shopName.charAt(0)} />
              </div>
              <div>
                <p className="text-sm font-bold text-gray-900">{detailSeller.shopName}</p>
                <div className="flex items-center gap-1 mt-0.5">
                  <span className={`text-[9px] font-medium px-1.5 py-0.5 rounded-full ${detailSeller.isApproved ? "bg-green-50 text-green-600" : "bg-brand-50 text-brand-600"}`}>
                    {detailSeller.isApproved ? "승인됨" : "대기중"}
                  </span>
                  <span className="text-[9px] font-medium px-1.5 py-0.5 rounded-full bg-indigo-50 text-indigo-600">
                    수수료 {withVatRate(detailSeller.commissionRate ?? 5)}%
                  </span>
                </div>
              </div>
            </div>

            <div className="space-y-2 text-[12px] bg-gray-50 rounded-xl p-3">
              <div className="flex items-center gap-2 text-gray-600"><Icon name="Users" size={13} className="text-gray-400" /> {detailSeller.userName}</div>
              <div className="flex items-center gap-2 text-gray-600"><Icon name="Mail" size={13} className="text-gray-400" /> {detailSeller.userEmail}</div>
              <div className="flex items-center gap-2 text-gray-600"><Icon name="Phone" size={13} className="text-gray-400" /> {detailSeller.userPhone || "연락처 미등록"}</div>
              <div className="flex items-center gap-2 text-gray-600"><Icon name="Calendar" size={13} className="text-gray-400" /> 가입일 {detailSeller.userCreatedAt ? new Date(detailSeller.userCreatedAt).toLocaleDateString("ko-KR") : "-"}</div>
              {detailSeller.middleAdminName && (
                <div className="flex items-center gap-2 text-gray-600"><Icon name="Settings" size={13} className="text-gray-400" /> 파트너: {detailSeller.middleAdminName}</div>
              )}
              {detailSeller.mentorName && (
                <div className="flex items-center gap-2 text-gray-600"><Icon name="Star" size={13} className="text-gray-400" /> 멘토: {detailSeller.mentorName}</div>
              )}
            </div>

            <div className="mt-3 grid grid-cols-3 gap-1.5">
              {[
                { label: "팔로워", value: detailSeller.followersCount },
                { label: "크루", value: detailSeller.totalFans },
              ].map((s) => (
                <div key={s.label} className="text-center py-2 bg-gray-50 rounded-lg">
                  <p className="text-sm font-bold text-gray-900">{s.value}</p>
                  <p className="text-[9px] text-gray-400">{s.label}</p>
                </div>
              ))}
            </div>
            {/* 2026-11-26 판매 경로별 매출(라이브 / 쿠폰·추천 코드) */}
            <SellerChannelTotals sellerId={detailSeller.id} />

            <div className="mt-3 grid grid-cols-3 gap-1.5">
              <div className="bg-emerald-50 rounded-lg p-2 text-center">
                <p className="text-[9px] text-emerald-600">출금 가능</p>
                <p className="text-xs font-bold text-emerald-700">{won(detailSeller.settlementAvailable)}</p>
              </div>
              <div className="bg-orange-50 rounded-lg p-2 text-center">
                <p className="text-[9px] text-orange-500">정산 예정</p>
                <p className="text-xs font-bold text-orange-600">{won(detailSeller.settlementScheduled)}</p>
              </div>
              <div className="bg-gray-100 rounded-lg p-2 text-center">
                <p className="text-[9px] text-gray-500">합계</p>
                <p className="text-xs font-bold text-gray-800">{won(detailSeller.settlementAvailable + Math.max(0, detailSeller.settlementScheduled - (detailSeller.settlementDeficit ?? 0)))}</p>
              </div>
            </div>
            {/* 이미 출금한 주문이 취소돼 돌려받아야 할 금액 — 다음 정산 확정액에서 먼저 빠진다 */}
            {(detailSeller.settlementDeficit ?? 0) > 0 && (
              <div className="mt-1.5 rounded-lg bg-rose-50 border border-rose-100 p-2.5">
                <div className="flex items-center justify-between gap-2">
                  <p className="text-[10px] font-semibold text-rose-700">다음 정산 시 차감 예정</p>
                  <p className="text-xs font-bold text-rose-700">-{won(detailSeller.settlementDeficit ?? 0)}</p>
                </div>
                <p className="text-[9px] text-rose-600/80 mt-1 leading-relaxed">
                  이미 출금(지급·진행 중)한 주문이 취소·부분취소되어 생긴 초과 지급분입니다. 정산 예정 금액이
                  확정될 때 먼저 차감되며, 합계에는 차감 후 금액으로 반영했습니다.
                </p>
              </div>
            )}
            {(detailSeller.settlementCancelPending ?? 0) > 0 && (
              <p className="mt-1.5 text-[10px] text-gray-500">
                결제취소 진행 중 {won(detailSeller.settlementCancelPending ?? 0)} — 승인되면 정산에서 제외됩니다.
              </p>
            )}

            {/* 계좌입금 — 셀러 계좌로 직접 받은 돈. 위 정산 금액에 포함되지 않는다. */}
            {(detailSeller.accountDepositTotal ?? 0) > 0 && (
              <div className="mt-1.5 rounded-lg bg-sky-50 border border-sky-100 p-2.5">
                <div className="flex items-center justify-between gap-2">
                  <p className="text-[10px] font-semibold text-sky-700">
                    계좌입금 <span className="font-normal text-sky-500">({detailSeller.accountDepositCount ?? 0}건)</span>
                  </p>
                  <p className="text-xs font-bold text-sky-700">
                    {won(detailSeller.accountDepositTotal ?? 0)}
                  </p>
                </div>
                <p className="text-[9px] text-sky-600/80 mt-1 leading-relaxed">
                  셀러가 자기 계좌로 직접 받은 금액입니다. K LIVE BOX 정산 대상이 아니라
                  위 정산 금액에는 들어가지 않습니다.
                </p>
              </div>
            )}

            <button onClick={() => setDetailSeller(null)} className="mt-4 w-full py-2.5 text-sm font-medium bg-gray-100 hover:bg-gray-200 text-gray-700 rounded-xl">
              닫기
            </button>
          </div>
        </div>
      )}

      {/* 금액 조정 모달 */}
      {adjustTarget && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/40 px-4" onClick={closeAdjust}>
          <div className="bg-white rounded-2xl shadow-xl w-full max-w-sm p-5" onClick={(e) => e.stopPropagation()}>
            <div className="flex items-center gap-2 mb-1">
              <div className={`w-9 h-9 rounded-lg flex items-center justify-center flex-shrink-0 ${adjustTarget.mode === "add" ? "bg-emerald-50" : "bg-red-50"}`}>
                {adjustTarget.mode === "add"
                  ? <Plus size={18} className="text-emerald-600" />
                  : <Minus size={18} className="text-red-600" />}
              </div>
              <div>
                <h3 className="text-sm font-bold text-gray-900">
                  정산 가능 금액 {adjustTarget.mode === "add" ? "추가" : "차감"}
                </h3>
                <p className="text-[11px] text-gray-400">{adjustTarget.seller.shopName}</p>
              </div>
            </div>

            {adjustStep === 1 ? (
              <>
                <div className={`rounded-lg p-2.5 my-3 text-[11px] leading-relaxed ${adjustTarget.mode === "add" ? "bg-emerald-50 text-emerald-700" : "bg-red-50 text-red-700"}`}>
                  현재 출금 가능 금액: {won(adjustTarget.seller.settlementAvailable)}
                </div>

                <label className="block text-xs font-semibold text-gray-600 mb-1.5">
                  {adjustTarget.mode === "add" ? "추가" : "차감"} 금액 (원)
                </label>
                <input
                  type="number"
                  min={1}
                  step={1}
                  className="input-field text-sm"
                  placeholder="예: 10000"
                  value={adjustAmount}
                  onChange={(e) => setAdjustAmount(e.target.value)}
                  autoFocus
                />

                <label className="block text-xs font-semibold text-gray-600 mb-1.5 mt-3">사유 <span className="text-red-500">*</span></label>
                <input
                  type="text"
                  className="input-field text-sm"
                  placeholder="조정 사유를 입력하세요 (필수)"
                  value={adjustReason}
                  onChange={(e) => setAdjustReason(e.target.value)}
                />

                <div className="flex justify-end gap-2 mt-4">
                  <button onClick={closeAdjust} className="px-4 py-2 text-sm text-gray-600 bg-gray-100 rounded-lg hover:bg-gray-200">취소</button>
                  <button
                    onClick={handleAdjustNext}
                    className={`px-4 py-2 text-sm font-bold text-white rounded-lg ${adjustTarget.mode === "add" ? "bg-emerald-600 hover:bg-emerald-700 tone-on" : "bg-red-500 hover:bg-red-600"}`}
                  >
                    다음 (OTP 인증)
                  </button>
                </div>
              </>
            ) : (
              <>
                <div className="bg-brand-50 border border-brand-200 rounded-lg p-2.5 my-3 text-[11px] leading-relaxed text-brand-700">
                  보안 확인을 위해 Google OTP 코드를 입력해 주세요.
                </div>

                <label className="block text-xs font-semibold text-gray-600 mb-1.5">Google OTP 코드 (6자리)</label>
                <input
                  type="text"
                  inputMode="numeric"
                  maxLength={6}
                  className="input-field text-sm tracking-widest"
                  placeholder="000000"
                  value={adjustTotpCode}
                  onChange={(e) => setAdjustTotpCode(e.target.value.replace(/\D/g, "").slice(0, 6))}
                  autoFocus
                />

                <div className="flex justify-end gap-2 mt-4">
                  <button onClick={() => setAdjustStep(1)} className="px-4 py-2 text-sm text-gray-600 bg-gray-100 rounded-lg hover:bg-gray-200">이전</button>
                  <button
                    onClick={handleAdjustSubmit}
                    disabled={adjustLoading || adjustTotpCode.length !== 6}
                    className={`px-4 py-2 text-sm font-bold text-white rounded-lg disabled:opacity-40 ${adjustTarget.mode === "add" ? "bg-emerald-600 hover:bg-emerald-700 tone-on" : "bg-red-500 hover:bg-red-600"}`}
                  >
                    {adjustLoading ? "처리 중..." : adjustTarget.mode === "add" ? "추가 확인" : "차감 확인"}
                  </button>
                </div>
              </>
            )}
          </div>
        </div>
      )}

      {/* 평생번호 배정 모달 */}
      {moTarget && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/40 px-4" onClick={closeMoModal}>
          <div className="bg-white rounded-2xl shadow-xl w-full max-w-xs p-5" onClick={(e) => e.stopPropagation()}>
            <div className="flex items-center justify-between mb-4">
              <h3 className="text-sm font-bold text-gray-900 flex items-center gap-1.5">
                <Icon name="Phone" size={15} className="text-gray-500" /> 평생번호 배정
              </h3>
              <button onClick={closeMoModal} className="text-gray-400 hover:text-gray-600"><X size={17} /></button>
            </div>
            <p className="text-xs text-gray-500 mb-3">{moTarget.shopName} · {moTarget.userName}</p>
            <div className="mb-3">
              <label className="block text-xs font-medium text-gray-700 mb-1">4자리 고유번호</label>
              <div className="flex items-center gap-1.5">
                {/* 앞번호(대표번호)는 고정값 — 관리자는 뒤 4자리만 입력한다 */}
                <span className="shrink-0 text-sm font-bold text-gray-400 tabular-nums">{moTarget.moRepDisplay || "1588-1234"}-</span>
                <input
                  type="text" inputMode="numeric" maxLength={4} value={moInput}
                  onChange={(e) => setMoInput(e.target.value.replace(/\D/g, "").slice(0, 4))}
                  placeholder="0007"
                  className="w-full min-w-0 px-3 py-2 text-sm font-bold tabular-nums border border-gray-200 rounded-lg focus:outline-none focus:ring-2 focus:ring-purple-500"
                />
              </div>
              <p className="text-[11px] text-gray-400 mt-1">비우고 저장하면 배정이 해제됩니다.</p>
              {moTarget.moNumber && (
                <p className="text-[11px] text-gray-400 mt-1">현재: {moTarget.moNumber}</p>
              )}
            </div>
            <div className="flex gap-2">
              <button onClick={() => handleMoSave(true)} disabled={moLoading}
                className="flex-1 py-2 text-xs font-medium rounded-lg bg-purple-50 text-purple-700 hover:bg-purple-100 disabled:opacity-50">
                {moLoading ? <Loader2 size={12} className="animate-spin mx-auto" /> : "자동 발급"}
              </button>
              <button onClick={() => handleMoSave(false)} disabled={moLoading}
                className="flex-1 py-2 text-xs font-medium rounded-lg bg-purple-600 text-white hover:bg-purple-700 disabled:opacity-50">
                {moLoading ? <Loader2 size={12} className="animate-spin mx-auto" /> : (moInput ? "저장" : "해제")}
              </button>
            </div>
          </div>
        </div>
      )}
    </>
  );
}

function SellerMarginPanel({
  seller,
  middleAdmins,
}: {
  seller: Seller;
  middleAdmins: MiddleAdminOption[];
}) {
  const router = useRouter();
  const { appAlert } = useAppDialog();

  const [saving, setSaving] = useState(false);
  const [partnerDraft, setMiddleAdminId] = useState<string | null>(null);
  const [rateDraft, setRate] = useState<string | null>(null);
  const middleAdminId = partnerDraft ?? seller.middleAdminId ?? "";
  const rate = rateDraft ?? String(seller.middleAdminMarginRate ?? 0);

  const [commSaving, setCommSaving] = useState(false);
  const [commRate, setCommRate] = useState<string>(String(seller.commissionRate ?? 5));

  const handleSave = async () => {
    if (!rate.trim() || !Number.isFinite(Number(rate)) || Number(rate) < 0 || Number(rate) > 100) {
      await appAlert({ message: "마진율은 0~100 사이 숫자로 입력해 주세요.", type: "warning" });
      return;
    }
    setSaving(true);
    try {
      const res = await fetch("/api/admin/sellers", {
        method: "PUT",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          sellerId: seller.id,
          ...(middleAdminId !== (seller.middleAdminId || "") ? { middleAdminId: middleAdminId || null } : {}),
          ...(Number(rate) !== seller.middleAdminMarginRate ? { middleAdminMarginRate: Number(rate) } : {}),
        }),
      });
      if (res.ok) {
        setMiddleAdminId(null);
        setRate(null);
        await appAlert({ message: "마진 정책이 저장되었습니다.", type: "success" });
        router.refresh();
      } else {
        const data = await res.json();
        await appAlert({ message: data.error || "저장 실패", type: "warning" });
      }
    } catch {
      await appAlert({ message: "저장 오류", type: "warning" });
    } finally {
      setSaving(false);
    }
  };

  const handleCommSave = async () => {
    const numRate = Number(commRate);
    if (!Number.isFinite(numRate) || numRate < 0 || numRate > 100) {
      await appAlert({ message: "수수료율은 0~100 사이 숫자여야 합니다.", type: "highlight" });
      return;
    }
    setCommSaving(true);
    try {
      const res = await fetch(`/api/admin/sellers/${seller.id}/commission`, {
        method: "PUT",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ commissionRate: numRate }),
      });
      if (res.ok) {
        await appAlert({ message: `수수료율이 ${numRate}%로 저장되었습니다.`, type: "success" });
        router.refresh();
      } else {
        const data = await res.json();
        await appAlert({ message: data.error || "수수료율 저장 실패", type: "warning" });
      }
    } catch {
      await appAlert({ message: "수수료율 저장 오류", type: "warning" });
    } finally {
      setCommSaving(false);
    }
  };

  return (
    <div className="mt-3 pt-3 border-t border-gray-100 space-y-4">
      <div>
        <p className="text-xs font-semibold text-gray-700 flex items-center gap-1.5 mb-2.5">
          <Icon name="Discount" size={13} className="text-gray-500" />
          라이브 셀러 판매 수수료율
        </p>
        <div className="flex items-end gap-2">
          <div className="flex-1">
            <label className="block text-[11px] font-medium text-gray-600 mb-1">
              수수료율 (%) <span className="text-gray-400">· 현재 {seller.commissionRate ?? 5}% (부가세 포함 {withVatRate(seller.commissionRate ?? 5)}%)</span>
            </label>
            <input
              type="number" min={0} max={100} step="0.01"
              className="input-field text-sm" placeholder="5"
              value={commRate} onChange={(e) => setCommRate(e.target.value)}
            />
          </div>
          <button onClick={handleCommSave} disabled={commSaving} className="btn-primary text-sm px-4 py-2 flex-shrink-0">
            {commSaving ? "저장 중..." : "수수료율 저장"}
          </button>
        </div>
        <p className="text-[10px] text-gray-400 mt-1.5">정산 시 판매액에서 이 수수료율(%)만큼 차감됩니다. 기본값 5%.</p>
      </div>

      <div>
        <p className="text-xs font-semibold text-gray-700 flex items-center gap-1.5 mb-2.5">
          <Icon name="Settings" size={13} className="text-gray-500" />
          파트너 마진 정책
        </p>
        <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
          <div>
            <label className="block text-[11px] font-medium text-gray-600 mb-1">소속 파트너</label>
            <select className="input-field text-sm" value={middleAdminId} onChange={(e) => setMiddleAdminId(e.target.value)}>
              <option value="">지정 안 함</option>
              {middleAdmins.map((m) => (
                <option key={m.id} value={m.id}>{m.name}</option>
              ))}
            </select>
          </div>
          <div>
            <label className="block text-[11px] font-medium text-gray-600 mb-1">판매가 마진율 (%)</label>
            <input type="number" min={0} step="0.01" className="input-field text-sm" placeholder="0"
              value={rate} onChange={(e) => setRate(e.target.value)} />
          </div>
        </div>
        <div className="flex justify-end mt-3">
          <button onClick={handleSave} disabled={saving} className="btn-primary text-sm">
            {saving ? "저장 중..." : "마진 정책 저장"}
          </button>
        </div>
      </div>
    </div>
  );
}
