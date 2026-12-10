"use client";

import { Icon } from '@/components/shared/Icon';
import { useState } from "react";
import { useRouter } from "next/navigation";
import {Building2, Loader2, PiggyBank, TrendingUp} from 'lucide-react';
import { useAppDialog } from "@/components/shared/AppDialog";
import { SELLER_SERVICE_NAME } from "@/lib/accountLabels";
import Pagination, { usePagination } from "@/components/shared/Pagination";

const won = (n: number) => n.toLocaleString("ko-KR") + "원";

const STATUS: Record<string, { label: string; color: string }> = {
  REQUESTED: { label: "정산요청", color: "bg-indigo-50 text-indigo-600" },
  APPROVED: { label: "승인됨", color: "bg-blue-50 text-blue-600" },
  PAID: { label: "지급완료", color: "bg-emerald-50 text-emerald-700" },
  REJECTED: { label: "반려됨", color: "bg-red-50 text-red-600" },
};

interface Payout {
  id: string;
  sellerName: string;
  amount: number;
  netAmount: number;
  orderCount: number;
  status: string;
  isBusiness: boolean;
  bizNumber: string | null;
  companyName: string | null;
  bankName: string | null;
  accountNumber: string | null;
  accountHolder: string | null;
  requestedAt: string;
  note: string | null;
}

interface Props {
  totals: {
    totalGrossRevenue: number; // 취소·부분취소 차감 후 누적매출 (= totalSales)
    totalSales: number;
    totalPaidRevenue: number; // 취소 차감 전 결제 누적액
    totalCancelDeducted: number; // 전액취소 + 부분취소 차감액
    pendingTotal: number;
    availableTotal: number;
    requestedTotal: number;
    unpaidApprovedTotal: number;
    paidTotal: number;
    platformRevenue: number;
    businessDays: number;
    carryOverDeficitCount: number;
    /** 이미 출금한 주문의 취소로 생긴 초과 지급분 합계 — 해당 셀러의 다음 정산 확정액에서 차감된다 */
    carryOverDeficitTotal: number;
    /** 위 초과분 중 정산 예정에서 먼저 차감한 금액 — pendingTotal(정산 대기)에 이미 반영됨 */
    scheduledDeductTotal?: number;
  };
  payouts: Payout[];
  /** 몰(K 브랜드몰) 셀러 출금 신청 목록 — K 라이브 박스 셀러 출금과 구분해 아래에 보여 준다 (2026-11-25) */
  mallSection?: React.ReactNode;
}

export default function AdminPayoutSettlement({ totals, payouts, mallSection }: Props) {
  const router = useRouter();
  const { appConfirm, appAlert, appPrompt } = useAppDialog();
  const [busy, setBusy] = useState<string | null>(null);
  const [filter, setFilter] = useState<"all" | "REQUESTED" | "APPROVED" | "PAID" | "REJECTED">("all");

  const call = (body: Record<string, unknown>) =>
    fetch("/api/admin/payouts", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify(body),
    });

  // 지급완료(자동이체): 1) 예금주 조회로 계좌 확인 → 2) 관리자 최종 확인 → 3) 실제 이체 + PAID 전이
  const payAuto = async (p: Payout) => {
    setBusy(p.id);
    try {
      const vres = await call({ payoutId: p.id, action: "pay", step: "verify" });
      const v = await vres.json().catch(() => ({}));
      if (!vres.ok) {
        await appAlert({ title: "이체 확인 실패", message: v.error || "예금주 조회에 실패했습니다.", type: "error" });
        return;
      }
      if (v.status === "PAID") {
        // 과거 이체가 이미 성공한 건 — 서버가 지급완료로 정리함
        await appAlert(v.info || "이미 이체가 완료된 출금건입니다. 지급완료로 정리했습니다.");
        router.refresh();
        return;
      }

      const mismatch = v.holderMatches
        ? ""
        : `\n⚠️ 신청서의 예금주(${p.accountHolder || "-"})와 조회된 예금주가 다릅니다. 반드시 확인 후 진행하세요.`;
      const ok = await appConfirm({
        title: "실제 계좌이체 실행",
        type: "warning",
        confirmText: "이체 실행",
        message:
          `아래 계좌로 실제 이체가 실행되고, 성공 시 지급완료 처리됩니다.\n\n` +
          `예금주 확인: ${v.holderName || "미확인"}${mismatch}\n` +
          `입금계좌: ${v.bankLabel} ${v.accountNumber}\n` +
          `이체금액: ${won(v.transferAmount)} (요청액 ${won(p.amount)} 중 실지급액)` +
          // 신청 후 취소로 확정 정산액이 모자란 경우 — 부족분을 정산 예정 금액에서 먼저 차감하고 지급한다
          (Number(v.scheduledAdvance) > 0
            ? `\n\n⚠ 신청 후 취소로 확정 정산액이 부족해, ${won(Number(v.scheduledAdvance))}은 셀러의 정산 예정 금액에서 먼저 차감하고 지급합니다.`
            : ""),
      });
      if (!ok) return;

      // 예금주 불일치 경고를 보고도 진행한 경우 서버에 명시적으로 전달한다 (서버가 재확인 후 요구함)
      const eres = await call({
        payoutId: p.id,
        action: "pay",
        step: "execute",
        confirmMismatch: v.holderMatches === false,
      });
      const e = await eres.json().catch(() => ({}));
      if (!eres.ok) {
        await appAlert({ title: "이체 처리 안내", message: e.error || "이체에 실패했습니다.", type: "error" });
        router.refresh();
        return;
      }
      await appAlert({
        title: "이체 완료",
        type: "success",
        message: `${won(e.transferAmount ?? v.transferAmount)} 이체가 완료되어 지급완료 처리되었습니다.`,
      });
      router.refresh();
    } finally {
      setBusy(null);
    }
  };

  const act = async (payoutId: string, action: "approve" | "pay" | "reject") => {
    const labels = { approve: "승인", pay: "지급완료 처리", reject: "반려" };
    let note: string | undefined;

    if (action === "reject") {
      // 반려는 사유를 필수로 받는다 — 입력한 사유가 셀러 정산 화면과 알림에 그대로 노출된다.
      const reason = await appPrompt({
        title: "출금요청 반려",
        message: "반려 사유를 입력해 주세요.\n입력한 사유는 셀러 정산 화면에 그대로 표시됩니다.",
        placeholder: "예) 등록된 계좌의 예금주가 일치하지 않습니다. 계좌 정보 수정 후 다시 신청해 주세요.",
        required: true,
        maxLength: 500,
        type: "warning",
        confirmText: "반려하기",
      });
      if (reason === null) return;
      note = reason;
    } else if (action === "pay") {
      // 수동 지급완료 — 실제 이체 없이 상태만 표시 (수동이체(지급대행 확인) 메뉴로 직접 송금한 건의 사후 정리용)
      const ok = await appConfirm({
        title: "이체 없이 지급완료 처리",
        type: "warning",
        confirmText: "지급완료 표시",
        message:
          "실제 계좌이체 없이 상태만 지급완료로 표시합니다.\n수동이체(지급대행 확인) 메뉴에서 이미 직접 이체한 경우에만 사용하세요.",
      });
      if (!ok) return;
    } else {
      const ok = await appConfirm(`이 출금요청을 ${labels[action]} 하시겠습니까?`);
      if (!ok) return;
    }

    setBusy(payoutId);
    try {
      const res = await call({ payoutId, action, note, ...(action === "pay" ? { step: "manual" } : {}) });
      if (!res.ok) {
        const d = await res.json().catch(() => ({}));
        await appAlert(d.error || "처리에 실패했습니다.");
        return;
      }
      router.refresh();
    } finally {
      setBusy(null);
    }
  };

  const list = filter === "all" ? payouts : payouts.filter((p) => p.status === filter);

  const { pageItems, page, setPage, totalPages } = usePagination(list, 20);

  return (
    <div className="animate-fade-in">
      <div className="mb-5">
        <h1 className="text-lg font-bold text-gray-900">정산 관리</h1>
        <p className="text-xs text-gray-400 mt-0.5">라이브 셀러 출금요청 처리 (정산 주기: 결제완료 후 영업일 {totals.businessDays}일)</p>
      </div>

      {/* 요약 카드 — 7개 (모바일 2열, 태블릿 3열, PC 4열) */}
      <div className="grid grid-cols-2 md:grid-cols-3 lg:grid-cols-4 gap-3 mb-5">
        <SummaryCard
          icon={<TrendingUp size={16} className="text-gray-700" />}
          label="총 누적매출"
          sub="결제액 − 취소 − 부분취소"
          value={won(totals.totalGrossRevenue)}
          tone="bg-blue-50"
        />
        <SummaryCard
          icon={<Icon name="Chart" size={16} className="text-gray-700" />}
          label="취소·부분취소 차감액"
          sub={`결제 누적 ${won(totals.totalPaidRevenue)} 중 차감`}
          value={won(totals.totalCancelDeducted)}
          tone="bg-white"
        />
        <SummaryCard
          icon={<Icon name="Clock" size={16} className="text-orange-500" />}
          label={`정산 대기`}
          sub={
            (totals.scheduledDeductTotal ?? 0) > 0
              ? `영업일 ${totals.businessDays}일 미경과 · 취소 차감 -${won(totals.scheduledDeductTotal ?? 0)} 반영`
              : `영업일 ${totals.businessDays}일 미경과`
          }
          value={won(totals.pendingTotal)}
          tone="bg-white"
        />
        <SummaryCard
          icon={<Icon name="Wallet" size={16} className="text-emerald-600" />}
          label="정산 가능액"
          sub={
            totals.carryOverDeficitCount > 0
              ? `출금 초과 ${totals.carryOverDeficitCount}명 · 정산 예정에서 ${won(totals.carryOverDeficitTotal)} 차감`
              : "출금 신청 가능"
          }
          value={won(totals.availableTotal)}
          tone="bg-white"
        />
        <SummaryCard
          icon={<Icon name="Share" size={16} className="text-gray-700" />}
          label="미지급 정산액"
          sub="요청 + 승인 대기"
          value={won(totals.requestedTotal + totals.unpaidApprovedTotal)}
          tone="bg-indigo-50"
        />
        <SummaryCard
          icon={<Icon name="Check" size={16} className="text-emerald-600" />}
          label="지급 완료"
          sub="누적 지급액"
          value={won(totals.paidTotal)}
          tone="bg-blue-50"
        />
        <SummaryCard
          icon={<PiggyBank size={16} className="text-brand-600" />}
          label="플랫폼 수익"
          sub="수수료 − 카드(PG) 수수료 − 파트너·총판 몫"
          value={won(totals.platformRevenue)}
          tone="bg-brand-50"
        />
      </div>

      {/* 몰 셀러 출금 신청(2026-11-25) */}
      {mallSection}

      {/* 출금요청 리스트 */}
      <div id="seller-payouts" className="scroll-mt-20 bg-white rounded-2xl border border-gray-100 overflow-hidden">
        {/* 2026-11-26 모바일 정리: 구분 표시를 앞에 두고 제목을 짧게(한 줄), 상태 필터는 아래 한 줄 칸 나눔 */}
        <div className="px-4 pt-3 pb-3 border-b border-gray-50">
          <h2 className="flex items-center gap-1.5 text-sm font-bold text-gray-900">
            <span className="shrink-0 rounded-full bg-blue-50 px-2 py-0.5 text-[10px] font-semibold text-blue-700">{SELLER_SERVICE_NAME}</span>
            <span className="truncate">라이브 셀러 출금 신청</span>
          </h2>
          <div className="mt-2.5 grid grid-cols-5 gap-1 rounded-xl bg-gray-100 p-1 sm:w-fit sm:grid-cols-[repeat(5,minmax(76px,auto))]" role="tablist" aria-label="출금 신청 상태">
            {(["all", "REQUESTED", "APPROVED", "PAID", "REJECTED"] as const).map((f) => {
              const cnt = f === "all" ? payouts.length : payouts.filter((p) => p.status === f).length;
              return (
                <button
                  key={f}
                  type="button"
                  role="tab"
                  aria-selected={filter === f}
                  onClick={() => setFilter(f)}
                  className={`flex min-w-0 flex-col items-center justify-center rounded-lg px-1 py-1.5 leading-tight transition-colors sm:flex-row sm:gap-1 ${
                    filter === f ? "bg-white text-gray-900 shadow-sm ring-1 ring-gray-200" : "text-gray-500 hover:text-gray-800"
                  }`}
                >
                  <span className="whitespace-nowrap text-[12px] font-semibold">{f === "all" ? "전체" : STATUS[f].label}</span>
                  <span className={`text-[10px] font-semibold ${filter === f ? "text-gray-700" : "text-gray-400"}`}>{cnt}</span>
                </button>
              );
            })}
          </div>
        </div>

        {list.length === 0 ? (
          <div className="text-center py-14 text-gray-400">
            <Icon name="Wallet" size={36} strokeWidth={1.5} className="mx-auto mb-2 opacity-30" />
            <p className="text-xs">출금 신청 내역이 없습니다.</p>
          </div>
        ) : (
          <div className="divide-y divide-gray-50">
            {pageItems.map((p) => {
              const st = STATUS[p.status] || STATUS.REQUESTED;
              return (
                <div key={p.id} className="p-4">
                  <div className="flex items-start justify-between gap-3">
                    <div className="min-w-0 flex-1">
                      <div className="flex items-center gap-2 flex-wrap">
                        <span className="text-sm font-bold text-gray-900">{p.sellerName}</span>
                        <span className={`text-[9px] font-medium px-2 py-0.5 rounded-full ${st.color}`}>{st.label}</span>
                        <span className={`inline-flex items-center gap-0.5 text-[9px] font-medium px-1.5 py-0.5 rounded-full ${p.isBusiness ? "bg-blue-50 text-blue-600" : "bg-orange-50 text-orange-600"}`}>
                          {p.isBusiness ? <Building2 size={9} /> : <Icon name="MyPage" size={9} />}
                          {p.isBusiness ? "사업자" : "개인"}
                        </span>
                        <span className="text-[10px] text-gray-400">{new Date(p.requestedAt).toLocaleDateString("ko-KR")}</span>
                      </div>
                      <p className="text-[11px] text-gray-500 mt-1.5">
                        {p.bankName || "-"} {p.accountNumber || ""} ({p.accountHolder || "-"}) · {p.orderCount}건
                      </p>
                      <p className="text-[11px] text-gray-400 mt-0.5">
                        {p.isBusiness
                          ? `상호 ${p.companyName || "-"} · 사업자번호 ${p.bizNumber || "-"} · 매입 세금계산서 발행 대상`
                          : `주민번호 ${p.bizNumber || "미등록"} · 원천징수 3.3% 적용`}
                      </p>
                      {p.note && (
                        <p className={`text-[10px] mt-1 ${p.status === "REJECTED" ? "text-red-500" : "text-gray-400"}`}>
                          {p.status === "REJECTED" ? "반려사유: " : "비고: "}
                          {p.note}
                        </p>
                      )}
                    </div>
                    <div className="text-right flex-shrink-0">
                      <p className="text-base font-extrabold text-gray-900">{won(p.netAmount)}</p>
                      <p className="text-[9px] text-gray-400">요청액 {won(p.amount)}</p>
                    </div>
                  </div>

                  {/* 처리 버튼 */}
                  {(p.status === "REQUESTED" || p.status === "APPROVED") && (
                    <div className="flex items-center gap-2 mt-3">
                      {p.status === "REQUESTED" && (
                        <button onClick={() => act(p.id, "approve")} disabled={busy === p.id}
                          className="flex-1 inline-flex items-center justify-center gap-1 text-[12px] font-bold py-2 rounded-lg bg-blue-50 text-blue-600 hover:bg-blue-100 disabled:opacity-50">
                          {busy === p.id ? <Loader2 size={13} className="animate-spin" /> : <Icon name="Check" size={13} />} 승인
                        </button>
                      )}
                      <button onClick={() => payAuto(p)} disabled={busy === p.id}
                        className="flex-1 inline-flex items-center justify-center gap-1 text-[12px] font-bold py-2 rounded-lg bg-emerald-500 text-white hover:bg-emerald-600 disabled:opacity-50">
                        {busy === p.id ? <Loader2 size={13} className="animate-spin" /> : <Icon name="Wallet" size={13} />} 이체 후 지급완료
                      </button>
                      <button onClick={() => act(p.id, "pay")} disabled={busy === p.id}
                        title="실제 이체 없이 상태만 지급완료로 표시 (수동이체(지급대행 확인) 메뉴로 직접 송금한 경우)"
                        className="inline-flex items-center justify-center gap-1 text-[12px] font-bold py-2 px-3 rounded-lg bg-gray-100 text-gray-500 hover:bg-gray-200 disabled:opacity-50">
                        이체 없이 지급완료
                      </button>
                      <button onClick={() => act(p.id, "reject")} disabled={busy === p.id}
                        className="inline-flex items-center justify-center gap-1 text-[12px] font-bold py-2 px-3 rounded-lg bg-red-50 text-red-600 hover:bg-red-100 disabled:opacity-50">
                        <Icon name="Close" size={13} /> 반려
                      </button>
                    </div>
                  )}
                </div>
              );
            })}
            <Pagination currentPage={page} totalPages={totalPages} onPageChange={setPage} />
          </div>
        )}
      </div>
    </div>
  );
}

function SummaryCard({ icon, label, sub, value, tone }: { icon: React.ReactNode; label: string; sub?: string; value: string; tone: string }) {
  return (
    <div className={`${tone} rounded-2xl border border-gray-100 p-4`}>
      <div className="flex items-center gap-1.5 mb-0.5">
        {icon}
        <span className="text-[10px] text-gray-400 leading-tight font-semibold">{label}</span>
      </div>
      {sub && <p className="text-[9px] text-gray-400 mb-1 leading-tight">{sub}</p>}
      <p className="text-lg font-extrabold text-gray-900">{value}</p>
    </div>
  );
}
