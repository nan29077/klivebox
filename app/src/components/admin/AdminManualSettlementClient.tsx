"use client";

import { Icon } from '@/components/shared/Icon';
import { useEffect, useRef, useState } from "react";
import Pagination, { usePagination } from "@/components/shared/Pagination";
import { BRAND_ACCOUNTS_ENABLED, HIDE_MAIN_DISTRIBUTOR } from "@/lib/accountLabels";

type UserOption = { id: string; name: string; email: string };

type Settlement = {
  id: string;
  recipientType: string;
  recipientId: string;
  recipientName: string;
  recipientEmail: string;
  amount: number;
  memo: string | null;
  status: string;
  paidAt: string;
  adminName: string;
  createdAt: string;
};

type Props = {
  nodeUsers: UserOption[];
  middleAdminUsers: UserOption[];
  brandAdminUsers: UserOption[];
  settlements: Settlement[];
};

type TabKey = "NODE" | "MIDDLE_ADMIN" | "BRAND_ADMIN";

const TAB_LABELS: Record<TabKey, string> = {
  NODE: "총판",
  MIDDLE_ADMIN: "파트너",
  BRAND_ADMIN: "브랜드",
};

// K 라이브 박스(2026-11-26): 총판·브랜드 계정이 없어 파트너 탭만 보인다
const VISIBLE_TABS = (Object.keys(TAB_LABELS) as TabKey[]).filter(
  (t) => !(t === "NODE" && HIDE_MAIN_DISTRIBUTOR) && !(t === "BRAND_ADMIN" && !BRAND_ACCOUNTS_ENABLED),
);

function fmt(n: number) {
  return n.toLocaleString("ko-KR") + "원";
}

function fmtDate(iso: string) {
  return new Date(iso).toLocaleDateString("ko-KR", {
    year: "numeric",
    month: "2-digit",
    day: "2-digit",
  });
}

// 입력 중인 휴대폰 번호를 010-0000-0000 형태로 정리
function formatPhoneInput(raw: string) {
  const d = raw.replace(/\D/g, "").slice(0, 11);
  if (d.length <= 3) return d;
  if (d.length <= 7) return `${d.slice(0, 3)}-${d.slice(3)}`;
  return `${d.slice(0, 3)}-${d.slice(3, 7)}-${d.slice(7)}`;
}

function fmtCountdown(sec: number) {
  const m = Math.floor(sec / 60);
  const s = sec % 60;
  return `${m}:${String(s).padStart(2, "0")}`;
}

type OtpStep = "phone" | "code";

export default function AdminManualSettlementClient({
  nodeUsers,
  middleAdminUsers,
  brandAdminUsers,
  settlements: initialSettlements,
}: Props) {
  const [activeTab, setActiveTab] = useState<TabKey>(VISIBLE_TABS[0] ?? "MIDDLE_ADMIN");
  const [settlements, setSettlements] = useState<Settlement[]>(initialSettlements);
  const [recipientId, setRecipientId] = useState("");
  const [amount, setAmount] = useState("");
  const [memo, setMemo] = useState("");
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState("");
  const [success, setSuccess] = useState("");

  // 휴대폰 문자 인증 모달 상태
  const [otpOpen, setOtpOpen] = useState(false);
  const [otpStep, setOtpStep] = useState<OtpStep>("phone");
  const [otpPhone, setOtpPhone] = useState("");
  const [otpCode, setOtpCode] = useState("");
  const [otpMasked, setOtpMasked] = useState("");
  const [otpExpiresAt, setOtpExpiresAt] = useState<number | null>(null);
  const [otpRemain, setOtpRemain] = useState(0);
  const [otpSending, setOtpSending] = useState(false);
  const [otpError, setOtpError] = useState("");
  const codeInputRef = useRef<HTMLInputElement>(null);

  // 인증번호 남은 시간 카운트다운 (2분)
  useEffect(() => {
    if (!otpExpiresAt) return;
    const tick = () => setOtpRemain(Math.max(0, Math.ceil((otpExpiresAt - Date.now()) / 1000)));
    tick();
    const id = setInterval(tick, 500);
    return () => clearInterval(id);
  }, [otpExpiresAt]);

  const otpExpired = otpStep === "code" && otpExpiresAt !== null && otpRemain <= 0;

  const userOptions: Record<TabKey, UserOption[]> = {
    NODE: nodeUsers,
    MIDDLE_ADMIN: middleAdminUsers,
    BRAND_ADMIN: brandAdminUsers,
  };

  function resetForm() {
    setRecipientId("");
    setAmount("");
    setMemo("");
    setError("");
  }

  function handleTabChange(tab: TabKey) {
    setActiveTab(tab);
    resetForm();
    setSuccess("");
  }

  function openOtpModal() {
    setOtpStep("phone");
    setOtpPhone("");
    setOtpCode("");
    setOtpMasked("");
    setOtpExpiresAt(null);
    setOtpRemain(0);
    setOtpError("");
    setOtpOpen(true);
  }

  function closeOtpModal() {
    if (loading || otpSending) return;
    setOtpOpen(false);
    setOtpExpiresAt(null);
  }

  // 1단계: 폼 검증 후 휴대폰 인증 모달 열기
  function handleSubmit(e: React.FormEvent) {
    e.preventDefault();
    setError("");
    setSuccess("");

    if (!recipientId) { setError("수취인을 선택해주세요."); return; }
    if (!amount || isNaN(Number(amount)) || Number(amount) <= 0) {
      setError("올바른 금액을 입력해주세요.");
      return;
    }
    openOtpModal();
  }

  // 2단계: 허용된 휴대폰 번호로 인증번호 문자 발송
  async function handleSendOtp() {
    setOtpError("");
    const digits = otpPhone.replace(/\D/g, "");
    if (!/^01\d{8,9}$/.test(digits)) {
      setOtpError("휴대폰 번호를 정확히 입력해주세요.");
      return;
    }
    setOtpSending(true);
    try {
      const res = await fetch("/api/admin/manual-settlements/otp", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ phone: digits }),
      });
      const data = await res.json();
      if (!res.ok) throw new Error(data.error || "인증번호 발송에 실패했습니다.");
      setOtpMasked(data.maskedPhone || "");
      setOtpExpiresAt(data.expiresAt ? new Date(data.expiresAt).getTime() : Date.now() + 120_000);
      setOtpCode("");
      setOtpStep("code");
      setTimeout(() => codeInputRef.current?.focus(), 50);
    } catch (err: any) {
      setOtpError(err.message);
    } finally {
      setOtpSending(false);
    }
  }

  // 3단계: 인증번호 검증과 동시에 지급 처리
  async function handleConfirmOtp(e: React.FormEvent) {
    e.preventDefault();
    setOtpError("");
    const code = otpCode.replace(/\D/g, "");
    if (code.length !== 6) { setOtpError("인증번호 6자리를 입력해주세요."); return; }
    if (otpExpired) { setOtpError("인증번호가 만료되었습니다. 다시 발송해주세요."); return; }

    setLoading(true);
    try {
      const res = await fetch("/api/admin/manual-settlements", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          recipientType: activeTab,
          recipientId,
          amount: Number(amount),
          memo: memo || null,
          phone: otpPhone.replace(/\D/g, ""),
          code,
        }),
      });
      const data = await res.json();
      if (!res.ok) {
        // 만료·폐기된 인증번호는 재발송 유도
        if (res.status === 410) setOtpExpiresAt(Date.now());
        throw new Error(data.error || "오류가 발생했습니다.");
      }

      // 새 정산 내역 추가 (optimistic)
      const opts = userOptions[activeTab];
      const user = opts.find((u) => u.id === recipientId);
      const newItem: Settlement = {
        id: data.settlement.id,
        recipientType: activeTab,
        recipientId,
        recipientName: user?.name ?? "-",
        recipientEmail: user?.email ?? "-",
        amount: Number(amount),
        memo: memo || null,
        status: "PAID",
        paidAt: new Date().toISOString(),
        adminName: "-",
        createdAt: new Date().toISOString(),
      };
      setSettlements((prev) => [newItem, ...prev]);
      setSuccess("휴대폰 인증 완료 후 수기 정산이 지급 처리되었습니다.");
      resetForm();
      setOtpOpen(false);
      setOtpExpiresAt(null);
    } catch (err: any) {
      setOtpError(err.message);
    } finally {
      setLoading(false);
    }
  }

  const filteredSettlements = settlements.filter((s) => s.recipientType === activeTab);

  const { pageItems, page, setPage, totalPages } = usePagination(filteredSettlements, 20);

  return (
    <div className="space-y-6">
      {/* 헤더 */}
      <div className="flex items-center gap-3">
        <div className="w-10 h-10 rounded-xl bg-brand-50 flex items-center justify-center">
          <Icon name="Edit" size={20} className="text-gray-700" strokeWidth={1.5} />
        </div>
        <div>
          <h1 className="text-xl font-bold text-gray-900">수기 정산</h1>
          <p className="text-sm text-gray-500">총판 · 파트너 · 브랜드에게 직접 정산금을 지급합니다.</p>
        </div>
      </div>

      {/* 탭 */}
      <div className="flex gap-1 bg-gray-100 rounded-xl p-1 w-fit max-w-full overflow-x-auto scrollbar-hide">
        {VISIBLE_TABS.map((tab) => (
          <button
            key={tab}
            onClick={() => handleTabChange(tab)}
            className={
              "flex-none whitespace-nowrap px-5 py-2 rounded-lg text-sm font-medium transition-all " +
              (activeTab === tab
                ? "bg-white text-gray-900 shadow-sm"
                : "text-gray-500 hover:text-gray-700")
            }
          >
            {TAB_LABELS[tab]}
          </button>
        ))}
      </div>

      <div className="grid grid-cols-1 lg:grid-cols-3 gap-6">
        {/* 정산 입력 폼 */}
        <div className="lg:col-span-1">
          <div className="bg-white rounded-2xl border border-gray-100 p-6 shadow-sm">
            <h2 className="text-base font-semibold text-gray-800 mb-4">
              {TAB_LABELS[activeTab]} 수기 정산 입력
            </h2>
            <form onSubmit={handleSubmit} className="space-y-4">
              <div>
                <label className="block text-xs font-medium text-gray-600 mb-1.5">
                  수취인 선택 <span className="text-red-500">*</span>
                </label>
                <select
                  value={recipientId}
                  onChange={(e) => setRecipientId(e.target.value)}
                  className="w-full border border-gray-200 rounded-lg px-3 py-2 text-sm focus:outline-none focus:ring-2 focus:ring-indigo-300"
                >
                  <option value="">{TAB_LABELS[activeTab]} 선택...</option>
                  {userOptions[activeTab].map((u) => (
                    <option key={u.id} value={u.id}>
                      {u.name} ({u.email})
                    </option>
                  ))}
                </select>
              </div>

              <div>
                <label className="block text-xs font-medium text-gray-600 mb-1.5">
                  정산 금액 (원) <span className="text-red-500">*</span>
                </label>
                <input
                  type="number"
                  min="1"
                  step="1"
                  value={amount}
                  onChange={(e) => setAmount(e.target.value)}
                  placeholder="예: 50000"
                  className="w-full border border-gray-200 rounded-lg px-3 py-2 text-sm focus:outline-none focus:ring-2 focus:ring-indigo-300"
                />
                {amount && !isNaN(Number(amount)) && Number(amount) > 0 && (
                  <p className="text-xs text-indigo-600 mt-1">{fmt(Number(amount))}</p>
                )}
              </div>

              <div>
                <label className="block text-xs font-medium text-gray-600 mb-1.5">메모</label>
                <textarea
                  value={memo}
                  onChange={(e) => setMemo(e.target.value)}
                  placeholder="정산 사유나 비고를 입력하세요."
                  rows={3}
                  className="w-full border border-gray-200 rounded-lg px-3 py-2 text-sm focus:outline-none focus:ring-2 focus:ring-indigo-300 resize-none"
                />
              </div>

              {error && (
                <div className="flex items-center gap-2 text-red-600 text-sm bg-red-50 rounded-lg px-3 py-2">
                  <Icon name="Warning" size={14} strokeWidth={1.5} />
                  {error}
                </div>
              )}
              {success && (
                <div className="flex items-center gap-2 text-green-700 text-sm bg-green-50 rounded-lg px-3 py-2">
                  <Icon name="Check" size={14} strokeWidth={1.5} />
                  {success}
                </div>
              )}

              <button
                type="submit"
                disabled={loading}
                className="w-full bg-indigo-600 hover:bg-indigo-700 disabled:opacity-50 text-white text-sm font-medium py-2.5 rounded-lg transition-colors"
              >
                {loading ? "처리 중..." : "휴대폰 인증 후 지급 처리"}
              </button>
            </form>
          </div>
        </div>

        {/* 정산 내역 테이블 */}
        <div className="lg:col-span-2">
          <div className="bg-white rounded-2xl border border-gray-100 shadow-sm overflow-hidden">
            <div className="px-6 py-4 border-b border-gray-100">
              <h2 className="text-base font-semibold text-gray-800">
                {TAB_LABELS[activeTab]} 수기 정산 내역
                <span className="ml-2 text-sm font-normal text-gray-400">
                  ({filteredSettlements.length}건)
                </span>
              </h2>
            </div>
            {filteredSettlements.length === 0 ? (
              <div className="py-16 text-center text-sm text-gray-400">
                수기 정산 내역이 없습니다.
              </div>
            ) : (
              <>
              {/* 모바일(md 미만): 카드 리스트 */}
              <div className="md:hidden">
                <div className="divide-y divide-gray-100">
                  {pageItems.map((s) => (
                    <div key={s.id} className="px-4 py-3.5">
                      <div className="flex items-start justify-between gap-2 mb-1.5">
                        <div className="min-w-0">
                          <p className="text-[14px] font-bold text-gray-900 truncate">{s.recipientName}</p>
                          <p className="text-[11px] text-gray-400 truncate">{s.recipientEmail}</p>
                        </div>
                        <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded-full text-[11px] font-medium bg-green-50 text-green-700 flex-shrink-0">
                          <Icon name="Check" size={11} strokeWidth={2} />
                          지급완료
                        </span>
                      </div>
                      <p className="text-[17px] font-bold text-gray-900 mb-1.5">{fmt(s.amount)}</p>
                      <div className="space-y-1 text-[12px]">
                        <div className="flex gap-2">
                          <span className="w-11 flex-shrink-0 text-gray-400">지급일</span>
                          <span className="text-gray-600">{fmtDate(s.paidAt)}</span>
                        </div>
                        {s.memo && (
                          <div className="flex gap-2">
                            <span className="w-11 flex-shrink-0 text-gray-400">메모</span>
                            <span className="min-w-0 text-gray-500 break-words">{s.memo}</span>
                          </div>
                        )}
                      </div>
                    </div>
                  ))}
                </div>
                <Pagination currentPage={page} totalPages={totalPages} onPageChange={setPage} />
              </div>

              {/* PC(md 이상): 표 */}
              <div className="hidden md:block overflow-x-auto">
                <table className="w-full text-sm">
                  <thead>
                    <tr className="bg-gray-50 text-xs text-gray-500 font-medium">
                      <th className="px-4 py-3 text-left">수취인</th>
                      <th className="px-4 py-3 text-right">금액</th>
                      <th className="px-4 py-3 text-left">메모</th>
                      <th className="px-4 py-3 text-center">상태</th>
                      <th className="px-4 py-3 text-center">지급일</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-gray-50">
                    {pageItems.map((s) => (
                      <tr key={s.id} className="hover:bg-gray-50 transition-colors">
                        <td className="px-4 py-3">
                          <p className="font-medium text-gray-900">{s.recipientName}</p>
                          <p className="text-xs text-gray-400">{s.recipientEmail}</p>
                        </td>
                        <td className="px-4 py-3 text-right font-semibold text-gray-900">
                          {fmt(s.amount)}
                        </td>
                        <td className="px-4 py-3 text-gray-500 max-w-[160px] truncate">
                          {s.memo || <span className="text-gray-300">-</span>}
                        </td>
                        <td className="px-4 py-3 text-center">
                          <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded-full text-xs font-medium bg-green-50 text-green-700">
                            <Icon name="Check" size={11} strokeWidth={2} />
                            지급완료
                          </span>
                        </td>
                        <td className="px-4 py-3 text-center text-gray-500">
                          {fmtDate(s.paidAt)}
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
                <Pagination currentPage={page} totalPages={totalPages} onPageChange={setPage} />
              </div>
              </>
            )}
          </div>
        </div>
      </div>

      {/* 휴대폰 문자 인증 모달 */}
      {otpOpen && (
        <div
          className="fixed inset-0 z-50 flex items-center justify-center bg-black/40 px-4"
          onClick={closeOtpModal}
        >
          <div
            className="w-full max-w-sm bg-white rounded-2xl shadow-xl p-6"
            onClick={(e) => e.stopPropagation()}
          >
            <div className="flex items-start justify-between mb-4">
              <div>
                <h3 className="text-base font-semibold text-gray-900">지급 전 휴대폰 인증</h3>
                <p className="text-xs text-gray-500 mt-0.5">
                  {otpStep === "phone"
                    ? "허용된 관리자 휴대폰 번호로 인증번호를 발송합니다."
                    : `${otpMasked} 로 발송된 인증번호를 입력하세요.`}
                </p>
              </div>
              <button
                type="button"
                onClick={closeOtpModal}
                className="text-gray-400 hover:text-gray-600 p-1 -mr-1"
                aria-label="닫기"
              >
                <Icon name="Close" size={18} strokeWidth={1.5} />
              </button>
            </div>

            {/* 지급 요약 */}
            <div className="bg-gray-50 rounded-lg px-3 py-2.5 text-xs text-gray-600 mb-4 space-y-0.5">
              <div className="flex justify-between">
                <span className="text-gray-400">수취인</span>
                <span className="font-medium text-gray-800 truncate max-w-[200px]">
                  {userOptions[activeTab].find((u) => u.id === recipientId)?.name ?? "-"}
                </span>
              </div>
              <div className="flex justify-between">
                <span className="text-gray-400">금액</span>
                <span className="font-semibold text-gray-900">{fmt(Number(amount) || 0)}</span>
              </div>
            </div>

            {otpStep === "phone" ? (
              <div className="space-y-3">
                <div>
                  <label className="block text-xs font-medium text-gray-600 mb-1.5">
                    휴대폰 번호 <span className="text-red-500">*</span>
                  </label>
                  <input
                    type="tel"
                    inputMode="numeric"
                    autoFocus
                    value={otpPhone}
                    onChange={(e) => setOtpPhone(formatPhoneInput(e.target.value))}
                    onKeyDown={(e) => { if (e.key === "Enter") { e.preventDefault(); handleSendOtp(); } }}
                    placeholder="010-0000-0000"
                    className="w-full border border-gray-200 rounded-lg px-3 py-2.5 text-sm tracking-wide focus:outline-none focus:ring-2 focus:ring-indigo-300"
                  />
                </div>
                {otpError && (
                  <div className="flex items-center gap-2 text-red-600 text-sm bg-red-50 rounded-lg px-3 py-2">
                    <Icon name="Warning" size={14} strokeWidth={1.5} />
                    {otpError}
                  </div>
                )}
                <button
                  type="button"
                  onClick={handleSendOtp}
                  disabled={otpSending || otpPhone.replace(/\D/g, "").length < 10}
                  className="w-full bg-indigo-600 hover:bg-indigo-700 disabled:opacity-50 text-white text-sm font-medium py-2.5 rounded-lg transition-colors"
                >
                  {otpSending ? "발송 중..." : "인증번호 발송"}
                </button>
              </div>
            ) : (
              <form onSubmit={handleConfirmOtp} className="space-y-3">
                <div>
                  <div className="flex items-center justify-between mb-1.5">
                    <label className="text-xs font-medium text-gray-600">
                      인증번호 <span className="text-red-500">*</span>
                    </label>
                    <span
                      className={
                        "text-xs font-semibold tabular-nums " +
                        (otpExpired ? "text-red-500" : otpRemain <= 30 ? "text-orange-500" : "text-indigo-600")
                      }
                    >
                      {otpExpired ? "만료됨" : `남은 시간 ${fmtCountdown(otpRemain)}`}
                    </span>
                  </div>
                  <input
                    ref={codeInputRef}
                    type="text"
                    inputMode="numeric"
                    autoComplete="one-time-code"
                    maxLength={6}
                    value={otpCode}
                    onChange={(e) => setOtpCode(e.target.value.replace(/\D/g, "").slice(0, 6))}
                    placeholder="6자리 숫자"
                    disabled={otpExpired || loading}
                    className="w-full border border-gray-200 rounded-lg px-3 py-2.5 text-lg text-center tracking-[0.4em] font-semibold focus:outline-none focus:ring-2 focus:ring-indigo-300 disabled:bg-gray-50 disabled:text-gray-400"
                  />
                </div>
                {otpError && (
                  <div className="flex items-center gap-2 text-red-600 text-sm bg-red-50 rounded-lg px-3 py-2">
                    <Icon name="Warning" size={14} strokeWidth={1.5} />
                    {otpError}
                  </div>
                )}
                {otpExpired && (
                  <p className="text-xs text-gray-500">
                    인증번호 유효시간(2분)이 지났습니다. 다시 발송해주세요.
                  </p>
                )}
                <button
                  type="submit"
                  disabled={loading || otpExpired || otpCode.length !== 6}
                  className="w-full bg-indigo-600 hover:bg-indigo-700 disabled:opacity-50 text-white text-sm font-medium py-2.5 rounded-lg transition-colors"
                >
                  {loading ? "처리 중..." : "인증 후 지급 처리"}
                </button>
                <div className="flex items-center justify-between text-xs">
                  <button
                    type="button"
                    onClick={() => { setOtpStep("phone"); setOtpError(""); setOtpExpiresAt(null); }}
                    disabled={loading || otpSending}
                    className="text-gray-500 hover:text-gray-700 disabled:opacity-50"
                  >
                    번호 다시 입력
                  </button>
                  <button
                    type="button"
                    onClick={handleSendOtp}
                    disabled={loading || otpSending}
                    className="text-indigo-600 hover:text-indigo-800 font-medium disabled:opacity-50"
                  >
                    {otpSending ? "발송 중..." : "인증번호 재발송"}
                  </button>
                </div>
              </form>
            )}
          </div>
        </div>
      )}
    </div>
  );
}
