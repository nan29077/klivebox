"use client";

import { useState, useEffect, useCallback, useRef } from "react";
import { Users, Copy, Check, Calendar } from "lucide-react";
import { copyText } from "@/lib/clipboard";
import { formatPrice, fmtDate } from "@/lib/format";
import { getApprovalStatus } from "@/lib/statusLabels";
import { PageHeader } from "@/components/ui/PageHeader";
import { Button } from "@/components/ui/Button";
import { StatusBadge } from "@/components/ui/StatusBadge";
import { EmptyState, ErrorState, LoadingState } from "@/components/ui/States";
import { useToast } from "@/components/ui/Toast";
import { FilterPillGroup } from "@/components/shared/OrderFilterBar";
import Pagination from "@/components/shared/Pagination";

interface Mentee {
  id: string;
  name: string;
  email: string;
  createdAt: string;
  shopName: string | null;
  isApproved: boolean;
  slug: string | null;
  thisMonthCommission: number;
  thisMonthBase: number;
}

interface Summary {
  period: string;
  total: number;
  totalBase: number;
  count: number;
  allTimeTotal: number;
}

const PERIOD_OPTIONS = [
  { value: "day", label: "오늘" },
  { value: "week", label: "이번 주" },
  { value: "month", label: "이번 달" },
];

// 응답을 JSON 으로 읽고, 실패면 서버 메시지(없으면 기본 문구)로 에러를 던진다
async function getJson(url: string, fallback: string) {
  const res = await fetch(url);
  const data = await res.json().catch(() => ({}));
  if (!res.ok) throw new Error(data.error || fallback);
  return data;
}

export default function SellerMenteesPage() {
  const [mentees, setMentees] = useState<Mentee[]>([]);
  const [summary, setSummary] = useState<Summary | null>(null);
  const [period, setPeriod] = useState("month");
  // 목록·코드·요약을 따로 불러온다 — 기간을 바꿔도 요약만 다시 요청한다
  const [loading, setLoading] = useState(true);
  const [menteesError, setMenteesError] = useState<string | null>(null);
  const [summaryLoading, setSummaryLoading] = useState(true);
  const [summaryError, setSummaryError] = useState<string | null>(null);
  const [refLoading, setRefLoading] = useState(true);
  const [refError, setRefError] = useState<string | null>(null);
  const [referralCode, setReferralCode] = useState<string | null>(null);
  const [referralLink, setReferralLink] = useState<string | null>(null);
  const [copiedCode, setCopiedCode] = useState(false);
  const [copiedLink, setCopiedLink] = useState(false);
  const toast = useToast();
  // 멘티 목록은 공용 Pagination 으로 20명씩 서버에서 끊어 받는다 (limit/offset — API 그대로)
  const [menteeTotal, setMenteeTotal] = useState(0);
  const [page, setPage] = useState(1);

  const PAGE_SIZE = 20;
  const totalPages = Math.max(1, Math.ceil(menteeTotal / PAGE_SIZE));

  const menteeReqRef = useRef(0); // 빠르게 페이지를 넘길 때 늦게 온 이전 응답 무시
  const fetchMentees = useCallback(async (p: number) => {
    const reqId = ++menteeReqRef.current;
    setLoading(true);
    setMenteesError(null);
    try {
      const menteesData = await getJson(`/api/seller/mentees?limit=${PAGE_SIZE}&offset=${(p - 1) * PAGE_SIZE}`, "멘티 셀러 목록을 불러오지 못했습니다.");
      if (reqId !== menteeReqRef.current) return;
      setMentees(menteesData.mentees || []);
      setMenteeTotal(menteesData.total ?? (menteesData.mentees?.length ?? 0));
    } catch (e: any) {
      if (reqId !== menteeReqRef.current) return;
      setMenteesError(e?.message || "멘티 셀러 목록을 불러오지 못했습니다.");
    } finally {
      if (reqId === menteeReqRef.current) setLoading(false);
    }
  }, []);

  // 코드가 없으면 서버(GET)가 자동 발급한다 — "발급" 버튼도 같은 요청을 다시 보낸다
  const fetchReferral = useCallback(async () => {
    setRefLoading(true);
    setRefError(null);
    try {
      const refData = await getJson("/api/seller/mentee-referral", "셀러 추천 코드를 불러오지 못했습니다.");
      setReferralCode(refData.code || null);
      setReferralLink(refData.referralLink || null);
    } catch (e: any) {
      setRefError(e?.message || "셀러 추천 코드를 불러오지 못했습니다.");
    } finally {
      setRefLoading(false);
    }
  }, []);

  const fetchSummary = useCallback(async (p: string) => {
    setSummaryLoading(true);
    setSummaryError(null);
    try {
      const summaryData = await getJson(`/api/seller/mentees/summary?period=${p}`, "커미션 요약을 불러오지 못했습니다.");
      setSummary(summaryData);
    } catch (e: any) {
      setSummary(null);
      setSummaryError(e?.message || "커미션 요약을 불러오지 못했습니다.");
    } finally {
      setSummaryLoading(false);
    }
  }, []);

  useEffect(() => { fetchMentees(page); }, [fetchMentees, page]);
  useEffect(() => { fetchReferral(); }, [fetchReferral]);
  useEffect(() => { fetchSummary(period); }, [fetchSummary, period]);

  const copy = async (text: string, type: "code" | "link") => {
    const ok = await copyText(text);
    if (!ok) {
      toast.error("복사하지 못했습니다. 길게 눌러 직접 복사해 주세요.");
      return;
    }
    if (type === "code") { setCopiedCode(true); setTimeout(() => setCopiedCode(false), 2000); }
    else { setCopiedLink(true); setTimeout(() => setCopiedLink(false), 2000); }
  };


  return (
    <div className="animate-fade-in space-y-6">
      <PageHeader
        className="mb-0"
        title="멘티셀러 관리"
        description="내 셀러 추천 코드로 가입한 셀러와 추천 커미션을 관리합니다"
      />

      {/* 셀러 추천 코드/링크 카드 */}
      <div className="bg-white rounded-xl border border-gray-100 p-4 space-y-3">
        <p className="text-sm font-semibold text-gray-800 flex items-center gap-2">
          <Users size={16} className="text-brand-500" /> 내 셀러 추천 코드
        </p>
        {referralCode ? (
          <>
            <div className="flex items-center gap-2 bg-gray-50 rounded-xl border border-gray-100 pl-3 pr-1.5 py-1.5">
              <span className="flex-1 min-w-0 font-mono font-bold text-gray-900 tracking-widest truncate">{referralCode}</span>
              <Button variant="secondary" size="sm" onClick={() => copy(referralCode, "code")}
                icon={copiedCode ? <Check size={13} className="text-emerald-600" /> : <Copy size={13} />}>
                {copiedCode ? "복사됨" : "복사"}
              </Button>
            </div>
            {referralLink && (
              <div className="flex items-center gap-2 bg-gray-50 rounded-xl border border-gray-100 pl-3 pr-1.5 py-1.5">
                <span className="flex-1 min-w-0 text-[11px] text-gray-500 truncate">{referralLink}</span>
                <Button variant="secondary" size="sm" onClick={() => copy(referralLink, "link")}
                  icon={copiedLink ? <Check size={13} className="text-emerald-600" /> : <Copy size={13} />}>
                  {copiedLink ? "복사됨" : "복사"}
                </Button>
              </div>
            )}
          </>
        ) : refLoading ? (
          <LoadingState compact label="셀러 추천 코드를 불러오는 중..." />
        ) : (
          <div className="flex items-center justify-between gap-3 flex-wrap">
            <p className="text-sm text-gray-500">{refError || "아직 셀러 추천 코드가 없습니다."}</p>
            <Button size="sm" variant={refError ? "secondary" : "primary"} onClick={fetchReferral}>
              {refError ? "다시 시도" : "셀러 추천 코드 발급"}
            </Button>
          </div>
        )}
      </div>

      {/* 커미션 합계 카드 */}
      <div>
        <div className="flex items-center justify-between mb-2">
          <h2 className="text-xs font-bold text-gray-400 uppercase tracking-wider">멘티셀러 커미션</h2>
          <div className="flex flex-wrap gap-1.5">
            <FilterPillGroup options={PERIOD_OPTIONS} value={period} onChange={setPeriod} />
          </div>
        </div>
        {summaryError && (
          <ErrorState compact className="mb-2 py-4" message={summaryError} onRetry={() => fetchSummary(period)} />
        )}
        <div className={`grid grid-cols-2 sm:grid-cols-3 gap-3 transition-opacity ${summaryLoading ? "opacity-50" : ""}`} aria-busy={summaryLoading}>
          <div className="bg-white rounded-xl border border-gray-100 p-4">
            <p className="text-[11px] text-gray-400 mb-1">기간 커미션</p>
            <p className="text-xl font-bold text-gray-900">{summaryError ? "-" : formatPrice(summary?.total ?? 0)}</p>
            <p className="text-[11px] text-gray-400 mt-1">판매기준 {summaryError ? "-" : formatPrice(summary?.totalBase ?? 0)}</p>
          </div>
          <div className="bg-white rounded-xl border border-gray-100 p-4">
            <p className="text-[11px] text-gray-400 mb-1">기간 건수</p>
            <p className="text-xl font-bold text-gray-900">{summaryError ? "-" : `${(summary?.count ?? 0).toLocaleString()}건`}</p>
          </div>
          {/* 모바일 2열에서 혼자 남아 오른쪽이 비지 않게 두 칸 차지 */}
          <div className="bg-brand-400 rounded-xl p-4 col-span-2 sm:col-span-1">
            <p className="text-[11px] text-gray-900/70 mb-1">누적 총 커미션</p>
            <p className="text-xl font-bold text-gray-900">{summaryError ? "-" : formatPrice(summary?.allTimeTotal ?? 0)}</p>
          </div>
        </div>
      </div>

      {/* 멘티 셀러 리스트 */}
      <div>
        <h2 className="text-xs font-bold text-gray-400 uppercase tracking-wider mb-2">
          멘티 셀러 목록 ({menteeTotal || mentees.length}명)
        </h2>

        {loading ? (
          <LoadingState label="불러오는 중..." />
        ) : menteesError ? (
          <ErrorState message={menteesError} onRetry={() => fetchMentees(page)} />
        ) : mentees.length === 0 ? (
          <EmptyState
            icon={<Users size={24} />}
            title="아직 추천한 셀러가 없어요"
            description="셀러 추천 코드를 공유하면 가입한 셀러가 여기에 표시됩니다"
          />
        ) : (
          <div className="space-y-3">
            {mentees.map((mentee) => (
              <div key={mentee.id} className="bg-white rounded-xl border border-gray-100 p-4">
                <div className="flex items-start justify-between gap-3">
                  <div className="min-w-0 flex-1">
                    <div className="flex items-center gap-2 flex-wrap">
                      <p className="text-sm font-semibold text-gray-900">{mentee.shopName || mentee.name}</p>
                      <StatusBadge {...getApprovalStatus(mentee.isApproved)} />
                    </div>
                    <p className="text-[11px] text-gray-400 mt-0.5">{mentee.name}</p>
                    <div className="flex items-center gap-1 mt-1">
                      <Calendar size={11} className="text-gray-300" />
                      <span className="text-[11px] text-gray-400">가입 {fmtDate(mentee.createdAt)}</span>
                    </div>
                  </div>
                  <div className="text-right flex-shrink-0">
                    <p className="text-[11px] text-gray-400 mb-0.5">멘토 커미션 (이번 달 기준)</p>
                    <p className="text-base font-bold text-brand-700">{formatPrice(mentee.thisMonthCommission)}</p>
                    {mentee.thisMonthBase > 0 && (
                      <p className="text-[11px] text-gray-400">
                        이번 달 판매 {formatPrice(mentee.thisMonthBase)} 기준
                      </p>
                    )}
                  </div>
                </div>
              </div>
            ))}

            <Pagination currentPage={page} totalPages={totalPages} onPageChange={setPage} />
          </div>
        )}
      </div>
    </div>
  );
}
