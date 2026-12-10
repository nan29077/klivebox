"use client";

// 최고관리자 문의 관리 > 가입 상담 탭
// 헤더 [상담 신청] · 메인 배너 · K 라이브 박스 하단 · 셀러샵 하단에서 들어온 상담(예전 "도입문의" 포함)을
// 상태(신규 → 연락 중 → 상담 완료 → 가입 완료 / 보류 / 종료)와 메모 이력으로 관리한다.

import { useCallback, useEffect, useMemo, useState } from "react";
import { useRouter } from "next/navigation";
import { X, Phone, ExternalLink, UserCheck, Search } from "lucide-react";
import Pagination, { usePagination } from "@/components/shared/Pagination";
import { StatusBadge } from "@/components/ui/StatusBadge";
import { EmptyState, ErrorState, LoadingState } from "@/components/ui/States";
import { useToast } from "@/components/ui/Toast";
import { fmtDate, fmtDateTime } from "@/lib/format";
import {
  CONSULT_INTEREST_LABEL,
  CONSULT_NOTE_MAX,
  CONSULT_STATUS,
  CONSULT_STATUSES,
  INTRO_SOURCE_LABEL,
  cleanConsultInterest,
  cleanConsultStatus,
  cleanIntroSource,
  consultStatusInfo,
  introSourceInfo,
  type ConsultStatus,
} from "@/lib/inquirySource";

interface ConsultNote {
  id: string;
  authorName: string | null;
  content: string | null;
  statusFrom: string | null;
  statusTo: string | null;
  createdAt: string;
}

interface Consult {
  id: string;
  type: string;
  name: string;
  channelType: string;
  channelName: string;
  channelUrl: string | null;
  contact: string;
  interest: string | null;
  message: string | null;
  source: string | null;
  pagePath: string | null;
  shopSlug: string | null;
  shopName: string | null;
  privacyAgreedAt: string | null;
  status: string;
  statusChangedAt: string | null;
  createdAt: string;
  notes: ConsultNote[];
  joinedSeller: { name: string; shopName: string | null; slug: string | null; joinedAt: string } | null;
}

const VIA_BADGE: Record<"SHOP" | "MAIN" | "UNKNOWN", string> = {
  SHOP: "bg-emerald-50 text-emerald-700",
  MAIN: "bg-gray-100 text-gray-600",
  UNKNOWN: "bg-gray-50 text-gray-400",
};

export default function AdminSignupConsults({ onLoaded }: { onLoaded?: (summary: { total: number; fresh: number }) => void }) {
  const router = useRouter();
  const toast = useToast();
  const [items, setItems] = useState<Consult[]>([]);
  const [loading, setLoading] = useState(true);
  const [loadError, setLoadError] = useState(false);

  const [statusFilter, setStatusFilter] = useState<"all" | ConsultStatus>("all");
  const [interestFilter, setInterestFilter] = useState("all");
  const [sourceFilter, setSourceFilter] = useState("all");
  const [search, setSearch] = useState("");
  const [openId, setOpenId] = useState<string | null>(null);
  const [noteText, setNoteText] = useState<Record<string, string>>({});
  const [saving, setSaving] = useState<string | null>(null);

  const load = useCallback(async () => {
    setLoading(true);
    setLoadError(false);
    try {
      const r = await fetch("/api/inquiries", { cache: "no-store" });
      if (!r.ok) throw new Error();
      const data = await r.json();
      if (!Array.isArray(data)) throw new Error();
      setItems(data);
    } catch {
      setLoadError(true);
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => { load(); }, [load]);

  const statusCounts = useMemo(() => {
    const c: Record<string, number> = {};
    for (const i of items) {
      const k = cleanConsultStatus(i.status) ?? "NEW";
      c[k] = (c[k] ?? 0) + 1;
    }
    return c;
  }, [items]);

  useEffect(() => {
    if (!loading && !loadError) onLoaded?.({ total: items.length, fresh: statusCounts.NEW ?? 0 });
  }, [items.length, statusCounts, loading, loadError, onLoaded]);

  const filtered = useMemo(() => {
    const q = search.trim().toLowerCase();
    const qDigits = q.replace(/[^0-9]/g, "");
    return items.filter((i) => {
      if (statusFilter !== "all" && (cleanConsultStatus(i.status) ?? "NEW") !== statusFilter) return false;
      if (interestFilter !== "all") {
        const it = cleanConsultInterest(i.interest);
        if (interestFilter === "none" ? !!it : it !== interestFilter) return false;
      }
      if (sourceFilter !== "all") {
        const src = cleanIntroSource(i.source);
        if (sourceFilter === "none" ? !!src : src !== sourceFilter) return false;
      }
      if (!q) return true;
      return (
        i.name.toLowerCase().includes(q) ||
        i.channelName.toLowerCase().includes(q) ||
        (i.channelUrl || "").toLowerCase().includes(q) ||
        (qDigits.length >= 3 && i.contact.replace(/[^0-9]/g, "").includes(qDigits)) ||
        (i.message || "").toLowerCase().includes(q) ||
        (i.shopName || "").toLowerCase().includes(q) ||
        i.notes.some((n) => (n.content || "").toLowerCase().includes(q))
      );
    });
  }, [items, statusFilter, interestFilter, sourceFilter, search]);

  const { pageItems, page, setPage, totalPages } = usePagination(filtered, 20);
  // 필터가 바뀌면 첫 페이지로
  useEffect(() => { setPage(1); }, [statusFilter, interestFilter, sourceFilter, search, setPage]);

  const save = async (id: string, payload: { status?: ConsultStatus; note?: string }) => {
    if (saving) return;
    setSaving(id);
    try {
      const res = await fetch(`/api/inquiries/${encodeURIComponent(id)}`, {
        method: "PATCH",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify(payload),
      });
      const data = await res.json().catch(() => null);
      if (!res.ok) throw new Error(data?.error || "저장하지 못했어요");
      const updated = data?.inquiry as Omit<Consult, "joinedSeller"> | undefined;
      if (updated) {
        setItems((prev) => prev.map((i) => (i.id === id ? { ...i, ...updated, joinedSeller: i.joinedSeller } : i)));
      }
      if (payload.note) setNoteText((p) => ({ ...p, [id]: "" }));
      if (!data?.unchanged) {
        toast.success(payload.status && !payload.note ? `상태를 '${CONSULT_STATUS[payload.status].label}'(으)로 바꿨어요` : "저장했어요");
        // 사이드바 신규 건수 배지 갱신
        if (payload.status) router.refresh();
      }
    } catch (e: any) {
      toast.error(e?.message || "저장하지 못했어요");
    } finally {
      setSaving(null);
    }
  };

  if (loading && items.length === 0) return <LoadingState label="가입 상담을 불러오는 중…" card />;
  if (loadError && items.length === 0) return <ErrorState onRetry={load} />;

  const hasLegacy = items.some((i) => !i.interest);

  return (
    <div>
      {/* 상태 칩 */}
      <div className="flex gap-1.5 overflow-x-auto scrollbar-hide pb-1 mb-3">
        {(["all", ...CONSULT_STATUSES] as const).map((k) => {
          const on = statusFilter === k;
          const count = k === "all" ? items.length : statusCounts[k] ?? 0;
          return (
            <button
              key={k}
              onClick={() => setStatusFilter(k)}
              className={`shrink-0 h-8 px-3 rounded-lg text-xs font-semibold whitespace-nowrap transition-colors ${on ? "bg-gray-900 text-white tone-on" : "bg-gray-100 text-gray-500 hover:bg-gray-200"}`}
            >
              {k === "all" ? "전체" : CONSULT_STATUS[k].label}
              <span className={`ml-1 ${on ? "text-white/70" : k === "NEW" && count > 0 ? "text-brand-700" : "text-gray-400"}`}>{count}</span>
            </button>
          );
        })}
      </div>

      {/* 검색 + 필터 */}
      <div className="flex flex-col sm:flex-row gap-2 mb-4">
        <div className="relative flex-1">
          <Search size={14} className="absolute left-3 top-1/2 -translate-y-1/2 text-gray-400" />
          <input
            type="text"
            value={search}
            onChange={(e) => setSearch(e.target.value)}
            placeholder="셀러명, 연락처, 채널, 내용·메모 검색"
            className="w-full h-10 pl-9 pr-8 text-sm border border-gray-200 rounded-xl focus:outline-none focus:ring-2 focus:ring-brand-500 bg-white"
          />
          {search && (
            <button onClick={() => setSearch("")} aria-label="검색어 지우기" className="absolute right-2.5 top-1/2 -translate-y-1/2 text-gray-400 hover:text-gray-600">
              <X size={14} />
            </button>
          )}
        </div>
        <div className="flex gap-2">
          <select
            value={interestFilter}
            onChange={(e) => setInterestFilter(e.target.value)}
            className="h-10 flex-1 sm:flex-none px-3 text-sm border border-gray-200 rounded-xl bg-white focus:outline-none focus:ring-2 focus:ring-brand-500"
            aria-label="관심 서비스"
          >
            <option value="all">관심 서비스 전체</option>
            {Object.entries(CONSULT_INTEREST_LABEL).map(([k, v]) => <option key={k} value={k}>{v}</option>)}
            {hasLegacy && <option value="none">선택 없음(이전 양식)</option>}
          </select>
          <select
            value={sourceFilter}
            onChange={(e) => setSourceFilter(e.target.value)}
            className="h-10 flex-1 sm:flex-none px-3 text-sm border border-gray-200 rounded-xl bg-white focus:outline-none focus:ring-2 focus:ring-brand-500"
            aria-label="접수 위치"
          >
            <option value="all">접수 위치 전체</option>
            {Object.entries(INTRO_SOURCE_LABEL).map(([k, v]) => <option key={k} value={k}>{v}</option>)}
            <option value="none">기록 없음</option>
          </select>
        </div>
      </div>

      <div className="space-y-3">
        {filtered.length === 0 ? (
          <EmptyState
            title={search || statusFilter !== "all" || interestFilter !== "all" || sourceFilter !== "all" ? "조건에 맞는 상담이 없어요" : "아직 들어온 가입 상담이 없어요"}
          />
        ) : pageItems.map((c) => {
          const open = openId === c.id;
          const st = consultStatusInfo(c.status);
          const statusKey = cleanConsultStatus(c.status) ?? "NEW";
          const interest = cleanConsultInterest(c.interest);
          const src = introSourceInfo(c);
          const legacy = !c.interest;
          const busy = saving === c.id;
          const note = noteText[c.id] ?? "";
          return (
            <div key={c.id} className="bg-white rounded-xl border border-gray-100 overflow-hidden">
              <button
                onClick={() => setOpenId(open ? null : c.id)}
                aria-expanded={open}
                className="w-full flex items-start gap-3 p-4 text-left hover:bg-gray-50 transition-colors"
              >
                <div className="flex-1 min-w-0">
                  <div className="flex items-center gap-1.5 mb-1.5 flex-wrap">
                    <StatusBadge tone={st.tone}>{st.label}</StatusBadge>
                    {interest && <StatusBadge tone="neutral" className="bg-brand-50 text-brand-700">{CONSULT_INTEREST_LABEL[interest]}</StatusBadge>}
                    <StatusBadge className={VIA_BADGE[src.kind]}>{src.label}</StatusBadge>
                    {c.joinedSeller && statusKey !== "JOINED" && (
                      <StatusBadge tone="success" icon={<UserCheck size={11} />}>셀러 가입 확인</StatusBadge>
                    )}
                  </div>
                  <div className="flex items-center gap-x-2 gap-y-0.5 text-sm text-gray-800 flex-wrap">
                    <span className="font-semibold break-all">{c.name}</span>
                    <span className="text-gray-400 text-xs break-all">{c.channelUrl ? c.channelUrl.replace(/^https?:\/\//, "") : `${c.channelType} · ${c.channelName}`}</span>
                  </div>
                  {c.message && !open && <p className="mt-1 text-xs text-gray-500 line-clamp-1 break-all">{c.message}</p>}
                  <div className="flex items-center gap-3 mt-1 text-[11px] text-gray-400 flex-wrap tabular-nums">
                    <span>{c.contact}</span>
                    <span>{fmtDateTime(c.createdAt)}</span>
                    {c.notes.length > 0 && <span>메모·이력 {c.notes.length}</span>}
                  </div>
                </div>
                <span className={`text-gray-400 flex-shrink-0 mt-1 transition-transform ${open ? "rotate-180" : ""}`} aria-hidden>▾</span>
              </button>

              {open && (
                <div className="border-t border-gray-100 p-4 bg-gray-50/50 space-y-4">
                  {/* 상태 바꾸기 */}
                  <div>
                    <p className="text-xs font-semibold text-gray-500 mb-1.5">진행 상태</p>
                    <div className="flex flex-wrap gap-1.5">
                      {CONSULT_STATUSES.map((k) => {
                        const on = statusKey === k;
                        return (
                          <button
                            key={k}
                            disabled={busy || on}
                            onClick={() => save(c.id, { status: k })}
                            className={`h-8 px-3 rounded-lg text-xs font-semibold border transition-colors disabled:cursor-default ${on ? "bg-gray-900 border-gray-900 text-white tone-on" : "bg-white border-gray-200 text-gray-600 hover:border-gray-400 disabled:opacity-50"}`}
                          >
                            {CONSULT_STATUS[k].label}
                          </button>
                        );
                      })}
                    </div>
                  </div>

                  {c.joinedSeller && (
                    <div className="flex items-start gap-2 rounded-xl bg-emerald-50 border border-emerald-100 px-3 py-2.5 text-xs text-emerald-800">
                      <UserCheck size={14} className="mt-0.5 flex-shrink-0" />
                      <div className="min-w-0">
                        같은 번호로 가입한 셀러가 있어요:{" "}
                        {c.joinedSeller.slug ? (
                          <a href={`/shop/${c.joinedSeller.slug}`} target="_blank" rel="noreferrer" className="font-bold underline">{c.joinedSeller.shopName || c.joinedSeller.name}</a>
                        ) : (
                          <b>{c.joinedSeller.shopName || c.joinedSeller.name}</b>
                        )}
                        {" "}· 가입일 {fmtDate(c.joinedSeller.joinedAt)}
                        {statusKey !== "JOINED" && (
                          <button disabled={busy} onClick={() => save(c.id, { status: "JOINED" })} className="ml-2 font-bold text-emerald-700 underline disabled:opacity-50">
                            가입 완료로 바꾸기
                          </button>
                        )}
                      </div>
                    </div>
                  )}

                  <dl className="grid grid-cols-[5.5rem_minmax(0,1fr)] gap-x-3 gap-y-2 text-sm">
                    <dt className="text-xs text-gray-500 pt-0.5">관심 서비스</dt>
                    <dd className="text-gray-900">{interest ? CONSULT_INTEREST_LABEL[interest] : <span className="text-gray-400">이전 양식 (선택 없음)</span>}</dd>
                    <dt className="text-xs text-gray-500 pt-0.5">셀러명/상호</dt>
                    <dd className="text-gray-900 font-medium break-all">{c.name}</dd>
                    <dt className="text-xs text-gray-500 pt-0.5">연락처</dt>
                    <dd>
                      <a href={`tel:${c.contact.replace(/[^0-9]/g, "")}`} className="inline-flex items-center gap-1 text-blue-600 font-medium hover:underline tabular-nums">
                        <Phone size={12} /> {c.contact}
                      </a>
                    </dd>
                    <dt className="text-xs text-gray-500 pt-0.5">방송 채널</dt>
                    <dd className="break-all">
                      {c.channelUrl ? (
                        <a href={c.channelUrl} target="_blank" rel="noreferrer noopener" className="inline-flex items-center gap-1 text-blue-600 hover:underline">
                          {c.channelUrl.replace(/^https?:\/\//, "")} <ExternalLink size={11} className="flex-shrink-0" />
                        </a>
                      ) : (
                        <span className="text-gray-900">{c.channelType} · {c.channelName}</span>
                      )}
                    </dd>
                    <dt className="text-xs text-gray-500 pt-0.5">접수 일시</dt>
                    <dd className="text-gray-900 tabular-nums">{fmtDateTime(c.createdAt)}</dd>
                    <dt className="text-xs text-gray-500 pt-0.5">접수 위치</dt>
                    <dd className="text-gray-900">
                      {c.source ? src.label : <span className="text-gray-400">기록 없음 (이전 양식)</span>}
                      {c.shopName && c.shopSlug && (
                        <> · <a href={`/shop/${c.shopSlug}`} target="_blank" rel="noreferrer" className="text-emerald-700 font-medium hover:underline">{c.shopName}</a></>
                      )}
                    </dd>
                    {c.pagePath && (
                      <>
                        <dt className="text-xs text-gray-500 pt-0.5">문의한 화면</dt>
                        <dd className="text-gray-500 text-xs break-all pt-0.5">{c.pagePath}</dd>
                      </>
                    )}
                    <dt className="text-xs text-gray-500 pt-0.5">개인정보 동의</dt>
                    <dd className="text-gray-900 text-xs pt-0.5 tabular-nums">
                      {c.privacyAgreedAt ? fmtDateTime(c.privacyAgreedAt) : <span className="text-gray-400">기록 없음 (이전 양식)</span>}
                    </dd>
                  </dl>

                  <div>
                    <p className="text-xs font-semibold text-gray-500 mb-1">문의 내용</p>
                    {c.message ? (
                      <p className="text-sm text-gray-800 bg-white rounded-lg p-3 border border-gray-100 whitespace-pre-wrap break-words">{c.message}</p>
                    ) : (
                      <p className="text-xs text-gray-400 bg-white rounded-lg p-3 border border-gray-100">
                        {legacy && !c.source ? "이전 양식으로 접수되어 문의 내용 칸이 없었습니다." : "문의 내용을 적지 않았습니다. (선택 입력)"}
                      </p>
                    )}
                  </div>

                  {/* 상담 메모 */}
                  <div>
                    <p className="text-xs font-semibold text-gray-500 mb-1">상담 메모</p>
                    <textarea
                      value={note}
                      onChange={(e) => setNoteText((p) => ({ ...p, [c.id]: e.target.value.slice(0, CONSULT_NOTE_MAX) }))}
                      placeholder="통화 내용, 다음 연락 예정 등을 남겨 두세요"
                      rows={3}
                      className="w-full text-sm border border-gray-200 rounded-xl p-3 resize-none bg-white focus:outline-none focus:ring-2 focus:ring-brand-500"
                    />
                    <div className="flex justify-end mt-1.5">
                      <button
                        disabled={busy || !note.trim()}
                        onClick={() => save(c.id, { note })}
                        className="h-9 px-4 rounded-xl bg-brand-600 text-white text-xs font-bold hover:bg-brand-700 transition-colors disabled:opacity-40 disabled:cursor-not-allowed"
                      >
                        {busy ? "저장 중…" : "메모 저장"}
                      </button>
                    </div>
                  </div>

                  {/* 이력 */}
                  {c.notes.length > 0 && (
                    <div>
                      <p className="text-xs font-semibold text-gray-500 mb-1.5">메모·상태 이력</p>
                      <ol className="space-y-2">
                        {[...c.notes].reverse().map((n) => (
                          <li key={n.id} className="bg-white rounded-lg border border-gray-100 px-3 py-2">
                            <div className="flex items-center gap-2 text-[11px] text-gray-400 flex-wrap tabular-nums">
                              <span>{fmtDateTime(n.createdAt)}</span>
                              {n.authorName && <span>· {n.authorName}</span>}
                              {n.statusTo && (
                                <span className="text-gray-600 font-semibold">
                                  {consultStatusInfo(n.statusFrom).label} → {consultStatusInfo(n.statusTo).label}
                                </span>
                              )}
                            </div>
                            {n.content && <p className="mt-1 text-sm text-gray-800 whitespace-pre-wrap break-words">{n.content}</p>}
                          </li>
                        ))}
                      </ol>
                    </div>
                  )}
                </div>
              )}
            </div>
          );
        })}
      </div>
      <Pagination currentPage={page} totalPages={totalPages} onPageChange={setPage} />
    </div>
  );
}
