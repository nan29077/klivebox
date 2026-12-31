"use client";

import { Icon } from '@/components/shared/Icon';
import { useState, useMemo } from "react";
import { useRouter } from "next/navigation";
import { useAppDialog } from "@/components/shared/AppDialog";
import {X, Building2, Minus, Plus} from 'lucide-react';
import Pagination, { usePagination } from "@/components/shared/Pagination";
import SafeImage from "@/components/shared/SafeImage";
import { MIDDLE_ADMIN_AVATARS } from "@/lib/defaults";
import LiveHostLimit from "@/components/admin/LiveHostLimit";
import { BRAND_ACCOUNTS_ENABLED, PARTNER_ENABLED } from "@/lib/accountLabels";

function pickMiddleAdminAvatar(seed: string): string {
  let hash = 0;
  for (let i = 0; i < seed.length; i++) hash = seed.charCodeAt(i) + ((hash << 5) - hash);
  return MIDDLE_ADMIN_AVATARS[Math.abs(hash) % MIDDLE_ADMIN_AVATARS.length];
}

interface MiddleAdmin {
  id: string;
  userId: string;
  name: string;
  contactPhone: string | null;
  isActive: boolean;
  isApproved: boolean;
  userAvatar: string | null;
  userName: string;
  userEmail: string;
  userPhone?: string | null;
  userIsActive: boolean;
  userCreatedAt?: string;
  brandCount: number;
  sellerCount: number;
  createdAt: string;
  settlementAvailable: number;
  settlementScheduled: number;
  /** 2026-11-26 K 라이브 박스: 파트너 코드(셀러 가입 시 입력) · 등록 상품 수 */
  partnerCode?: string | null;
  productApproved?: number;
  productPending?: number;
  /** 2026-11-28 K 라이브 박스: 직접 가입 신청 정보 */
  companyName?: string | null;
  bizNumber?: string | null;
  occupation?: string | null;
}

const won = (n: number) => Math.round(n).toLocaleString("ko-KR") + "원";

export default function MiddleAdminManagementClient({
  middleAdmins,
  initialFilter,
}: {
  middleAdmins: MiddleAdmin[];
  initialFilter?: "pending" | null;
}) {
  // 2026-11-28 K 라이브 박스: 승인 대기(직접 가입 신청) 파트너만 보기
  const [statusFilter, setStatusFilter] = useState<"all" | "pending">(PARTNER_ENABLED && initialFilter === "pending" ? "pending" : "all");
  const isPendingMA = (m: MiddleAdmin) => !m.isApproved && m.userIsActive && m.isActive;
  const pendingMACount = middleAdmins.filter(isPendingMA).length;
  const router = useRouter();
  const { appConfirm, appAlert } = useAppDialog();
  const [showForm, setShowForm] = useState(false);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState("");
  const [showPassword, setShowPassword] = useState(false);
  const [searchQuery, setSearchQuery] = useState("");
  const [detailMA, setDetailMA] = useState<MiddleAdmin | null>(null);

  // +/- 조정 모달 상태
  const [adjustTarget, setAdjustTarget] = useState<{ ma: MiddleAdmin; mode: "add" | "sub" } | null>(null);
  const [adjustAmount, setAdjustAmount] = useState("");
  // balance-adjustment API 는 reason(필수) + totpCode(관리자 OTP 재인증)를 요구한다.
  // (AdminSellersClient 와 동일한 2단계 흐름: 금액·사유 → OTP)
  const [adjustReason, setAdjustReason] = useState("");
  const [adjustTotpCode, setAdjustTotpCode] = useState("");
  const [adjustStep, setAdjustStep] = useState<1 | 2>(1);
  const [adjustLoading, setAdjustLoading] = useState(false);

  const filtered = useMemo(() => {
    const base = statusFilter === "pending" ? middleAdmins.filter(isPendingMA) : middleAdmins;
    if (!searchQuery.trim()) return base;
    const q = searchQuery.toLowerCase();
    return base.filter(
      (m) => m.name.toLowerCase().includes(q) || m.userName.toLowerCase().includes(q) || m.userEmail.toLowerCase().includes(q) || (m.companyName ?? "").toLowerCase().includes(q)
    );
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [middleAdmins, searchQuery, statusFilter]);

  const { pageItems, page, setPage, totalPages } = usePagination(filtered, 20);

  const [form, setForm] = useState({ name: "", email: "", password: "", contactPhone: "" });
  const resetForm = () => { setForm({ name: "", email: "", password: "", contactPhone: "" }); setError(""); setShowPassword(false); };

  const openAdjust = (ma: MiddleAdmin, mode: "add" | "sub") => {
    setAdjustTarget({ ma, mode }); setAdjustAmount(""); setAdjustReason(""); setAdjustTotpCode(""); setAdjustStep(1);
  };
  const closeAdjust = () => { setAdjustTarget(null); setAdjustAmount(""); setAdjustReason(""); setAdjustTotpCode(""); setAdjustStep(1); };

  const handleAdjustNext = () => {
    if (!adjustTarget) return;
    const num = parseInt(adjustAmount.replace(/,/g, ""), 10);
    if (!Number.isFinite(num) || num <= 0) {
      appAlert({ message: "올바른 금액을 입력해주세요.", type: "warning" }); return;
    }
    if (!adjustReason.trim()) {
      appAlert({ message: "조정 사유를 입력해주세요.", type: "warning" }); return;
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
          recipientType: "MIDDLE_ADMIN",
          userId: adjustTarget.ma.userId,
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
    } finally { setAdjustLoading(false); }
  };

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault(); setError(""); setLoading(true);
    try {
      const res = await fetch("/api/admin/middle-admins", {
        method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify(form),
      });
      const data = await res.json();
      if (!res.ok) setError(data.error || "등록에 실패했습니다.");
      else { setShowForm(false); resetForm(); router.refresh(); }
    } catch { setError("파트너 등록 중 오류가 발생했습니다."); } finally { setLoading(false); }
  };

  const handleDelete = async (middleAdminId: string) => {
    if (!(await appConfirm({ message: "이 파트너를 비활성화하시겠습니까?", type: "warning" }))) return;
    try {
      const res = await fetch("/api/admin/middle-admins", { method: "PUT", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ middleAdminId, isActive: false }) });
      if (res.ok) router.refresh();
      else appAlert({ message: "비활성화에 실패했습니다.", type: "warning" });
    } catch { appAlert({ message: "비활성화에 실패했습니다.", type: "warning" }); }
  };

  const handleReactivate = async (middleAdminId: string) => {
    if (!(await appConfirm({ message: "이 파트너를 다시 활성화하시겠습니까?", type: "confirm" }))) return;
    try {
      const res = await fetch("/api/admin/middle-admins", { method: "PUT", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ middleAdminId, isActive: true }) });
      if (res.ok) router.refresh();
      else appAlert({ message: "활성화에 실패했습니다.", type: "warning" });
    } catch { appAlert({ message: "활성화에 실패했습니다.", type: "warning" }); }
  };

  const handleToggleApprove = async (middleAdminId: string, next: boolean) => {
    if (!next) {
      const ok = await appConfirm({ title: "승인을 취소할까요?", message: "승인을 취소하면 이 파트너는 다시 '승인 대기'가 되어 파트너 코드·상품 등록·셀러 등록을 쓸 수 없어요.", confirmText: "승인 취소" });
      if (!ok) return;
    }
    try {
      const res = await fetch("/api/admin/middle-admins", { method: "PUT", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ middleAdminId, isApproved: next }) });
      if (res.ok) router.refresh();
      else appAlert({ message: "승인 처리에 실패했습니다.", type: "warning" });
    } catch { appAlert({ message: "승인 처리에 실패했습니다.", type: "warning" }); }
  };

  return (
    <>
      <div className="flex flex-col sm:flex-row sm:items-center sm:justify-between gap-3 mb-5">
        <div>
          <h1 className="text-xl font-bold text-gray-900">{PARTNER_ENABLED ? "파트너 회원관리" : "파트너 관리"}</h1>
          <p className="text-sm text-gray-500">
            총 {middleAdmins.length}명
            {PARTNER_ENABLED && ` · 소속 셀러 ${middleAdmins.reduce((a, m) => a + m.sellerCount, 0)}명 · 승인 대기 상품 ${middleAdmins.reduce((a, m) => a + (m.productPending ?? 0), 0)}개`}
          </p>
          {PARTNER_ENABLED && <p className="mt-0.5 text-xs text-gray-400">MCN·창고지기 계정이에요. 자기 상품을 등록하고, 상품은 소속 셀러에게만 보여요. ‘파트너 등록’으로 직접 만들 수 있어요.</p>}
        </div>
        <button onClick={() => { setShowForm(!showForm); if (!showForm) resetForm(); }}
          className="btn-primary text-sm flex items-center gap-1.5">
          {showForm ? <X size={16} /> : <Icon name="Plus" size={16} />}
          {showForm ? "닫기" : "파트너 등록"}
        </button>
      </div>

      {PARTNER_ENABLED && (
        <div className="flex flex-wrap items-center gap-2 mb-3" data-testid="ma-status-filter">
          {([
            ["all", `전체 ${middleAdmins.length}`],
            ["pending", `승인 대기 ${pendingMACount}`],
          ] as const).map(([k, label]) => (
            <button
              key={k}
              type="button"
              onClick={() => { setStatusFilter(k); setPage(1); }}
              className={`rounded-full px-3 py-1.5 text-xs font-semibold ${statusFilter === k ? "bg-gray-900 text-white" : k === "pending" && pendingMACount > 0 ? "bg-red-50 text-red-600 ring-1 ring-inset ring-red-100" : "bg-gray-100 text-gray-600"}`}
              data-testid={`ma-filter-${k}`}
            >
              {label}
            </button>
          ))}
          {pendingMACount > 0 && statusFilter === "all" && <span className="text-[11px] text-red-500">직접 가입 신청한 파트너가 승인을 기다리고 있어요.</span>}
        </div>
      )}
      <div className="flex items-center gap-2 mb-4">
        <div className="relative flex-1">
          <Icon name="Search" size={14} className="absolute left-3 top-1/2 -translate-y-1/2 text-gray-400" />
          <input type="text" value={searchQuery} onChange={(e) => setSearchQuery(e.target.value)}
            placeholder="이름, 이메일 검색..."
            className="w-full pl-9 pr-8 py-2 text-sm border border-gray-200 rounded-lg focus:outline-none focus:ring-2 focus:ring-brand-500 bg-white" />
          {searchQuery && (
            <button onClick={() => setSearchQuery("")} className="absolute right-2.5 top-1/2 -translate-y-1/2 text-gray-400 hover:text-gray-600"><X size={14} /></button>
          )}
        </div>
      </div>

      {showForm && (
        <div className="bg-white rounded-xl border border-gray-100 p-5 mb-5">
          <h3 className="text-sm font-bold text-gray-900 mb-4 flex items-center gap-2">
            <Icon name="Settings" size={16} className="text-gray-500" /> 새 파트너 등록
          </h3>
          <form onSubmit={handleSubmit} className="space-y-4">
            <div className="bg-gray-50 rounded-xl p-4 space-y-3">
              <p className="text-xs font-semibold text-gray-600 flex items-center gap-1.5"><Icon name="Settings" size={13} /> 기본 정보</p>
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                <div>
                  <label className="block text-xs font-medium text-gray-600 mb-1">이름 <span className="text-red-500">*</span></label>
                  <input type="text" className="input-field text-sm" placeholder="파트너/조직명"
                    value={form.name} onChange={(e) => setForm({ ...form, name: e.target.value })} required />
                </div>
                <div>
                  <label className="block text-xs font-medium text-gray-600 mb-1">연락처</label>
                  <input type="text" className="input-field text-sm" placeholder="010-1234-5678"
                    value={form.contactPhone} onChange={(e) => setForm({ ...form, contactPhone: e.target.value })} />
                </div>
              </div>
            </div>

            <div className="bg-blue-50 rounded-xl p-4 space-y-3">
              <p className="text-xs font-semibold text-blue-700 flex items-center gap-1.5"><Icon name="Mail" size={13} /> 로그인 계정 정보</p>
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                <div>
                  <label className="block text-xs font-medium text-gray-600 mb-1">로그인 이메일 <span className="text-red-500">*</span></label>
                  <input type="email" className="input-field text-sm" placeholder="manager@example.com"
                    value={form.email} onChange={(e) => setForm({ ...form, email: e.target.value })} required />
                </div>
                <div>
                  <label className="block text-xs font-medium text-gray-600 mb-1">비밀번호 <span className="text-red-500">*</span></label>
                  <div className="relative">
                    <input type={showPassword ? "text" : "password"} className="input-field text-sm pr-10" placeholder="비밀번호"
                      value={form.password} onChange={(e) => setForm({ ...form, password: e.target.value })} minLength={8} required />
                    <button type="button" className="absolute right-2 top-1/2 -translate-y-1/2 text-gray-400" onClick={() => setShowPassword(!showPassword)}>
                      <Icon name="Eye" size={16} />
                    </button>
                  </div>
                </div>
              </div>
            </div>

            {error && <p className="text-xs text-red-500 bg-red-50 px-3 py-2 rounded-lg">{error}</p>}

            <div className="flex justify-end gap-2">
              <button type="button" onClick={() => { setShowForm(false); resetForm(); }} className="px-4 py-2 text-sm text-gray-600 bg-gray-100 rounded-lg hover:bg-gray-200">취소</button>
              <button type="submit" className="btn-primary text-sm" disabled={loading}>
                {loading ? "등록 중..." : "파트너 등록"}
              </button>
            </div>
          </form>
        </div>
      )}

      <div className="space-y-3">
        {filtered.length === 0 ? (
          <div className="text-center py-16 bg-white rounded-xl border border-gray-100">
            <Icon name="Settings" size={40} strokeWidth={1.5} className="mx-auto mb-3 text-gray-300" />
            <p className="text-sm text-gray-500">{searchQuery ? "검색 결과가 없습니다." : "등록된 파트너가 없습니다"}</p>
            <p className="text-xs text-gray-400 mt-1">파트너 등록 버튼을 눌러 새로운 파트너를 추가하세요</p>
          </div>
        ) : (
          pageItems.map((m) => (
            <div key={m.id} className="bg-white rounded-xl border border-gray-100 p-4">
              <div className="flex flex-wrap items-start gap-3">
                <div className="w-12 h-12 rounded-xl bg-indigo-50 flex items-center justify-center flex-shrink-0 overflow-hidden">
                  <SafeImage src={m.userAvatar || pickMiddleAdminAvatar(m.userId)} alt={m.name} width={48} height={48} className="w-full h-full object-cover" fallbackText={m.name.charAt(0)} />
                </div>
                <div className="flex-1 min-w-0">
                  <div className="flex items-center gap-2 flex-wrap">
                    <h3 className="text-sm font-bold text-gray-900">{m.name}</h3>
                    {!m.userIsActive && (
                      <span className="text-[9px] font-medium px-1.5 py-0.5 rounded-full bg-red-50 text-red-600">비활성</span>
                    )}
                    <span className={`text-[9px] font-medium px-1.5 py-0.5 rounded-full ${m.isApproved ? "bg-green-50 text-green-600" : "bg-brand-50 text-brand-600"}`}>
                      {m.isApproved ? "승인됨" : "미승인"}
                    </span>
                  </div>
                  <div className="flex items-center gap-x-2 gap-y-0.5 flex-wrap mt-0.5 min-w-0">
                    <span className="text-[12px] font-semibold text-gray-700 flex-shrink-0">{m.userName || "이름 미등록"}</span>
                    <span className="text-[11px] text-gray-400 truncate min-w-0">{m.userEmail}</span>
                  </div>
                  {m.contactPhone && (
                    <p className="text-[10px] text-gray-400 mt-0.5">연락처: {m.contactPhone}</p>
                  )}
                  {PARTNER_ENABLED && (m.companyName || m.bizNumber || m.occupation || isPendingMA(m)) && (
                    <p className={`text-[11px] mt-0.5 ${isPendingMA(m) ? "text-red-600" : "text-gray-500"}`} data-testid="ma-apply-info">
                      {isPendingMA(m) ? "가입 신청 · " : ""}
                      {m.companyName ? `회사 ${m.companyName}` : ""}
                      {m.occupation ? `${m.companyName ? " · " : ""}하는 일 ${m.occupation}` : ""}
                      {m.bizNumber ? ` · 사업자 ${m.bizNumber}` : ""}
                      {isPendingMA(m) ? ` · 신청 ${new Date(m.createdAt).toLocaleDateString("ko-KR")}` : ""}
                    </p>
                  )}
                </div>
                <div className="flex flex-wrap items-center gap-1.5 w-full sm:w-auto min-w-0 justify-end sm:flex-shrink-0">
                  {/* 2026-12-08 K 라이브 박스: 파트너 라이브 채널 동시 방송 수 */}
                  {PARTNER_ENABLED && <LiveHostLimit hostType="PARTNER" hostId={m.id} />}
                  <button onClick={() => setDetailMA(m)}
                    className="text-xs px-2.5 py-1.5 rounded-lg bg-gray-50 text-gray-600 hover:bg-gray-100 flex items-center gap-1">
                    <Icon name="Info" size={11} /> 상세보기
                  </button>
                  <button onClick={() => handleToggleApprove(m.id, !m.isApproved)}
                    className={`text-xs px-2.5 py-1.5 rounded-lg ${m.isApproved ? "bg-gray-50 text-gray-500 hover:bg-gray-100" : "bg-brand-600 text-white hover:bg-brand-700"}`}>
                    {m.isApproved ? "승인취소" : "승인"}
                  </button>
                  {m.userIsActive ? (
                    <button onClick={() => handleDelete(m.id)} className="text-xs px-2.5 py-1.5 rounded-lg bg-red-50 text-red-600 hover:bg-red-100">비활성화</button>
                  ) : (
                    <button onClick={() => handleReactivate(m.id)} className="text-xs px-2.5 py-1.5 rounded-lg bg-green-50 text-green-600 hover:bg-green-100">활성화</button>
                  )}
                </div>
              </div>

              {PARTNER_ENABLED && m.partnerCode && (
                <div className="mt-3 flex flex-wrap items-center gap-2 rounded-lg bg-violet-50/70 px-3 py-2" data-testid="admin-partner-code">
                  <span className="text-[11px] text-violet-700">파트너 코드</span>
                  <b className="font-mono text-sm tracking-wider text-violet-900">{m.partnerCode}</b>
                  <button
                    type="button"
                    onClick={() => navigator.clipboard?.writeText(`${window.location.origin}/auth/register?for=business&role=SELLER&partner=${m.partnerCode}`).catch(() => {})}
                    className="rounded-md border border-violet-200 bg-white px-2 py-1 text-[11px] font-semibold text-violet-700"
                  >
                    셀러 가입 링크 복사
                  </button>
                </div>
              )}
              <div className="flex flex-wrap items-center gap-x-4 gap-y-1 mt-3 pt-2.5 border-t border-gray-50">
                {BRAND_ACCOUNTS_ENABLED && (
                  <div className="flex items-center gap-1.5 text-xs text-gray-500">
                    <Building2 size={13} className="text-gray-400" />
                    <span className="font-semibold">{m.brandCount}</span> 브랜드
                  </div>
                )}
                <div className="flex items-center gap-1.5 text-xs text-gray-500">
                  <Icon name="Store" size={13} className="text-gray-400" />
                  <span className="font-semibold">{m.sellerCount}</span> {PARTNER_ENABLED ? "소속 셀러" : "라이브 셀러"}
                </div>
                {PARTNER_ENABLED && (
                  <div className="flex items-center gap-1.5 text-xs text-gray-500" data-testid="admin-partner-products">
                    <Icon name="Package" size={13} className="text-gray-400" />
                    상품 <span className="font-semibold">{m.productApproved ?? 0}</span>
                    {(m.productPending ?? 0) > 0 && <span className="rounded-full bg-amber-50 px-1.5 py-0.5 text-[10px] font-semibold text-amber-700">승인 대기 {m.productPending}</span>}
                  </div>
                )}
                <div className="text-xs text-gray-400 ml-auto">
                  등록일: {new Date(m.createdAt).toLocaleDateString("ko-KR")}
                </div>
              </div>

              {/* 정산 금액 요약 */}
              <div className="mt-2 grid grid-cols-3 gap-1.5">
                <div className="bg-emerald-50 rounded-lg px-2.5 py-2 text-center">
                  <p className="text-[9px] text-emerald-600 mb-0.5">정산 가능</p>
                  <p className="text-[11px] font-bold text-emerald-700">{won(m.settlementAvailable)}</p>
                </div>
                <div className="bg-orange-50 rounded-lg px-2.5 py-2 text-center">
                  <p className="text-[9px] text-orange-500 mb-0.5">정산 예정</p>
                  <p className="text-[11px] font-bold text-orange-600">{won(m.settlementScheduled)}</p>
                </div>
                <div className="bg-gray-50 rounded-lg px-2.5 py-2">
                  <p className="text-[9px] text-gray-500 mb-0.5">합계</p>
                  <div className="flex items-center justify-between gap-1">
                    <p className="text-[11px] font-bold text-gray-800">{won(m.settlementAvailable + m.settlementScheduled)}</p>
                    <div className="flex items-center gap-0.5">
                      <button onClick={() => openAdjust(m, "add")}
                        className="w-5 h-5 flex items-center justify-center rounded bg-emerald-100 text-emerald-700 hover:bg-emerald-200 transition-colors" title="추가">
                        <Plus size={10} strokeWidth={2.5} />
                      </button>
                      <button onClick={() => openAdjust(m, "sub")}
                        className="w-5 h-5 flex items-center justify-center rounded bg-red-100 text-red-600 hover:bg-red-200 transition-colors" title="차감">
                        <Minus size={10} strokeWidth={2.5} />
                      </button>
                    </div>
                  </div>
                </div>
              </div>
            </div>
          ))
        )}
      </div>
      <Pagination currentPage={page} totalPages={totalPages} onPageChange={setPage} />

      {/* 상세보기 모달 */}
      {detailMA && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/40 px-4 py-4" onClick={() => setDetailMA(null)}>
          <div className="bg-white rounded-2xl shadow-xl w-full max-w-sm p-5 max-h-[90vh] overflow-y-auto" onClick={(e) => e.stopPropagation()}>
            <div className="flex items-center justify-between mb-4">
              <h3 className="text-sm font-bold text-gray-900 flex items-center gap-1.5">
                <Icon name="Settings" size={15} className="text-gray-500" /> 파트너 상세
              </h3>
              <button onClick={() => setDetailMA(null)} className="text-gray-400 hover:text-gray-600"><X size={17} /></button>
            </div>

            <div className="flex items-center gap-3 mb-4">
              <div className="w-12 h-12 rounded-xl bg-indigo-50 flex items-center justify-center flex-shrink-0 overflow-hidden">
                <SafeImage src={detailMA.userAvatar || pickMiddleAdminAvatar(detailMA.userId)} alt={detailMA.name} width={48} height={48} className="w-full h-full object-cover" fallbackText={detailMA.name.charAt(0)} />
              </div>
              <div>
                <p className="text-sm font-bold text-gray-900">{detailMA.name}</p>
                <div className="flex items-center gap-1 mt-0.5">
                  <span className={`text-[9px] font-medium px-1.5 py-0.5 rounded-full ${detailMA.isApproved ? "bg-green-50 text-green-600" : "bg-brand-50 text-brand-600"}`}>
                    {detailMA.isApproved ? "승인됨" : "미승인"}
                  </span>
                  {!detailMA.userIsActive && (
                    <span className="text-[9px] font-medium px-1.5 py-0.5 rounded-full bg-red-50 text-red-600">비활성</span>
                  )}
                </div>
              </div>
            </div>

            <div className="space-y-1.5 text-[12px] bg-gray-50 rounded-xl p-3 mb-3">
              <p className="text-[10px] font-semibold text-gray-400 uppercase tracking-wide mb-2">가입 정보</p>
              <div className="flex items-center gap-2 text-gray-600"><Icon name="Users" size={13} className="text-gray-400" /> {detailMA.userName}</div>
              <div className="flex items-center gap-2 text-gray-600"><Icon name="Mail" size={13} className="text-gray-400" /> {detailMA.userEmail}</div>
              <div className="flex items-center gap-2 text-gray-600"><Icon name="Phone" size={13} className="text-gray-400" /> {detailMA.contactPhone || detailMA.userPhone || "연락처 미등록"}</div>
              <div className="flex items-center gap-2 text-gray-600"><Icon name="Calendar" size={13} className="text-gray-400" /> 가입일 {detailMA.userCreatedAt ? new Date(detailMA.userCreatedAt).toLocaleDateString("ko-KR") : "-"}</div>
            </div>

            <div className="grid grid-cols-2 gap-1.5 mb-3">
              <div className="text-center py-2 bg-purple-50 rounded-lg">
                <p className="text-sm font-bold text-purple-800">{detailMA.brandCount}</p>
                <p className="text-[9px] text-purple-400">담당 브랜드</p>
              </div>
              <div className="text-center py-2 bg-indigo-50 rounded-lg">
                <p className="text-sm font-bold text-indigo-800">{detailMA.sellerCount}</p>
                <p className="text-[9px] text-indigo-400">담당 셀러</p>
              </div>
            </div>

            <div className="grid grid-cols-3 gap-1.5 mb-4">
              <div className="bg-emerald-50 rounded-lg p-2 text-center">
                <p className="text-[9px] text-emerald-600">정산 가능</p>
                <p className="text-xs font-bold text-emerald-700">{won(detailMA.settlementAvailable)}</p>
              </div>
              <div className="bg-orange-50 rounded-lg p-2 text-center">
                <p className="text-[9px] text-orange-500">정산 예정</p>
                <p className="text-xs font-bold text-orange-600">{won(detailMA.settlementScheduled)}</p>
              </div>
              <div className="bg-gray-100 rounded-lg p-2 text-center">
                <p className="text-[9px] text-gray-500">합계</p>
                <p className="text-xs font-bold text-gray-800">{won(detailMA.settlementAvailable + detailMA.settlementScheduled)}</p>
              </div>
            </div>

            <button onClick={() => setDetailMA(null)} className="w-full py-2.5 text-sm font-medium bg-gray-100 hover:bg-gray-200 text-gray-700 rounded-xl">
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
                {adjustTarget.mode === "add" ? <Plus size={18} className="text-emerald-600" /> : <Minus size={18} className="text-red-600" />}
              </div>
              <div>
                <h3 className="text-sm font-bold text-gray-900">정산 가능 금액 {adjustTarget.mode === "add" ? "추가" : "차감"}</h3>
                <p className="text-[11px] text-gray-400">{adjustTarget.ma.name}</p>
              </div>
            </div>
            {adjustStep === 1 ? (
              <>
                <div className={`rounded-lg p-2.5 my-3 text-[11px] leading-relaxed ${adjustTarget.mode === "add" ? "bg-emerald-50 text-emerald-700" : "bg-red-50 text-red-700"}`}>
                  현재 정산 가능 금액: {won(adjustTarget.ma.settlementAvailable)}
                </div>
                <label className="block text-xs font-semibold text-gray-600 mb-1.5">{adjustTarget.mode === "add" ? "추가" : "차감"} 금액 (원)</label>
                <input type="number" min={1} step={1} className="input-field text-sm" placeholder="예: 10000"
                  value={adjustAmount} onChange={(e) => setAdjustAmount(e.target.value)} autoFocus />
                <label className="block text-xs font-semibold text-gray-600 mb-1.5 mt-3">사유 <span className="text-red-500">*</span></label>
                <input type="text" className="input-field text-sm" placeholder="조정 사유를 입력하세요 (필수)"
                  value={adjustReason} onChange={(e) => setAdjustReason(e.target.value)} />
                <div className="flex justify-end gap-2 mt-4">
                  <button onClick={closeAdjust} className="px-4 py-2 text-sm text-gray-600 bg-gray-100 rounded-lg hover:bg-gray-200">취소</button>
                  <button onClick={handleAdjustNext}
                    className={`px-4 py-2 text-sm font-bold text-white rounded-lg ${adjustTarget.mode === "add" ? "bg-emerald-600 hover:bg-emerald-700 tone-on" : "bg-red-500 hover:bg-red-600"}`}>
                    다음 (OTP 인증)
                  </button>
                </div>
              </>
            ) : (
              <>
                <div className="bg-brand-50 border border-brand-200 rounded-lg p-2.5 my-3 text-[11px] leading-relaxed text-brand-700">
                  {adjustTarget.ma.name}의 정산 가능 금액에서 {won(Math.abs(parseInt(adjustAmount.replace(/,/g, ""), 10) || 0))}을{" "}
                  {adjustTarget.mode === "add" ? "추가" : "차감"}합니다.
                  <br />
                  보안 확인을 위해 Google OTP 코드를 입력해 주세요.
                </div>
                <label className="block text-xs font-semibold text-gray-600 mb-1.5">Google OTP 코드 (6자리)</label>
                <input type="text" inputMode="numeric" maxLength={6} className="input-field text-sm tracking-widest" placeholder="000000"
                  value={adjustTotpCode} onChange={(e) => setAdjustTotpCode(e.target.value.replace(/\D/g, "").slice(0, 6))} autoFocus />
                <div className="flex justify-end gap-2 mt-4">
                  <button onClick={() => setAdjustStep(1)} className="px-4 py-2 text-sm text-gray-600 bg-gray-100 rounded-lg hover:bg-gray-200">이전</button>
                  <button onClick={handleAdjustSubmit} disabled={adjustLoading || adjustTotpCode.length !== 6}
                    className={`px-4 py-2 text-sm font-bold text-white rounded-lg disabled:opacity-40 ${adjustTarget.mode === "add" ? "bg-emerald-600 hover:bg-emerald-700 tone-on" : "bg-red-500 hover:bg-red-600"}`}>
                    {adjustLoading ? "처리 중..." : adjustTarget.mode === "add" ? "추가 확인" : "차감 확인"}
                  </button>
                </div>
              </>
            )}
          </div>
        </div>
      )}
    </>
  );
}
