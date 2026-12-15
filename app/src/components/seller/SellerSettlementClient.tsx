"use client";

import { Icon } from '@/components/shared/Icon';
import { PLATFORM_INFO } from "@/lib/platformInfo";
import { useState, useMemo } from "react";
import { useRouter } from "next/navigation";
import { X, Building2, Layers, XCircle } from 'lucide-react';
import { useAppDialog } from "@/components/shared/AppDialog";
import Pagination, { usePagination } from "@/components/shared/Pagination";
import { FilterPillGroup } from "@/components/shared/OrderFilterBar";
import { isKoreanHoliday } from "@/lib/businessDays";
import { calcPayoutBreakdown } from "@/lib/payout";
import { BANK_CODES } from "@/lib/bankCodes";
import { SELLER_FEE_ON_PAID_AMOUNT } from "@/lib/accountLabels";
import type { SellerSettlementSummary, SettlementOrder, PayoutSummary } from "@/lib/settlement";
import { formatPrice, fmtDate as fmtYmd, fmtMonthDay } from "@/lib/format";
import { getPayoutStatus, type StatusTone } from "@/lib/statusLabels";
import { PageHeader } from "@/components/ui/PageHeader";
import { StatusBadge } from "@/components/ui/StatusBadge";
import { Button, buttonClass } from "@/components/ui/Button";
import { Modal, ModalActions } from "@/components/ui/Modal";
import { EmptyState } from "@/components/ui/States";
import { useToast } from "@/components/ui/Toast";

/** 출금 상태 라벨·색 — lib/statusLabels 공용 맵(요청됨/승인됨/지급 완료/반려). 목록에 없는 값은 원래 값을 그대로 보여 준다 */
const payoutStatusInfo = (status: string) => getPayoutStatus(status || "확인중");

// 캘린더/상세용 출금 상태 그룹 표시 — 진행 중(대기) · 완료(성공) · 반려·취소(위험)
// 라벨은 출금 요청 내역과 같은 이름을 쓴다 — 화면마다 말이 다르면 헷갈린다
const payoutCalendarStatus = (status: string): { label: string; tone: StatusTone } => {
  const label = payoutStatusInfo(status).label;
  if (status === "PAID" || status === "COMPLETED") return { label, tone: "success" };
  if (status === "REJECTED" || status === "CANCELLED") return { label, tone: "danger" };
  // REQUESTED / PENDING / PROCESSING / APPROVED 등 진행 중 상태
  return { label, tone: "pending" };
};

/** 캘린더 칸 금액 — 모바일 좁은 칸에서는 만원 단위로 줄인다 (예: 1,234,000 → 123만) */
const shortWon = (n: number) => {
  const v = Math.round(n);
  // 만원 단위 축약 — 내림 대신 소수 1자리 반올림(19,999원 → 2만, 15,000원 → 1.5만)
  if (Math.abs(v) >= 10000) {
    const man = Math.round(v / 1000) / 10;
    return `${man.toLocaleString("ko-KR", { maximumFractionDigits: 1 })}만`;
  }
  return `${v.toLocaleString("ko-KR")}원`;
};
/** 캘린더 금액 — 모바일은 축약, sm 이상은 기존처럼 원 단위 전체 */
const CalAmount = ({ n }: { n: number }) => (
  <>
    <span className="sm:hidden">{shortWon(n)}</span>
    <span className="hidden sm:inline">{Math.round(n).toLocaleString("ko-KR")}원</span>
  </>
);

/** 주민등록번호 입력 — 숫자만 남기고 6자리 뒤에 하이픈 (최대 13자리) */
const formatRrn = (raw: string) => {
  const d = raw.replace(/[^0-9]/g, "").slice(0, 13);
  return d.length > 6 ? `${d.slice(0, 6)}-${d.slice(6)}` : d;
};

const WEEKDAYS = ["일", "월", "화", "수", "목", "금", "토"];

const ymdOf = (y: number, m: number, d: number) =>
  `${y}-${String(m + 1).padStart(2, "0")}-${String(d).padStart(2, "0")}`;

// "10월 8일" (KST) — 공용 형식
const fmtDate = (iso: string) => fmtMonthDay(iso);

interface Props {
  summary: SellerSettlementSummary;
  shopName: string;
  defaultAccountHolder: string;
  defaultIsBusiness: boolean;
  // 설정(셀러 정보 · 정산 계좌)에 등록해 둔 값 — 출금 폼 초기값으로 채운다
  defaultCompanyName?: string;
  defaultBizNumber?: string;
  defaultBankName?: string;
  defaultAccountNumber?: string;
  // 읽기 전용(브랜드/파트너): 출금 요청/내역 숨기고 정산 조회만 표시
  readOnly?: boolean;
  title?: string;
  // 출금 수수료율(%) — 최고관리자 설정값(Setting: payoutFeeRate), 없으면 0
  payoutFeeRate?: number;
}

export default function SellerSettlementClient({
  summary,
  shopName,
  defaultAccountHolder,
  defaultIsBusiness,
  defaultCompanyName = "",
  defaultBizNumber = "",
  defaultBankName = "",
  defaultAccountNumber = "",
  readOnly = false,
  title = "정산 내역",
  payoutFeeRate = 0,
}: Props) {
  const { appAlert } = useAppDialog();
  const toast = useToast();
  const router = useRouter();

  const today = new Date();
  const [viewYear, setViewYear] = useState(today.getFullYear());
  const [viewMonth, setViewMonth] = useState(today.getMonth());
  const [selectedYmd, setSelectedYmd] = useState<string | null>(null);
  const [showRequest, setShowRequest] = useState(false);
  const [submitting, setSubmitting] = useState(false);
  const [showScheduledDetail, setShowScheduledDetail] = useState(false);
  const [payoutFilter, setPayoutFilter] = useState<"all" | "REQUESTED" | "APPROVED" | "PAID" | "REJECTED">("all");

  // 출금 요청 폼 상태
  const [reqAmount, setReqAmount] = useState<string>("");
  // 사업자 여부는 셀러 프로필 값으로 고정된다(서버도 프로필 기준으로만 판단).
  // 여기서 임의로 바꿀 수 있으면 화면의 원천징수 미리보기가 실제 지급액과 어긋난다.
  const reqIsBusiness = defaultIsBusiness;
  // 개인 셀러는 이 칸이 주민등록번호(13자리)다. 프로필에 사업자번호 등 다른 형식이 남아 있으면
  // 13자리 검사에 걸려 처음부터 출금 요청이 막히므로 빈칸으로 시작한다.
  const [reqBizNumber, setReqBizNumber] = useState(() =>
    defaultIsBusiness || (defaultBizNumber ?? "").replace(/[^0-9]/g, "").length === 13
      ? defaultBizNumber
      : "",
  );
  const [reqCompanyName, setReqCompanyName] = useState(defaultCompanyName);
  const [reqBankName, setReqBankName] = useState(defaultBankName);
  const [reqAccountNumber, setReqAccountNumber] = useState(defaultAccountNumber);
  const [reqAccountHolder, setReqAccountHolder] = useState(defaultAccountHolder || "");
  const [reqAgreed, setReqAgreed] = useState(false);

  // 설정의 은행명은 자유 입력이라 목록에 없는 값일 수 있다. 그대로 두면 select가 빈칸으로
  // 보여 저장해 둔 계좌가 사라진 것처럼 되므로, 목록에 없으면 옵션으로 추가한다.
  const bankOptions = useMemo(() => {
    // 송금에 쓰는 금융기관 코드표(lib/bankCodes)와 같은 목록을 쓴다
    const banks = BANK_CODES.map((b) => b.name);
    return defaultBankName && !banks.includes(defaultBankName) ? [defaultBankName, ...banks] : banks;
  }, [defaultBankName]);

  // 정산일 당일 0시~낮 12시(KST): 정산은 확정으로 보여 주되 출금은 12시부터 (2026-11-19 결정).
  // 셀러 화면에서만 구분한다 — 브랜드·파트너(readOnly)는 12시까지 그냥 정산 예정으로 둔다.
  const isReleasePending = (o: SettlementOrder) => !readOnly && !!o.releasePending;
  const releasePendingTotal = readOnly ? 0 : Math.max(0, summary.releasePendingTotal ?? 0);
  // 금액 계산은 서버 그대로(releasePending 은 scheduledTotal 에 포함) — 화면 표시용으로만 나눈다.
  const scheduledDisplay = Math.max(0, summary.scheduledTotal - releasePendingTotal);
  // 출금 후 취소 부족분(carryOverDeficit)은 가장 먼저 확정되는 "오늘 12시" 금액에서 먼저 빠진다.
  const todayReleaseNet = Math.max(0, releasePendingTotal - summary.carryOverDeficit);
  const deficitOnScheduled = Math.max(0, summary.carryOverDeficit - releasePendingTotal);
  const scheduledDisplayNet = Math.max(0, scheduledDisplay - deficitOnScheduled);

  // 날짜별 집계: 판매일 기준 / 정산 확정(도래) 기준 / 정산 예정(미도래) 기준 / 취소 진행중
  const { salesByDate, confirmedByDate, pendingByDate, cancelPendingByDate } = useMemo(() => {
    const sales = new Map<string, { count: number; gross: number; orders: SettlementOrder[] }>();
    const confirmed = new Map<string, { count: number; amount: number; orders: SettlementOrder[] }>();
    const pending = new Map<string, { count: number; amount: number; orders: SettlementOrder[] }>();
    const cancelPending = new Map<string, { count: number; amount: number; orders: SettlementOrder[] }>();
    for (const o of summary.orders) {
      const s = sales.get(o.saleYmd) ?? { count: 0, gross: 0, orders: [] };
      s.count++; s.gross += o.grossAmount; s.orders.push(o);
      sales.set(o.saleYmd, s);

      // 취소 진행중 → cancelPendingByDate (정산 예정과 섞지 않는다)
      // 정산일 도래(available=true) → confirmedByDate, 미도래(예정) → pendingByDate
      const target = o.cancelPending ? cancelPending : o.available || isReleasePending(o) ? confirmed : pending;
      const a = target.get(o.settlementYmd) ?? { count: 0, amount: 0, orders: [] };
      a.count++; a.amount += o.settlementAmount; a.orders.push(o);
      target.set(o.settlementYmd, a);
    }
    return { salesByDate: sales, confirmedByDate: confirmed, pendingByDate: pending, cancelPendingByDate: cancelPending };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [summary.orders, readOnly]);

  // 날짜별 출금 신청 집계 (요청일 기준) — 캘린더에 빨간 계열로 표시.
  // 반려건은 실제로 빠져나가지 않은 돈이므로 출금 금액(amount) 합계에서 제외하고
  // rejectedAmount 로 따로 집계해 별도 마커로 보여준다.
  const payoutsByDate = useMemo(() => {
    const map = new Map<
      string,
      { count: number; amount: number; rejectedAmount: number; rejectedCount: number; payouts: PayoutSummary[] }
    >();
    for (const p of summary.payouts) {
      const d = new Date(p.requestedAt);
      const ymd = ymdOf(d.getFullYear(), d.getMonth(), d.getDate());
      const cur = map.get(ymd) ?? { count: 0, amount: 0, rejectedAmount: 0, rejectedCount: 0, payouts: [] };
      cur.count++;
      if (p.status === "REJECTED") {
        cur.rejectedCount++;
        cur.rejectedAmount += p.amount;
      } else {
        cur.amount += p.amount;
      }
      cur.payouts.push(p);
      map.set(ymd, cur);
    }
    return map;
  }, [summary.payouts]);

  // 캘린더 격자
  const calendarCells = useMemo(() => {
    const firstDow = new Date(viewYear, viewMonth, 1).getDay();
    const daysInMonth = new Date(viewYear, viewMonth + 1, 0).getDate();
    const cells: ({ day: number; ymd: string } | null)[] = [];
    for (let i = 0; i < firstDow; i++) cells.push(null);
    for (let d = 1; d <= daysInMonth; d++) cells.push({ day: d, ymd: ymdOf(viewYear, viewMonth, d) });
    return cells;
  }, [viewYear, viewMonth]);

  const todayYmd = ymdOf(today.getFullYear(), today.getMonth(), today.getDate());

  const selectedSales = selectedYmd ? salesByDate.get(selectedYmd) : undefined;
  const selectedConfirmed = selectedYmd ? confirmedByDate.get(selectedYmd) : undefined;
  const selectedPending = selectedYmd ? pendingByDate.get(selectedYmd) : undefined;
  const selectedCancelPending = selectedYmd ? cancelPendingByDate.get(selectedYmd) : undefined;
  const selectedPayouts = selectedYmd ? payoutsByDate.get(selectedYmd) : undefined;

  const prevMonth = () => {
    setSelectedYmd(null);
    if (viewMonth === 0) { setViewYear((y) => y - 1); setViewMonth(11); }
    else setViewMonth((m) => m - 1);
  };
  const nextMonth = () => {
    setSelectedYmd(null);
    if (viewMonth === 11) { setViewYear((y) => y + 1); setViewMonth(0); }
    else setViewMonth((m) => m + 1);
  };

  // 이번 달 합계 (캘린더 상단 요약)
  const monthTotals = useMemo(() => {
    const prefix = `${viewYear}-${String(viewMonth + 1).padStart(2, "0")}`;
    let sales = 0, avail = 0, scheduled = 0, cancelPending = 0, payout = 0;
    for (const [ymd, v] of salesByDate) if (ymd.startsWith(prefix)) sales += v.gross;
    for (const [ymd, v] of confirmedByDate) if (ymd.startsWith(prefix)) avail += v.amount;
    for (const [ymd, v] of pendingByDate) if (ymd.startsWith(prefix)) scheduled += v.amount;
    for (const [ymd, v] of cancelPendingByDate) if (ymd.startsWith(prefix)) cancelPending += v.amount;
    for (const [ymd, v] of payoutsByDate) if (ymd.startsWith(prefix)) payout += v.amount;
    return { sales, avail, scheduled, cancelPending, payout };
  }, [viewYear, viewMonth, salesByDate, confirmedByDate, pendingByDate, cancelPendingByDate, payoutsByDate]);

  // 정산 예정(정산일 도래 전) 주문을 A타입(내 상품)/B타입(신청상품)으로 구분
  // + 정산일이 도래해 출금 가능 금액을 구성하는 주문(available)도 함께 뽑는다.
  //   (이 목록이 없으면 셀러가 헤드라인의 "출금 가능 금액"이 어디서 나온 값인지 확인할 수 없다)
  const scheduledDetail = useMemo(() => {
    // 취소 진행중 주문은 '정산 예정'이 아니라 곧 빠질 돈이므로 따로 모은다.
    const cancelPending = summary.orders.filter((o) => o.cancelPending);
    const scheduled = summary.orders.filter((o) => !o.available && !o.cancelPending && !isReleasePending(o));
    const typeA = scheduled.filter((o) => o.productType === "seller");
    const typeB = scheduled.filter((o) => o.productType === "supply" || o.productType === "mixed");
    const orderName = (o: SettlementOrder) =>
      (o.productNames && o.productNames.length > 0 ? o.productNames.join(", ") : null) ||
      "일반 판매";
    // 정산액이 0원인 건(공급가와 판매가가 같아 마진이 없는 주문 등)은 목록에서 제외하지 않는다.
    // 합계와 목록이 어긋나 보이지 않도록 그대로 노출한다.
    const confirmed = summary.orders
      .filter((o) => o.available || isReleasePending(o))
      .sort((a, b) => new Date(b.settlementDate).getTime() - new Date(a.settlementDate).getTime());
    const confirmedTotal = confirmed.reduce((sum, o) => sum + o.settlementAmount, 0);
    return { typeA, typeB, orderName, confirmed, confirmedTotal, cancelPending };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [summary.orders, readOnly]);

  // 입력한 출금 금액 파싱 및 초과 여부
  const parsedAmount = Math.floor(Number(reqAmount.replace(/[^0-9]/g, "")));
  const amountValid = Number.isFinite(parsedAmount) && parsedAmount > 0;
  const amountOver = amountValid && parsedAmount > summary.withdrawableAmount;
  const effectiveAmount = amountValid ? parsedAmount : 0;

  // 수수료/원천징수 차감 내역 (서버와 동일한 공식 — 출금 요청 유형 기준)
  const breakdown = calcPayoutBreakdown(effectiveAmount, payoutFeeRate, reqIsBusiness);

  const handleSubmit = async () => {
    setSubmitting(true);
    try {
      const res = await fetch("/api/seller/payouts", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          bizNumber: reqBizNumber,
          companyName: reqCompanyName,
          bankName: reqBankName,
          accountNumber: reqAccountNumber,
          accountHolder: reqAccountHolder,
          agreedDisclaimer: reqAgreed,
          amount: parsedAmount,
        }),
      });
      const data = await res.json().catch(() => ({}));
      if (!res.ok) {
        await appAlert({ message: data.error || "출금 요청에 실패했습니다.", type: "warning" });
        return;
      }
      toast.success(`출금 요청이 접수되었습니다. (${formatPrice(data.payout.amount)}) 관리자 승인 후 지급됩니다.`);
      setShowRequest(false);
      setReqAgreed(false);
      router.refresh();
    } catch {
      await appAlert({ message: "출금 요청 중 오류가 발생했습니다.", type: "warning" });
    } finally {
      setSubmitting(false);
    }
  };

  // 개인(비사업자)은 주민등록번호 13자리가 모두 들어가야 한다
  const rrnDigits = reqBizNumber.replace(/[^0-9]/g, "").length;
  const rrnIncomplete = !reqIsBusiness && reqBizNumber.trim() !== "" && rrnDigits !== 13;

  // 출금 요청 버튼이 꺼져 있는 이유 — 위에서부터 첫 번째로 안 채워진 것 하나만 안내한다
  const submitBlockReason: string | null = !amountValid
    ? "출금할 금액을 입력해 주세요."
    : amountOver
      ? "출금 가능 금액을 초과했습니다."
      : reqIsBusiness && !reqCompanyName
        ? "상호명을 입력해 주세요."
        : !reqBizNumber
          ? reqIsBusiness ? "사업자등록번호를 입력해 주세요." : "주민등록번호를 입력해 주세요."
          : rrnIncomplete
            ? "주민등록번호 13자리를 모두 입력해 주세요."
            : !reqBankName
              ? "은행을 선택해 주세요."
              : !reqAccountHolder
                ? "예금주를 입력해 주세요."
                : !reqAccountNumber
                  ? "계좌번호를 입력해 주세요."
                  : !reqIsBusiness && !reqAgreed
                    ? "원천징수 안내에 동의해 주세요."
                    : null;

  const canSubmit =
    reqBankName && reqAccountNumber && reqAccountHolder && reqBizNumber &&
    amountValid && !amountOver && !rrnIncomplete &&
    (reqIsBusiness ? reqCompanyName : reqAgreed);

  // 출금 요청 내역 상태 필터 (전체/요청됨/승인됨/지급완료/반려됨)
  const payoutCounts = useMemo(() => {
    const c: Record<string, number> = { all: summary.payouts.length, REQUESTED: 0, APPROVED: 0, PAID: 0, REJECTED: 0 };
    // 목록에 없는 상태값도 빠짐없이 센다
    for (const p of summary.payouts) c[p.status] = (c[p.status] ?? 0) + 1;
    return c;
  }, [summary.payouts]);

  const filteredPayouts = useMemo(
    () => (payoutFilter === "all" ? summary.payouts : summary.payouts.filter((p) => p.status === payoutFilter)),
    [summary.payouts, payoutFilter],
  );

  // 반려된 출금 중 가장 최근 건 — 상단 안내 배너에 사유를 노출한다
  const latestRejected = useMemo(
    () => summary.payouts.find((p) => p.status === "REJECTED"),
    [summary.payouts],
  );

  // 출금 요청 내역 페이지네이션 (페이지당 20건)
  const { pageItems: payoutPageItems, page: payoutPage, setPage: setPayoutPage, totalPages: payoutTotalPages } = usePagination(filteredPayouts, 20);

  return (
    <>
      {/* Header */}
      <PageHeader
        title={title}
        description={`판매 수수료율 ${summary.commissionRate}% (부가세 포함) · 정산 확정 ${summary.settleRuleText ?? `판매 후 영업일 ${summary.businessDays}일`}`}
      />

      {/* ★ 정산 가능 금액 (메인 카드 + 출금요청) */}
      <div className="bg-brand-600 rounded-2xl p-5 text-white mb-4 relative overflow-hidden">
        <div className="absolute top-0 right-0 w-32 h-32 bg-white/10 rounded-full -translate-y-8 translate-x-8" />
        <div className="relative">
          <div className="flex items-center gap-2 mb-1">
            <Icon name="Wallet" size={16} className="opacity-80" />
            <span className="text-sm font-medium opacity-80">{readOnly ? "정산 가능 금액" : "출금 가능 금액"}</span>
          </div>
          <p className="text-3xl font-extrabold mt-1">{formatPrice(readOnly ? summary.availableTotal : summary.withdrawableAmount)}</p>
          {!readOnly && todayReleaseNet > 0 && (
            <p className="text-[12px] font-semibold mt-1">
              오늘 정산확정 {formatPrice(todayReleaseNet)} · 낮 12시 이후 출금 신청이 가능해요
            </p>
          )}
          {summary.manualAdjustment !== 0 && (
            <p className="text-[11px] opacity-90 mt-1">
              관리자 조정 {summary.manualAdjustment > 0 ? "+" : ""}{formatPrice(summary.manualAdjustment)} 반영됨 (취소 회수 등)
            </p>
          )}
          {!readOnly && summary.inProgressAmount > 0 && (
            <p className="text-[11px] opacity-90 mt-1">
              {formatPrice(summary.inProgressAmount)} 출금 진행 중입니다. 진행 중인 금액은 출금 가능금액에서 제외되며, 반려 시 다시 포함됩니다.
            </p>
          )}
          <div className="flex items-center gap-3 mt-2 text-[11px] opacity-80">
            <span>
              판매 수수료 {summary.commissionRate}% (부가세 포함) 차감 후 · 정산 예정 {formatPrice(scheduledDisplay)}
              {summary.cancelPendingTotal > 0 && <> · 취소 진행중 {formatPrice(summary.cancelPendingTotal)}</>}
              {summary.carryOverDeficit > 0 && <> · 다음 정산 차감 -{formatPrice(summary.carryOverDeficit)}</>}
            </span>
          </div>
          {!readOnly && (
            <Button
              variant="dark"
              size="lg"
              fullWidth
              className="mt-4"
              icon={<Icon name="Share" size={15} />}
              onClick={() => { setReqAmount(String(summary.withdrawableAmount)); setShowRequest(true); }}
              disabled={summary.withdrawableAmount <= 0}
            >
              출금 요청하기
            </Button>
          )}
          {!readOnly && summary.withdrawableAmount <= 0 && (
            <p className="mt-2 text-[11px] opacity-90 text-center">
              {todayReleaseNet > 0
                ? "오늘 정산확정 금액은 낮 12시 이후 출금 신청이 가능해요."
                : summary.carryOverDeficit > 0
                ? `출금 신청·지급 후 취소된 ${formatPrice(summary.carryOverDeficit)}은 정산 예정 금액에서 먼저 차감됩니다.`
                : summary.inProgressAmount > 0
                  ? "진행 중인 출금이 반려되거나 새 정산이 확정되면 다시 요청할 수 있습니다."
                  : "정산일이 지난 금액이 생기면 출금을 요청할 수 있습니다."}
            </p>
          )}
        </div>
      </div>

      {/* 정산 예정 / 진행중 요약 */}
      <div className={`grid ${readOnly ? "grid-cols-1" : "grid-cols-2"} gap-2.5 mb-3`}>
        {/* 결제취소 요청~승인 전 주문. 취소가 확정되면 사라지는 돈이라 '정산 예정'과 구분해 보여준다.
            (예전엔 정산 예정에 섞여 "판매가 없는데 정산 예정이 생겼다"는 문의가 있었다) */}
        {summary.cancelPendingTotal > 0 && (
          <div className={`bg-white rounded-xl border border-rose-100 p-3.5 ${readOnly ? "" : "col-span-2"}`}>
            <div className="flex items-center gap-1.5 mb-1">
              <Icon name="OrderCancelled" size={13} className="text-rose-500" />
              <span className="text-[10px] text-gray-400">취소 진행중 금액</span>
            </div>
            <p className="text-base font-bold text-rose-600">{formatPrice(summary.cancelPendingTotal)}</p>
            <p className="text-[10px] text-gray-400 mt-0.5">
              결제취소 요청 {scheduledDetail.cancelPending.length}건 · 취소 승인 시 정산에서 제외되며, 철회 시 다시 포함됩니다
            </p>
          </div>
        )}
        {/* 이미 출금(지급·진행 중)한 주문이 나중에 취소되면 출금 가능 금액은 0 아래로 내려갈 수 없으므로
            그 차액(carryOverDeficit)은 다음에 정산이 확정되는 금액에서 먼저 빠진다.
            이걸 보여주지 않으면 "취소 승인됐는데 정산 예정 금액이 그대로"라는 문의가 온다(2026-10-29 테스트샵). */}
        {summary.carryOverDeficit > 0 && (
          <div className={`bg-white rounded-xl border border-rose-200 p-3.5 ${readOnly ? "" : "col-span-2"}`}>
            <div className="flex items-center gap-1.5 mb-1">
              <Icon name="OrderCancelled" size={13} className="text-rose-500" />
              <span className="text-[10px] text-gray-400">정산 예정에서 차감</span>
            </div>
            <p className="text-base font-bold text-rose-600 tabular-nums">-{formatPrice(summary.carryOverDeficit)}</p>
            <p className="text-[10px] text-gray-400 mt-0.5 leading-relaxed">
              출금 신청·지급 후 주문이 취소(부분취소)되어 돌려받아야 할 금액입니다. 정산 예정 금액에서 먼저 차감되며,
              정산 예정 금액 {formatPrice(scheduledDisplay)} 중 실제 출금 가능해지는 금액은{" "}
              <b className="text-gray-600">{formatPrice(scheduledDisplayNet)}</b> 입니다.
            </p>
          </div>
        )}
        {/* 좁은 화면에서 라벨이 한 글자씩 세로로 접히지 않게 — 라벨은 줄바꿈 금지, 버튼은 다음 줄로 내려갈 수 있게 */}
        <div className="bg-white rounded-xl border border-brand-100 p-3.5 min-w-0">
          <div className="flex flex-wrap items-center justify-between gap-1.5 mb-1">
            <span className="flex items-center gap-1.5 whitespace-nowrap">
              <Icon name="Clock" size={13} className="shrink-0" />
              <span className="text-[11px] text-gray-500 whitespace-nowrap">정산 예정 금액</span>
            </span>
            <button
              type="button"
              onClick={() => setShowScheduledDetail(true)}
              className={buttonClass("secondary", "sm", { className: "h-7 px-2 text-[11px] whitespace-nowrap" })}
            >
              <Icon name="File" size={12} /> 상세 보기
            </button>
          </div>
          <p className="text-base font-bold text-brand-700 tabular-nums">{formatPrice(scheduledDisplay)}</p>
          {deficitOnScheduled > 0 ? (
            <p className="text-[11px] text-gray-400 mt-0.5">
              차감 예정 <span className="text-rose-500">-{formatPrice(deficitOnScheduled)}</span> → 실수령 예정{" "}
              <b className="text-gray-600">{formatPrice(scheduledDisplayNet)}</b>
            </p>
          ) : (
            <p className="text-[11px] text-gray-400 mt-0.5">정산 확정 전 · 공급가 출금 예정</p>
          )}
        </div>
        {!readOnly && (
          <div className="bg-white rounded-xl border border-sky-100 p-3.5 min-w-0">
            <div className="flex items-center gap-1.5 mb-1 whitespace-nowrap">
              <Icon name="Share" size={13} className="shrink-0" />
              <span className="text-[11px] text-gray-500">출금 진행 중</span>
            </div>
            <p className="text-base font-bold text-sky-700 tabular-nums">{formatPrice(summary.inProgressAmount)}</p>
            <p className="text-[11px] text-gray-400 mt-0.5">요청·승인 (지급 완료 시 0)</p>
          </div>
        )}
      </div>

      {/* 계좌이체 주문서 — 정산과 무관한 참고 금액 (모니터링 전용) */}
      {summary.accountDepositTotal > 0 && (
        <div className="bg-white rounded-xl border border-sky-200 p-3.5 mb-5">
          <div className="flex items-start justify-between gap-2">
            <div className="min-w-0">
              <p className="text-[11px] font-bold text-sky-700 flex items-center gap-1.5">
                <Icon name="Wallet_icon" size={13} /> 계좌입금 금액
                <span className="px-1.5 py-0.5 rounded-full bg-sky-50 text-sky-600 text-[10px] font-bold">
                  정산 대상 아님
                </span>
              </p>
              <p className="text-[10px] text-gray-400 mt-1 leading-relaxed">
                계좌이체 주문서로 <b className="text-gray-500">사장님 계좌에 직접 입금</b>된 금액입니다.
                <br />
                K LIVE BOX를 거치지 않으므로 위 출금 가능 금액에는 들어가지 않습니다.
              </p>
            </div>
            <div className="text-right shrink-0">
              <p className="text-base font-bold text-sky-700">
                {formatPrice(summary.accountDepositTotal)}
              </p>
              <p className="text-[10px] text-gray-400 mt-0.5">{summary.accountDepositCount}건</p>
            </div>
          </div>
        </div>
      )}

      {/* 2026-12-08 K 라이브 박스: 파트너·에이전시 채널 방송에 진행 셀러로 나와 받은 출연 수수료 — 다른 수입과 함께 같은 정산일에 지급 */}
      {summary.orders.some((o) => o.kind === "APPEARANCE") && (
        <div className="bg-white rounded-xl border border-indigo-200 p-3.5 mb-5" data-testid="appearance-fee-card">
          <div className="flex items-start justify-between gap-2">
            <div className="min-w-0">
              <p className="text-[11px] font-bold text-indigo-700">파트너·에이전시 채널 출연 수수료</p>
              <p className="text-[10px] text-gray-500 mt-1 leading-relaxed">
                채널 방송에 진행 셀러로 나온 주문의 출연 수수료예요. 출연 수수료 = 채널 순이익 × 주문 당시 %(순이익 = 셀러가 팔았다면 받을 몫 − 플랫폼 수수료(판매가의 5.5%, 채널 방송은 채널이 내요)).
                <br />
                위 금액(정산 예정·출금 가능)에 이미 들어 있고, 다른 수입과 같은 정산 확정일에 함께 지급돼요. 주문이 취소되면 빠져요.
              </p>
            </div>
            <div className="text-right shrink-0">
              <p className="text-base font-bold text-indigo-700">{formatPrice(summary.appearanceTotal ?? 0)}</p>
              <p className="text-[10px] text-gray-400 mt-0.5">{summary.orders.filter((o) => o.kind === "APPEARANCE").length}건</p>
            </div>
          </div>
          <ul className="mt-2 divide-y divide-gray-100 text-[11px]">
            {summary.orders
              .filter((o) => o.kind === "APPEARANCE")
              .slice(0, 20)
              .map((o) => (
                <li key={o.orderId} className="flex justify-between gap-2 py-1.5">
                  <span className="min-w-0 truncate text-gray-600">
                    {o.saleYmd} · {o.appearHost} · {o.orderNumber} · {o.appearRate}%{o.cancelPending ? " · 취소 진행 중" : o.available ? " · 정산 완료" : " · 예정"}
                  </span>
                  <span className="shrink-0 font-semibold text-gray-800">{formatPrice(o.settlementAmount)}</span>
                </li>
              ))}
          </ul>
        </div>
      )}

      {/* 정산 구성 상세 (공급가가 있는 경우만 표시) */}
      {summary.totalSupplyAmount > 0 && (
        <div className="bg-white rounded-xl border border-gray-100 p-3.5 mb-5">
          <h3 className="text-[11px] font-bold text-gray-700 mb-2.5 flex items-center gap-1.5">
            <Layers size={13} className="text-gray-500" /> 정산 구성
          </h3>
          <div className="space-y-1.5">
            <div className="flex items-center justify-between text-[11px]">
              <span className="flex items-center gap-1 text-gray-500"><Icon name="Store" size={11} /> 총 판매금액</span>
              <span className="font-semibold text-gray-800">{formatPrice(summary.totalGrossAmount)}</span>
            </div>
            <div className="flex items-center justify-between text-[11px]">
              <span className="flex items-center gap-1 text-rose-500"><Icon name="Package" size={11} /> 공급가 차감 (브랜드 정산)</span>
              <span className="font-semibold text-rose-600">- {formatPrice(summary.totalSupplyAmount)}</span>
            </div>
            <div className="flex items-center justify-between text-[11px]">
              <span className="flex items-center gap-1 text-gray-500"><Icon name="Discount" size={11} /> 플랫폼 수수료</span>
              <span className="font-semibold text-gray-600">- {formatPrice(summary.totalCommissionAmount)}</span>
            </div>
            <div className="border-t border-gray-100 pt-1.5 flex items-center justify-between text-[11px]">
              <span className="font-bold text-gray-700">누적 정산액 (공급가·수수료 차감 후)</span>
              <span className="font-extrabold text-brand-600">{formatPrice(summary.totalGrossAmount - summary.totalSupplyAmount - summary.totalCommissionAmount)}</span>
            </div>
            <p className="text-[10px] text-gray-400 leading-relaxed">
              정산 예정·이미 출금한 금액까지 모두 더한 값입니다. 지금 {readOnly ? "정산할 수 있는 금액은 위 정산 가능 금액" : "출금할 수 있는 금액은 위 출금 가능 금액"}을 확인해 주세요.
            </p>
          </div>
        </div>
      )}

      {/* ★ 캘린더 뷰 */}
      <div className="bg-white rounded-2xl border border-gray-100 p-4 mb-5">
        <div className="flex items-center justify-between mb-3">
          <div className="flex items-center gap-2">
            <Icon name="Calendar" size={16} className="text-brand-600" />
            <h2 className="text-sm font-bold text-gray-900">정산 캘린더</h2>
          </div>
          <div className="flex items-center gap-1">
            <button aria-label="이전 달" onClick={prevMonth} className="w-7 h-7 flex items-center justify-center rounded-lg hover:bg-gray-100 text-gray-500">
              <Icon name="ChevronDown" size={16} className="rotate-90" />
            </button>
            <span className="text-sm font-bold text-gray-800 w-24 text-center">
              {viewYear}년 {viewMonth + 1}월
            </span>
            <button aria-label="다음 달" onClick={nextMonth} className="w-7 h-7 flex items-center justify-center rounded-lg hover:bg-gray-100 text-gray-500">
              <Icon name="ChevronDown" size={16} className="-rotate-90" />
            </button>
          </div>
        </div>

        {/* 월 요약 */}
        <div className="flex items-center gap-3 mb-3 text-[11px] flex-wrap">
          <span className="flex items-center gap-1 text-gray-500">
            <span className="w-2 h-2 rounded-full bg-blue-400 inline-block" /> 판매 {formatPrice(monthTotals.sales)}
          </span>
          <span className="flex items-center gap-1 text-gray-500">
            <span className="w-2 h-2 rounded-full bg-emerald-500 inline-block" /> 정산확정 {formatPrice(monthTotals.avail)}
          </span>
          {monthTotals.scheduled > 0 && (
            <span className="flex items-center gap-1 text-gray-500">
              <span className="w-2 h-2 rounded-full bg-brand-400 inline-block" /> 정산예정 {formatPrice(monthTotals.scheduled)}
            </span>
          )}
          {monthTotals.cancelPending > 0 && (
            <span className="flex items-center gap-1 text-gray-500">
              <span className="w-2 h-2 rounded-full bg-rose-400 inline-block" /> 취소진행중 {formatPrice(monthTotals.cancelPending)}
            </span>
          )}
          {summary.payouts.length > 0 && (
            <span className="flex items-center gap-1 text-gray-500">
              <span className="w-2 h-2 rounded-full bg-red-400 inline-block" /> 출금 {formatPrice(monthTotals.payout)}
            </span>
          )}
        </div>

        {/* 요일 헤더 */}
        <div className="grid grid-cols-7 gap-1 mb-1">
          {WEEKDAYS.map((w, i) => (
            <div key={w} className={`text-center text-[10px] font-medium py-1 ${i === 0 ? "text-red-400" : i === 6 ? "text-blue-400" : "text-gray-400"}`}>
              {w}
            </div>
          ))}
        </div>

        {/* 날짜 격자 */}
        <div className="grid grid-cols-7 gap-1">
          {calendarCells.map((cell, idx) => {
            if (!cell) return <div key={`empty-${idx}`} />;
            const dow = idx % 7;
            const dateObj = new Date(viewYear, viewMonth, cell.day);
            const holiday = isKoreanHoliday(dateObj);
            const sale = salesByDate.get(cell.ymd);
            const conf = confirmedByDate.get(cell.ymd);
            const sched = pendingByDate.get(cell.ymd);
            const cancelP = cancelPendingByDate.get(cell.ymd);
            const po = payoutsByDate.get(cell.ymd);
            const isToday = cell.ymd === todayYmd;
            const isSelected = cell.ymd === selectedYmd;
            const hasData = !!sale || !!conf || !!sched || !!cancelP || !!po;

            return (
              <button
                key={cell.ymd}
                onClick={() => setSelectedYmd(isSelected ? null : cell.ymd)}
                className={`min-h-[66px] rounded-lg flex flex-col items-stretch justify-start pt-1 px-0.5 relative transition-all border ${
                  isSelected
                    ? "bg-brand-600 text-white border-brand-500 tone-on"
                    : hasData
                    ? "bg-gray-50 border-gray-100 hover:border-brand-200"
                    : "border-transparent hover:bg-gray-50"
                }`}
              >
                {/* 오늘 표시는 날짜 숫자를 원으로 감싸서 나타낸다.
                    이전에는 셀 우측 상단에 점을 띄웠는데, 날짜 칸 사이에 떠 있는 것처럼 보이는 데다
                    범례의 데이터 마커(판매/정산확정/정산예정/출금) 점과 혼동됐다. */}
                <span className={`text-[12px] font-bold text-center ${
                  isSelected ? "text-gray-900"
                  : dow === 0 || holiday ? "text-red-500"
                  : dow === 6 ? "text-blue-500"
                  : "text-gray-700"
                }`}>
                  <span
                    className={
                      isToday && !isSelected
                        ? "inline-flex items-center justify-center w-5 h-5 rounded-full bg-brand-600 text-white"
                        : ""
                    }
                    aria-label={isToday ? "오늘" : undefined}
                  >
                    {cell.day}
                  </span>
                </span>
                {/* 마커: 판매가 / 정산 확정 / 정산 예정 / 출금 구분 표시 */}
                <div className="flex flex-col gap-0.5 mt-1 w-full">
                  {sale && (
                    <span className={`w-full truncate text-center text-[9px] font-bold rounded leading-tight py-0.5 ${isSelected ? "bg-white/60 text-gray-900" : "bg-blue-50 text-blue-600"}`}>
                      판매 <CalAmount n={sale.gross} />
                    </span>
                  )}
                  {conf && (
                    <span className={`w-full truncate text-center text-[9px] font-bold rounded leading-tight py-0.5 ${isSelected ? "bg-white/60 text-gray-900" : "bg-emerald-50 text-emerald-700"}`}>
                      정산 <CalAmount n={conf.amount} />
                    </span>
                  )}
                  {sched && (
                    <span className={`w-full truncate text-center text-[9px] font-bold rounded leading-tight py-0.5 ${isSelected ? "bg-white/60 text-gray-900" : "bg-brand-50 text-brand-600"}`}>
                      예정 <CalAmount n={sched.amount} />
                    </span>
                  )}
                  {cancelP && (
                    <span className={`w-full truncate text-center text-[9px] font-bold rounded leading-tight py-0.5 ${isSelected ? "bg-white/60 text-gray-900" : "bg-rose-50 text-rose-600"}`}>
                      취소중 <CalAmount n={cancelP.amount} />
                    </span>
                  )}
                  {po && po.amount > 0 && (
                    <span className={`w-full truncate text-center text-[9px] font-bold rounded leading-tight py-0.5 ${isSelected ? "bg-white/60 text-gray-900" : "bg-red-50 text-red-600"}`}>
                      출금 <CalAmount n={po.amount} />
                    </span>
                  )}
                  {po && po.rejectedCount > 0 && (
                    <span className={`w-full truncate text-center text-[9px] font-bold rounded leading-tight py-0.5 ${isSelected ? "bg-white/60 text-gray-900" : "bg-gray-100 text-gray-500"}`}>
                      반려 <CalAmount n={po.rejectedAmount} />
                    </span>
                  )}
                </div>
              </button>
            );
          })}
        </div>

        {/* 범례 */}
        <div className="flex items-center gap-3 mt-3 text-[10px] text-gray-400 flex-wrap">
          <span className="flex items-center gap-1"><span className="px-1 rounded bg-emerald-50 text-emerald-600 font-bold">정산N원</span> 정산 확정</span>
          <span className="flex items-center gap-1"><span className="px-1 rounded bg-brand-50 text-brand-600 font-bold">예정N원</span> 정산 예정</span>
          <span className="flex items-center gap-1"><span className="px-1 rounded bg-rose-50 text-rose-600 font-bold">취소중N원</span> 취소 진행중 (승인 시 제외)</span>
          <span className="flex items-center gap-1"><span className="px-1 rounded bg-blue-50 text-blue-500">판N원</span> 판매액</span>
          <span className="flex items-center gap-1"><span className="px-1 rounded bg-red-50 text-red-500 font-bold">출N원</span> 출금 신청액</span>
          <span className="flex items-center gap-1"><span className="px-1 rounded bg-gray-100 text-gray-500 font-bold">반N원</span> 반려 (출금액 미포함)</span>
        </div>
      </div>

      {/* ★ 선택 날짜 상세 */}
      {selectedYmd && (
        <div className="bg-white rounded-2xl border border-brand-100 p-4 mb-5">
          <div className="flex items-center justify-between mb-3">
            <h3 className="text-sm font-bold text-gray-900 flex items-center gap-1.5">
              <Icon name="Calendar" size={15} className="text-brand-600" />
              {new Date(selectedYmd).toLocaleDateString("ko-KR", { year: "numeric", month: "long", day: "numeric", weekday: "short" })}
            </h3>
            <button onClick={() => setSelectedYmd(null)} className="text-gray-400 hover:text-gray-600">
              <X size={16} />
            </button>
          </div>

          {/* 그 날짜의 정산 확정(도래) 금액 */}
          <div className="bg-emerald-50 rounded-xl p-3 mb-3">
            <div className="flex items-center justify-between">
              <span className="text-xs text-emerald-700 flex items-center gap-1">
                <Icon name="Check" size={13} /> 이 날짜 정산 확정 금액
              </span>
              <span className="text-sm font-bold text-emerald-700">
                {formatPrice(selectedConfirmed?.amount ?? 0)}
              </span>
            </div>
            {selectedConfirmed && (
              <p className="text-[10px] text-emerald-600/70 mt-1">{selectedConfirmed.count}건 정산일 확정</p>
            )}
          </div>

          {/* 그 날짜의 정산 예정(미도래) 금액 */}
          {selectedPending && (
            <div className="bg-brand-50 rounded-xl p-3 mb-3">
              <div className="flex items-center justify-between">
                <span className="text-xs text-brand-700 flex items-center gap-1">
                  <Icon name="Clock" size={13} /> 이 날짜 정산 예정 금액
                </span>
                <span className="text-sm font-bold text-brand-700">
                  {formatPrice(selectedPending.amount)}
                </span>
              </div>
              <p className="text-[10px] text-brand-600/70 mt-1">{selectedPending.count}건 · 정산일 도래 후 출금 가능</p>
            </div>
          )}

          {/* 그 날짜(정산 예정일 기준)의 취소 진행중 금액 — 정산 예정과 별도 표시 */}
          {selectedCancelPending && (
            <div className="bg-rose-50 rounded-xl p-3 mb-3">
              <div className="flex items-center justify-between">
                <span className="text-xs text-rose-700 flex items-center gap-1">
                  <Icon name="OrderCancelled" size={13} /> 이 날짜 취소 진행중 금액
                </span>
                <span className="text-sm font-bold text-rose-700">
                  {formatPrice(selectedCancelPending.amount)}
                </span>
              </div>
              <p className="text-[10px] text-rose-600/70 mt-1">{selectedCancelPending.count}건 · 취소 승인 시 정산에서 제외</p>
            </div>
          )}

          {/* 그 날짜의 출금 신청 내역 (빨간 계열, 상태별 진행중/완료/거절 표시) */}
          {selectedPayouts && selectedPayouts.payouts.length > 0 && (
            <div className="bg-red-50 rounded-xl p-3 mb-3">
              <div className="flex items-center justify-between mb-2">
                <span className="text-xs text-red-600 flex items-center gap-1">
                  <Icon name="Share" size={13} /> 이 날짜 출금 신청
                </span>
                <span className="text-sm font-bold text-red-600">- {formatPrice(selectedPayouts.amount)}</span>
              </div>
              {selectedPayouts.rejectedCount > 0 && (
                <p className="text-[10px] text-gray-500 bg-white/70 rounded-lg px-2 py-1 mb-2">
                  반려 {selectedPayouts.rejectedCount}건 {formatPrice(selectedPayouts.rejectedAmount)}은 출금액 합계에서 제외했습니다.
                </p>
              )}
              <div className="space-y-1.5">
                {selectedPayouts.payouts.map((p) => {
                  const st = payoutCalendarStatus(p.status);
                  const isRejected = p.status === "REJECTED";
                  return (
                    <div key={p.id} className="bg-white rounded-lg px-3 py-2">
                      <div className="flex items-center justify-between">
                        <div className="min-w-0 flex-1">
                          <div className="flex items-center gap-1.5">
                            <StatusBadge tone={st.tone} className="flex-shrink-0">{st.label}</StatusBadge>
                            <span className="text-[10px] text-gray-500 truncate">
                              {p.bankName} {p.accountNumber} {p.accountHolder ? `(${p.accountHolder})` : ""}
                            </span>
                          </div>
                          <p className="text-[9px] text-gray-400 mt-0.5">
                            {isRejected ? "출금되지 않음 · 금액 복원됨" : `실지급 예정 ${formatPrice(p.netAmount)}`}
                          </p>
                        </div>
                        <p className={`text-[11px] font-bold flex-shrink-0 ml-2 ${isRejected ? "text-gray-400 line-through" : "text-red-600"}`}>
                          - {formatPrice(p.amount)}
                        </p>
                      </div>
                      {isRejected && p.note && (
                        <p className="text-[10px] text-red-600 bg-red-50 rounded px-2 py-1 mt-1.5">
                          반려 사유: {p.note}
                        </p>
                      )}
                    </div>
                  );
                })}
              </div>
              <p className="text-[9px] text-red-400/80 mt-1.5">출금 신청일 기준으로 표시됩니다.</p>
            </div>
          )}

          {/* 해당 날짜의 판매 금액 + 각 판매분 정산 예정일 */}
          <div className="mb-1">
            <div className="flex items-center justify-between mb-2">
              <span className="text-xs text-blue-600 flex items-center gap-1">
                <Icon name="Chart" size={13} /> 이 날짜 판매 금액
              </span>
              <span className="text-sm font-bold text-blue-600">
                {formatPrice(selectedSales?.gross ?? 0)}
              </span>
            </div>
            {selectedSales && selectedSales.orders.length > 0 ? (
              <div className="space-y-1.5">
                {selectedSales.orders.map((o) => (
                  <div key={o.orderId} className="bg-gray-50 rounded-lg px-3 py-2">
                    <div className="flex items-center justify-between">
                      <div className="min-w-0 flex-1">
                        <div className="flex items-center gap-1.5">
                          <Icon name="Package" size={11} className="text-gray-400 flex-shrink-0" />
                          <span className="text-[11px] font-medium text-gray-700 truncate">
                            일반 판매
                          </span>
                          {/* A/B 타입 뱃지 */}
                          {o.productType === "seller" && (
                            <span className="text-[9px] bg-blue-50 text-blue-600 px-1 py-0.5 rounded flex-shrink-0">내 상품</span>
                          )}
                          {o.productType === "supply" && (
                            <span className="text-[9px] bg-rose-50 text-rose-600 px-1 py-0.5 rounded flex-shrink-0">신청상품</span>
                          )}
                          {o.productType === "mixed" && (
                            <span className="text-[9px] bg-brand-50 text-brand-600 px-1 py-0.5 rounded flex-shrink-0">혼합</span>
                          )}
                        </div>
                        <p className="text-[10px] text-gray-400 mt-0.5">
                          정산 예정일 <b className={o.available ? "text-emerald-600" : "text-brand-700"}>{fmtDate(o.settlementDate)}</b>
                          {o.available ? " (정산 가능)" : isReleasePending(o) ? " (낮 12시 이후 출금 가능)" : " (예정)"}
                        </p>
                      </div>
                      <div className="text-right flex-shrink-0 ml-2">
                        <p className="text-[11px] font-bold text-gray-800">{formatPrice(o.grossAmount)}</p>
                        <p className="text-[9px] text-gray-400">정산 {formatPrice(o.settlementAmount)}</p>
                      </div>
                    </div>
                    {/* 공급가 차감 내역 (B타입/혼합) */}
                    {o.supplyAmount > 0 && (
                      <div className="mt-1.5 border-t border-gray-100 pt-1.5 space-y-0.5">
                        <div className="flex items-center justify-between text-[9px] text-gray-400">
                          <span>판매금액</span>
                          <span>{formatPrice(o.grossAmount)}</span>
                        </div>
                        <div className="flex items-center justify-between text-[9px] text-rose-500">
                          <span>공급가 차감</span>
                          <span>- {formatPrice(o.supplyAmount)}</span>
                        </div>
                        <div className="flex items-center justify-between text-[9px] text-gray-400">
                          <span>수수료 ({o.commissionRate}%, 부가세 포함)</span>
                          <span>- {formatPrice(o.commissionAmount)}</span>
                        </div>
                        {o.cartDiscountAmount > 0 && (
                          <div className="flex items-center justify-between text-[9px] text-rose-500">
                            <span>장바구니 할인 부담</span>
                            <span>- {formatPrice(o.cartDiscountAmount)}</span>
                          </div>
                        )}
                        <div className="flex items-center justify-between text-[9px] font-bold text-brand-600">
                          <span>셀러 정산액</span>
                          <span>{formatPrice(o.settlementAmount)}</span>
                        </div>
                      </div>
                    )}
                  </div>
                ))}
              </div>
            ) : (
              <p className="text-[11px] text-gray-400 py-2 text-center">이 날짜의 판매 내역이 없습니다.</p>
            )}
          </div>
        </div>
      )}

      {/* ★ 출금 요청 내역 (읽기 전용 역할에는 숨김) */}
      {!readOnly && (
      <div className="mb-6">
        <h2 className="text-sm font-bold text-gray-900 mb-3 flex items-center gap-1.5">
          <Icon name="Share" size={15} /> 출금 요청 내역
        </h2>

        {/* 반려 안내 배너 — 가장 최근 반려건의 사유를 눈에 띄게 노출 */}
        {latestRejected && (
          <div className="bg-red-50 border border-red-100 rounded-xl p-3.5 mb-3">
            <div className="flex items-start gap-2">
              <XCircle size={15} className="text-red-500 flex-shrink-0 mt-0.5" />
              <div className="min-w-0 flex-1">
                <p className="text-xs font-bold text-red-700">
                  반려된 출금 요청이 {payoutCounts.REJECTED}건 있습니다
                </p>
                <p className="text-[11px] text-red-600 mt-1 leading-relaxed">
                  {fmtYmd(latestRejected.requestedAt)} 신청 {formatPrice(latestRejected.amount)}
                  {latestRejected.note ? ` — ${latestRejected.note}` : " — 사유가 등록되지 않았습니다. 관리자에게 문의해 주세요."}
                </p>
                <p className="text-[10px] text-red-500/80 mt-1.5">
                  반려된 금액은 출금 가능 금액에 다시 포함되어 있어 사유 확인 후 재신청할 수 있습니다.
                </p>
              </div>
            </div>
          </div>
        )}

        {/* 상태 필터 */}
        {summary.payouts.length > 0 && (
          <div className="flex flex-wrap gap-1.5 mb-3">
            <FilterPillGroup
              value={payoutFilter}
              onChange={(v) => { setPayoutFilter(v as typeof payoutFilter); setPayoutPage(1); }}
              options={(["all", "REQUESTED", "APPROVED", "PAID", "REJECTED"] as const).map((f) => ({
                value: f,
                label: f === "all" ? `전체 ${payoutCounts.all}` : payoutStatusInfo(f).label,
                count: f === "all" ? undefined : payoutCounts[f],
              }))}
            />
          </div>
        )}

        {filteredPayouts.length === 0 ? (
          <EmptyState
            compact
            icon={<Icon name="Wallet" size={24} />}
            title={summary.payouts.length === 0 ? "출금 요청 내역이 없습니다" : "해당 상태의 출금 요청이 없습니다"}
            description={summary.payouts.length === 0 ? "정산일이 지난 금액이 생기면 위에서 출금을 요청할 수 있어요." : undefined}
          />
        ) : (
          <div className="space-y-2.5">
            {payoutPageItems.map((p) => {
              const st = payoutStatusInfo(p.status);
              const isRejected = p.status === "REJECTED";
              return (
                <div
                  key={p.id}
                  className={`rounded-xl border p-4 ${isRejected ? "bg-red-50/40 border-red-100" : "bg-white border-gray-100"}`}
                >
                  <div className="flex items-start justify-between mb-2">
                    <div>
                      <div className="flex items-center gap-2">
                        <StatusBadge tone={st.tone}>{st.label}</StatusBadge>
                        <span className="text-[11px] text-gray-400 tabular-nums">{fmtYmd(p.requestedAt)}</span>
                      </div>
                      <p className="text-[10px] text-gray-400 mt-1">
                        {p.bankName} {p.accountNumber} ({p.accountHolder}) · {p.orderCount}건
                      </p>
                    </div>
                    <div className="text-right">
                      <p className={`text-base font-bold ${isRejected ? "text-gray-400 line-through" : "text-brand-600"}`}>
                        {formatPrice(p.netAmount)}
                      </p>
                      <p className="text-[9px] text-gray-400">요청액 {formatPrice(p.amount)}</p>
                    </div>
                  </div>
                  {isRejected ? (
                    <div className="bg-white border border-red-100 rounded-lg px-2.5 py-2 mt-1">
                      <p className="text-[10px] font-bold text-red-600 mb-0.5">반려 사유</p>
                      <p className="text-[11px] text-red-600/90 leading-relaxed whitespace-pre-line">
                        {p.note || "사유가 등록되지 않았습니다. 관리자에게 문의해 주세요."}
                      </p>
                      {p.processedAt && (
                        <p className="text-[9px] text-gray-400 mt-1">
                          {fmtYmd(p.processedAt)} 처리 · 출금되지 않았으며 금액은 복원되었습니다
                        </p>
                      )}
                    </div>
                  ) : (
                    p.note && (
                      <p className="text-[10px] text-gray-500 bg-gray-50 rounded-lg px-2 py-1.5 mt-1">{p.note}</p>
                    )
                  )}
                </div>
              );
            })}
            <Pagination currentPage={payoutPage} totalPages={payoutTotalPages} onPageChange={setPayoutPage} />
          </div>
        )}
      </div>
      )}

      {/* 정산 예정 상세 내역 모달 (A타입 / B타입 구분) */}
      <Modal
        open={showScheduledDetail}
        onClose={() => setShowScheduledDetail(false)}
        title="정산 상세 내역"
        description={
          <>
            정산 완료 {formatPrice(scheduledDetail.confirmedTotal)} · 정산 예정 {formatPrice(scheduledDisplay)}
            {summary.cancelPendingTotal > 0 && <> · 취소 진행 중 {formatPrice(summary.cancelPendingTotal)}</>}
            {summary.carryOverDeficit > 0 && <> · 다음 정산 차감 -{formatPrice(summary.carryOverDeficit)}</>}
          </>
        }
        size="lg"
        closeOnBackdrop
        footer={
          <div>
            <div className="flex items-center justify-between gap-3 mb-3">
              <span className="text-[11px] text-gray-500">
                {readOnly ? "정산 가능 금액" : "출금 가능 금액"}{" "}
                <span className="text-gray-400">
                  {readOnly ? "(정산일이 지난 정산액 합계)" : "(정산 완료액 − 지급·진행 중 출금)"}
                </span>
              </span>
              <span className="text-sm font-extrabold text-brand-700 whitespace-nowrap">{formatPrice(readOnly ? summary.availableTotal : summary.withdrawableAmount)}</span>
            </div>
            <Button variant="secondary" size="lg" fullWidth onClick={() => setShowScheduledDetail(false)}>
              닫기
            </Button>
          </div>
        }
      >
            <div className="space-y-5">
              {scheduledDetail.typeA.length === 0 &&
                scheduledDetail.typeB.length === 0 &&
                scheduledDetail.confirmed.length === 0 &&
                scheduledDetail.cancelPending.length === 0 && (
                  <div className="text-center py-10 text-gray-400">
                    <Icon name="Clock" size={36} strokeWidth={1.5} className="mx-auto mb-2 opacity-30" />
                    <p className="text-xs">정산 내역이 없습니다.</p>
                  </div>
                )}

              {/* 정산 완료 — 출금 가능 금액을 구성하는 주문 */}
              {scheduledDetail.confirmed.length > 0 && (
                <div>
                  <div className="flex items-center gap-1.5 mb-2">
                    <span className="text-[10px] font-bold bg-emerald-50 text-emerald-600 px-1.5 py-0.5 rounded flex items-center gap-1">
                      <Icon name="Check" size={10} /> 정산 완료 · 출금 가능
                    </span>
                    <span className="text-[10px] text-gray-400">정산일이 지난 주문 {scheduledDetail.confirmed.length}건</span>
                  </div>
                  <div className="space-y-2">
                    {scheduledDetail.confirmed.map((o) => (
                      <div key={o.orderId} className="bg-emerald-50/50 border border-emerald-100 rounded-lg px-3 py-2.5">
                        <div className="flex items-start justify-between gap-2">
                          <div className="min-w-0">
                            <p className="text-[12px] font-medium text-gray-800 truncate">{scheduledDetail.orderName(o)}</p>
                            <p className="text-[10px] text-gray-400 mt-0.5">
                              정산일 {fmtDate(o.settlementDate)}
                              {isReleasePending(o) && <span className="text-brand-700"> · 낮 12시 이후 출금 가능</span>}
                            </p>
                          </div>
                          <span className="text-[12px] font-bold text-brand-600 flex-shrink-0">
                            {formatPrice(o.settlementAmount)}
                          </span>
                        </div>
                      </div>
                    ))}
                  </div>
                  <div className="flex items-center justify-between mt-2 pt-2 border-t border-gray-100">
                    <span className="text-[11px] font-medium text-gray-500">정산 완료 합계</span>
                    <span className="text-[12px] font-extrabold text-gray-900">{formatPrice(scheduledDetail.confirmedTotal)}</span>
                  </div>
                </div>
              )}

              {/* 취소 진행중 — 결제취소 요청~승인 전 주문. 승인되면 이 목록과 정산에서 함께 빠진다. */}
              {scheduledDetail.cancelPending.length > 0 && (
                <div>
                  <div className="flex items-center gap-1.5 mb-2">
                    <span className="text-[10px] font-bold bg-rose-50 text-rose-600 px-1.5 py-0.5 rounded flex items-center gap-1">
                      <Icon name="OrderCancelled" size={10} /> 취소 진행중
                    </span>
                    <span className="text-[10px] text-gray-400">결제취소 요청 {scheduledDetail.cancelPending.length}건 · 승인 시 정산 제외</span>
                  </div>
                  <div className="space-y-2">
                    {scheduledDetail.cancelPending.map((o) => (
                      <div key={o.orderId} className="bg-rose-50/50 border border-rose-100 rounded-lg px-3 py-2.5">
                        <div className="flex items-start justify-between gap-2">
                          <div className="min-w-0">
                            <p className="text-[12px] font-medium text-gray-800 truncate">{scheduledDetail.orderName(o)}</p>
                            <p className="text-[10px] text-gray-400 mt-0.5">판매일 {fmtDate(o.saleDate)} · 판매가 {formatPrice(o.grossAmount)}</p>
                          </div>
                          <span className="text-[12px] font-bold text-rose-600 flex-shrink-0 line-through decoration-rose-300">
                            {formatPrice(o.settlementAmount)}
                          </span>
                        </div>
                      </div>
                    ))}
                  </div>
                  <div className="flex items-center justify-between mt-2 pt-2 border-t border-gray-100">
                    <span className="text-[11px] font-medium text-gray-500">취소 진행중 합계</span>
                    <span className="text-[12px] font-extrabold text-rose-600">{formatPrice(summary.cancelPendingTotal)}</span>
                  </div>
                </div>
              )}

              {/* A타입: 내가 직접 등록한 상품 (판매가 전액 기준) */}
              {scheduledDetail.typeA.length > 0 && (
                <div>
                  <div className="flex items-center gap-1.5 mb-2">
                    <span className="text-[10px] font-bold bg-blue-50 text-blue-600 px-1.5 py-0.5 rounded flex items-center gap-1">
                      <Icon name="Tag" size={10} /> A타입 · 내 등록 상품
                    </span>
                    <span className="text-[10px] text-gray-400">판매가 전액이 정산 기준</span>
                  </div>
                  <div className="space-y-2">
                    {scheduledDetail.typeA.map((o) => (
                      <div key={o.orderId} className="bg-gray-50 rounded-lg px-3 py-2.5">
                        <p className="text-[12px] font-medium text-gray-800 truncate">{scheduledDetail.orderName(o)}</p>
                        <p className="text-[10px] text-gray-400 mt-0.5">정산 예정일 {fmtDate(o.settlementDate)}</p>
                        <div className="mt-1.5 space-y-0.5">
                          <div className="flex items-center justify-between text-[11px] text-gray-500">
                            <span>판매가</span><span>{formatPrice(o.grossAmount)}</span>
                          </div>
                          <div className="flex items-center justify-between text-[11px] text-gray-400">
                            <span>플랫폼 수수료 ({o.commissionRate}%, 부가세 포함)</span><span>- {formatPrice(o.commissionAmount)}</span>
                          </div>
                          {o.cartDiscountAmount > 0 && (
                            <div className="flex items-center justify-between text-[11px] text-rose-500">
                              <span>장바구니 할인 부담</span><span>- {formatPrice(o.cartDiscountAmount)}</span>
                            </div>
                          )}
                          <div className="flex items-center justify-between text-[11px] font-bold text-brand-600 pt-0.5">
                            <span>셀러 정산액</span><span>{formatPrice(o.settlementAmount)}</span>
                          </div>
                        </div>
                      </div>
                    ))}
                  </div>
                </div>
              )}

              {/* B타입: 상품신청 판매 (판매가 - 공급가 기준) */}
              {scheduledDetail.typeB.length > 0 && (
                <div>
                  <div className="flex items-center gap-1.5 mb-2">
                    <span className="text-[10px] font-bold bg-rose-50 text-rose-600 px-1.5 py-0.5 rounded flex items-center gap-1">
                      <Icon name="Package" size={10} /> B타입 · 상품신청 판매
                    </span>
                    <span className="text-[10px] text-gray-400">{SELLER_FEE_ON_PAID_AMOUNT ? "판매가 − 공급가(파트너 소속이면 파트너 몫도) · 수수료는 결제 금액 기준" : "판매가 − 공급가가 정산 기준"}</span>
                  </div>
                  <div className="space-y-2">
                    {scheduledDetail.typeB.map((o) => (
                      <div key={o.orderId} className="bg-gray-50 rounded-lg px-3 py-2.5">
                        <p className="text-[12px] font-medium text-gray-800 truncate">{scheduledDetail.orderName(o)}</p>
                        <p className="text-[10px] text-gray-400 mt-0.5">정산 예정일 {fmtDate(o.settlementDate)}</p>
                        <div className="mt-1.5 space-y-0.5">
                          <div className="flex items-center justify-between text-[11px] text-gray-500">
                            <span>판매가</span><span>{formatPrice(o.grossAmount)}</span>
                          </div>
                          <div className="flex items-center justify-between text-[11px] text-rose-500">
                            <span>{SELLER_FEE_ON_PAID_AMOUNT ? "공급가·파트너 몫 차감" : "공급가 차감"}</span><span>- {formatPrice(o.supplyAmount)}</span>
                          </div>
                          <div className="flex items-center justify-between text-[11px] text-gray-400">
                            <span>플랫폼 수수료 ({o.commissionRate}%, 부가세 포함)</span><span>- {formatPrice(o.commissionAmount)}</span>
                          </div>
                          {o.cartDiscountAmount > 0 && (
                            <div className="flex items-center justify-between text-[11px] text-rose-500">
                              <span>장바구니 할인 부담</span><span>- {formatPrice(o.cartDiscountAmount)}</span>
                            </div>
                          )}
                          <div className="flex items-center justify-between text-[11px] font-bold text-brand-600 pt-0.5">
                            <span>셀러 정산액</span><span>{formatPrice(o.settlementAmount)}</span>
                          </div>
                        </div>
                      </div>
                    ))}
                  </div>
                  <p className="text-[10px] text-rose-500 mt-2 flex items-start gap-1">
                    <Icon name="Info" size={11} className="flex-shrink-0 mt-0.5" />
                    공급가는 브랜드/관리자에게 별도 정산됩니다.
                  </p>
                </div>
              )}
            </div>
      </Modal>

      {/* 출금 요청 모달 */}
      <Modal
        open={!readOnly && showRequest}
        onClose={() => setShowRequest(false)}
        title="출금 요청"
        size="lg"
        closeOnEsc={!submitting}
        footer={
          <ModalActions
            extra={submitBlockReason ? <span className="font-semibold text-brand-700">{submitBlockReason}</span> : undefined}
            onCancel={() => setShowRequest(false)}
            onConfirm={handleSubmit}
            confirmText="출금 요청"
            confirmLoading={submitting}
            confirmDisabled={!canSubmit}
          />
        }
      >
            <div className="space-y-4">
              {/* 금액 요약 + 수수료/원천징수 차감 내역 (실시간) */}
              <div className="bg-brand-50 rounded-xl p-4">
                <p className="text-xs text-gray-500 mb-1 text-center">출금 요청 금액 (정산액)</p>
                <p className="text-2xl font-extrabold text-brand-600 text-center mb-3">{formatPrice(effectiveAmount)}</p>
                <div className="space-y-1.5">
                  <div className="flex items-center justify-between text-xs text-gray-600">
                    <span>출금 신청 금액</span>
                    <span className="font-semibold text-gray-800">{formatPrice(effectiveAmount)}</span>
                  </div>
                  {payoutFeeRate > 0 && (
                    <div className="flex items-center justify-between text-xs text-gray-500">
                      <span>출금 수수료 ({payoutFeeRate}%)</span>
                      <span>- {formatPrice(breakdown.commissionAmount)}</span>
                    </div>
                  )}
                  {!reqIsBusiness && (
                    <div className="flex items-center justify-between text-xs text-gray-500">
                      <span>원천징수 3.3% (비사업자)</span>
                      <span>- {formatPrice(breakdown.withholdingTaxAmount)}</span>
                    </div>
                  )}
                  <div className="border-t border-brand-100 pt-1.5 flex items-center justify-between">
                    <span className="text-xs font-bold text-gray-800">실제 입금 예정 금액</span>
                    <span className="text-sm text-brand-700 font-bold">{formatPrice(breakdown.actualPayoutAmount)}</span>
                  </div>
                </div>
              </div>

              {/* 출금 금액 입력 */}
              <div>
                <div className="flex items-center justify-between mb-1.5">
                  <label className="text-xs font-bold text-gray-700">출금 요청 금액</label>
                  <button
                    type="button"
                    onClick={() => setReqAmount(String(summary.withdrawableAmount))}
                    className="text-[11px] font-semibold text-brand-600 hover:text-brand-700"
                  >
                    전액 {formatPrice(summary.withdrawableAmount)}
                  </button>
                </div>
                <div className="relative">
                  <input
                    type="text"
                    inputMode="numeric"
                    placeholder="출금할 금액을 입력하세요"
                    value={reqAmount ? Number(reqAmount.replace(/[^0-9]/g, "")).toLocaleString("ko-KR") : ""}
                    onChange={(e) => setReqAmount(e.target.value.replace(/[^0-9]/g, ""))}
                    className={`input-field text-sm pr-9 ${amountOver ? "border-red-300 focus:border-red-400" : ""}`}
                  />
                  <span className="absolute right-3 top-1/2 -translate-y-1/2 text-sm text-gray-400">원</span>
                </div>
                {amountOver ? (
                  <p className="text-[11px] text-red-500 mt-1.5 flex items-start gap-1">
                    <Icon name="Warning" size={12} className="flex-shrink-0 mt-0.5" />
                    출금 가능 금액을 초과했습니다. (최대 {formatPrice(summary.withdrawableAmount)})
                  </p>
                ) : (
                  <p className="text-[10.5px] text-gray-400 mt-1.5">
                    출금 가능 금액 내에서 원하는 금액만 요청할 수 있습니다.
                  </p>
                )}
              </div>

              <div className="bg-brand-50 border border-brand-200 rounded-xl p-3 flex items-start gap-2">
                <Icon name="Info" size={14} className="text-brand-600 flex-shrink-0 mt-0.5" />
                <p className="text-[11px] text-brand-800">
                  입력한 금액에 대해 출금을 요청합니다.
                  실제 송금은 자동으로 실행되지 않으며, 관리자 승인 후 지급됩니다.
                </p>
              </div>

              {/* 사업자 유형 — 셀러 정보에 등록된 값으로 고정 */}
              <div>
                <label className="text-xs font-bold text-gray-700">사업자 유형</label>
                <div
                  className={`mt-1.5 py-2.5 rounded-xl text-sm font-medium border flex items-center justify-center gap-1.5 ${
                    reqIsBusiness
                      ? "bg-blue-50 border-blue-300 text-blue-700"
                      : "bg-brand-50 border-brand-300 text-brand-700"
                  }`}
                >
                  {reqIsBusiness ? <Building2 size={14} /> : <Icon name="MyPage" size={14} />}
                  {reqIsBusiness ? "사업자" : "개인"}
                </div>
                <p className="text-[10.5px] text-gray-500 mt-1.5 flex items-start gap-1">
                  <Icon name="Info" size={12} className="text-gray-400 flex-shrink-0 mt-0.5" />
                  셀러 정보에 등록된 유형입니다. 변경하려면 셀러 정보에서 사업자 정보를 수정하세요.
                </p>
              </div>

              {/* 사업자: 상호명 */}
              {reqIsBusiness && (
                <div>
                  <label className="text-xs font-bold text-gray-700">상호명</label>
                  <input
                    type="text"
                    placeholder="사업자 상호명"
                    value={reqCompanyName}
                    onChange={(e) => setReqCompanyName(e.target.value)}
                    className="input-field mt-1.5 text-sm"
                  />
                </div>
              )}

              <div>
                <label className="text-xs font-bold text-gray-700">
                  {reqIsBusiness ? "사업자등록번호" : "주민등록번호"}
                </label>
                <input
                  type="text"
                  inputMode={reqIsBusiness ? undefined : "numeric"}
                  autoComplete="off"
                  placeholder={reqIsBusiness ? "000-00-00000" : "000000-0000000"}
                  value={reqBizNumber}
                  onChange={(e) => setReqBizNumber(reqIsBusiness ? e.target.value : formatRrn(e.target.value))}
                  className={`input-field mt-1.5 text-sm ${rrnIncomplete ? "border-red-300 focus:border-red-400" : ""}`}
                />
                {rrnIncomplete && (
                  <p className="text-[11px] text-red-500 mt-1.5">주민등록번호 13자리를 모두 입력해 주세요.</p>
                )}
                {!reqIsBusiness && (
                  <p className="text-[10.5px] text-gray-500 mt-1.5 flex items-start gap-1">
                    <Icon name="Info" size={12} className="text-gray-400 flex-shrink-0 mt-0.5" />
                    입력하신 주민등록번호는 <b className="text-gray-600">원천징수 신고에만 쓰이며 암호화해 보관</b>하고, 본사 화면에는 뒷자리를 가린 번호만 보여요.
                  </p>
                )}
              </div>

              {/* 사업자: 세금계산서 발행 안내 */}
              {reqIsBusiness && (
                <div className="bg-brand-50 border border-brand-200 rounded-xl p-3 flex items-start gap-2">
                  <Building2 size={14} className="text-brand-600 flex-shrink-0 mt-0.5" />
                  <p className="text-[11px] text-brand-800">
                    사업자 라이브 셀러에게는 원천징수 없이 정산액 전액이 지급되며,
                    <b> K 라이브 박스{PLATFORM_INFO.companyName ? `(${PLATFORM_INFO.companyName})` : ""}가 매입 세금계산서를 발행</b>합니다.
                    입력하신 상호명·사업자등록번호 기준으로 발행됩니다.
                  </p>
                </div>
              )}

              <div className="grid grid-cols-2 gap-3">
                <div>
                  <label className="text-xs font-bold text-gray-700">은행</label>
                  <select value={reqBankName} onChange={(e) => setReqBankName(e.target.value)} className="input-field mt-1.5 text-sm">
                    <option value="">선택</option>
                    {bankOptions.map((b) => (
                      <option key={b} value={b}>{b}</option>
                    ))}
                  </select>
                </div>
                <div>
                  <label className="text-xs font-bold text-gray-700">예금주</label>
                  <input type="text" placeholder="예금주명" value={reqAccountHolder} onChange={(e) => setReqAccountHolder(e.target.value)} className="input-field mt-1.5 text-sm" />
                </div>
              </div>
              <div>
                <label className="text-xs font-bold text-gray-700">계좌번호</label>
                <input type="text" placeholder="계좌번호 입력" value={reqAccountNumber} onChange={(e) => setReqAccountNumber(e.target.value)} className="input-field mt-1.5 text-sm" />
              </div>

              {!reqIsBusiness && (
                <div className="bg-brand-50 rounded-xl p-3">
                  <label className="flex items-start gap-2 cursor-pointer">
                    <input type="checkbox" checked={reqAgreed} onChange={(e) => setReqAgreed(e.target.checked)} className="mt-0.5 accent-brand-600" />
                    <span className="text-[11px] text-brand-700">
                      <span className="font-medium">개인 라이브 셀러 원천징수 안내 동의</span><br />
                      소득세법에 따라 정산액의 3.3%(소득세 3% + 지방소득세 0.3%)가 원천징수되며, 이에 동의합니다.
                      매년 5월 종합소득세 신고 시 기납부 세액으로 공제됩니다.
                    </span>
                  </label>
                </div>
              )}
            </div>
      </Modal>
    </>
  );
}
