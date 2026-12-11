"use client";

import { Icon } from "@/components/shared/Icon";
import { useCallback, useState, useMemo, useEffect } from "react";
import Link from "next/link";
import { usePathname, useRouter, useSearchParams } from "next/navigation";
import { RefreshCw, Settings, X } from "lucide-react";
import Pagination, { usePagination } from "@/components/shared/Pagination";
import AdminFaqChatLogs from "@/components/admin/AdminFaqChatLogs";
import AdminSignupConsults from "@/components/admin/AdminSignupConsults";
import { inquiryViaInfo, type InquiryVia } from "@/lib/inquirySource";
import type { InquiryMessage } from "@/lib/inquiryInbox";

interface Inquiry {
  id: string;
  name: string;
  email: string;
  category: string;
  message: string;
  reply: string | null;
  status: "pending" | "replied";
  createdAt: string;
  // 접수 경로 (없으면 기능 추가 이전 문의)
  via?: InquiryVia;
  shopSlug?: string | null;
  shopName?: string | null;
  pagePath?: string | null;
  conversation: InquiryMessage[];
}

// 접수 경로 배지 색
const VIA_BADGE: Record<"SHOP" | "MAIN" | "MALL" | "UNKNOWN", string> = {
  SHOP: "bg-emerald-50 text-emerald-700 border border-emerald-100",
  MALL: "bg-[#fff0f2] text-[#0050c8] border border-[#ffd2d7]",
  MAIN: "bg-blue-50 text-blue-600 border border-blue-100",
  UNKNOWN: "bg-gray-50 text-gray-400 border border-gray-100",
};

// 한국 시간 기준 "2026. 10. 6. 오후 2:05"
function formatKst(iso: string) {
  try {
    return new Date(iso).toLocaleString("ko-KR", {
      timeZone: "Asia/Seoul",
      year: "numeric",
      month: "2-digit",
      day: "2-digit",
      hour: "2-digit",
      minute: "2-digit",
    });
  } catch {
    return iso;
  }
}

export default function AdminInquiriesPage() {
  const [inquiries, setInquiries] = useState<Inquiry[]>([]);
  const [searchQuery, setSearchQuery] = useState("");
  // 1:1 문의 / 챗봇 FAQ 대화 / 가입 상담(예전 도입문의 포함) 탭
  const [tab, setTab] = useState<"inquiry" | "chatbot" | "consult" | "mall">(
    "inquiry",
  );
  const [consultSummary, setConsultSummary] = useState<{
    total: number;
    fresh: number;
  } | null>(null);

  // 사이드바 배지(/admin/inquiries?tab=consult)로 들어오면 가입 상담 탭부터
  const router = useRouter();
  const pathname = usePathname() ?? "/admin/inquiries";
  const searchParams = useSearchParams();
  const tabParam = searchParams?.get("tab");
  useEffect(() => {
    if (
      tabParam === "consult" ||
      tabParam === "mall" ||
      tabParam === "inquiry" ||
      tabParam === "chatbot"
    )
      setTab(tabParam);
  }, [tabParam]);

  const [inboxLoading, setInboxLoading] = useState(true);
  const [inboxError, setInboxError] = useState("");
  const loadInquiries = useCallback(async (signal?: AbortSignal) => {
    setInboxLoading(true);
    setInboxError("");
    try {
      const res = await fetch("/api/public/inquiry", { signal, cache: "no-store" });
      if (!res.ok) throw new Error();
      const items: Inquiry[] = await res.json();
      if (!signal?.aborted) setInquiries(items);
    } catch {
      if (!signal?.aborted) setInboxError("문의함을 불러오지 못했습니다. 다시 불러오기를 눌러 주세요.");
    } finally {
      if (!signal?.aborted) setInboxLoading(false);
    }
  }, []);
  const selectedInquiryId = searchParams?.get("id");
  useEffect(() => {
    const controller = new AbortController();
    void loadInquiries(controller.signal);
    return () => controller.abort();
  }, [loadInquiries, selectedInquiryId]);

  const [replyText, setReplyText] = useState<Record<string, string>>({});
  const [expandedId, setExpandedId] = useState<string | null>(null);
  const [filter, setFilter] = useState<"all" | "pending" | "replied">("all");
  // 접수 경로 필터: all | MAIN | SHOP | UNKNOWN | shop:<slug>
  const [viaFilter, setViaFilter] = useState<string>("all");

  useEffect(() => {
    if (!selectedInquiryId) return;
    setTab("inquiry");
    setFilter("all");
    setViaFilter("all");
    setSearchQuery(selectedInquiryId);
    setExpandedId(selectedInquiryId);
  }, [selectedInquiryId]);

  // 경로 필터 목록에 쓸 셀러샵별 건수
  const shopOptions = useMemo(() => {
    const m = new Map<string, { slug: string; name: string; count: number }>();
    for (const i of inquiries) {
      if (inquiryViaInfo(i).kind !== "SHOP" || !i.shopSlug) continue;
      const cur = m.get(i.shopSlug) ?? {
        slug: i.shopSlug,
        name: i.shopName || i.shopSlug,
        count: 0,
      };
      cur.count++;
      m.set(i.shopSlug, cur);
    }
    return Array.from(m.values()).sort(
      (a, b) => b.count - a.count || a.name.localeCompare(b.name, "ko"),
    );
  }, [inquiries]);
  const viaCounts = useMemo(() => {
    const c = { MAIN: 0, SHOP: 0, MALL: 0, UNKNOWN: 0 };
    for (const i of inquiries) c[inquiryViaInfo(i).kind]++;
    return c;
  }, [inquiries]);

  const filtered = useMemo(() => {
    let result = inquiries.filter((i) =>
      tab === "mall" ? i.via === "MALL" : i.via !== "MALL",
    );
    if (filter !== "all") result = result.filter((i) => i.status === filter);
    if (viaFilter !== "all") {
      result = result.filter((i) => {
        const kind = inquiryViaInfo(i).kind;
        if (viaFilter.startsWith("shop:"))
          return kind === "SHOP" && i.shopSlug === viaFilter.slice(5);
        return kind === viaFilter;
      });
    }
    if (searchQuery.trim()) {
      const q = searchQuery.toLowerCase();
      result = result.filter(
        (i) =>
          i.id.toLowerCase().includes(q) ||
          i.name.toLowerCase().includes(q) ||
          i.email.toLowerCase().includes(q) ||
          i.message.toLowerCase().includes(q) ||
          i.category.toLowerCase().includes(q) ||
          i.conversation.some((message) => message.text.toLowerCase().includes(q)) ||
          (i.shopName || "").toLowerCase().includes(q),
      );
    }
    const latest = (inquiry: Inquiry) => inquiry.conversation[inquiry.conversation.length - 1]?.createdAt ?? inquiry.createdAt;
    return result.sort((a, b) => latest(b).localeCompare(latest(a)));
  }, [inquiries, searchQuery, filter, viaFilter, tab]);

  const { pageItems, page, setPage, totalPages } = usePagination(filtered, 20);

  const [replying, setReplying] = useState<string | null>(null);
  const [replyError, setReplyError] = useState<{ id: string; message: string } | null>(null);

  // 답변은 서버에 저장한다 (예전에는 화면 상태만 바꿔 새로고침하면 사라졌다)
  const handleReply = async ({ id, conversation }: Inquiry) => {
    const text = replyText[id]?.trim();
    if (!text || replying) return;
    setReplying(id);
    setReplyError(null);
    try {
      const res = await fetch("/api/public/inquiry", {
        method: "PATCH",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ id, reply: text, lastMessageId: conversation[conversation.length - 1]?.id ?? null }),
      });
      const data = await res.json().catch(() => null);
      const saved = data?.inquiry as Inquiry | undefined;
      if (saved) setInquiries((prev) => prev.map((i) => i.id === id ? saved : i));
      if (!res.ok) throw new Error(data?.error || "답변 저장에 실패했습니다");
      setReplyText((prev) => ({ ...prev, [id]: "" }));
    } catch (e) {
      setReplyError({ id, message: e instanceof Error ? e.message : "답변 저장에 실패했습니다" });
    } finally {
      setReplying(null);
    }
  };

  const pendingCount = inquiries.filter(
    (i) => i.via !== "MALL" && i.status === "pending",
  ).length;
  const mallCount = inquiries.filter((i) => i.via === "MALL").length;
  const mallPending = inquiries.filter(
    (i) => i.via === "MALL" && i.status === "pending",
  ).length;

  return (
    <div className="animate-fade-in">
      <div className="flex flex-wrap items-center justify-between gap-3 mb-5">
        <div>
          <h1 className="text-xl font-bold text-gray-900 flex items-center gap-2">
            <Icon name="Message" size={20} className="text-brand-500" /> 문의
            관리
          </h1>
          <p className="text-sm text-gray-500">
            {tab === "mall"
              ? "폐쇄몰 문의 " + mallCount + "건 · 미답변 " + mallPending + "건"
              : tab === "inquiry"
                ? `총 ${inquiries.length}건 · 미답변 ${pendingCount}건`
                : tab === "consult"
                  ? consultSummary
                    ? `총 ${consultSummary.total}건 · 신규 ${consultSummary.fresh}건`
                    : "헤더 [상담 신청]·메인 배너·하단·셀러샵 하단에서 들어온 가입 상담"
                  : "문의하기 > 챗봇 FAQ 에서 방문자가 입력한 질문과 봇 응답"}
          </p>
        </div>
        <div className="flex flex-wrap gap-2 text-xs font-semibold">
          {(tab === "inquiry" || tab === "mall") && <button type="button" onClick={() => void loadInquiries()} disabled={inboxLoading || replying !== null} className="inline-flex items-center gap-1.5 rounded-lg border bg-white px-3 py-2 text-gray-700 disabled:opacity-50"><RefreshCw size={14}/>{inboxLoading ? "불러오는 중" : "다시 불러오기"}</button>}
          <Link href="/admin/contact-settings" className="inline-flex items-center gap-1.5 rounded-lg border bg-white px-3 py-2 text-gray-700"><Settings size={14}/>고객센터 설정</Link>
        </div>
      </div>

      {/* 탭 */}
      <div className="flex gap-1 bg-gray-100 rounded-xl p-1 w-fit max-w-full overflow-x-auto scrollbar-hide mb-4">
        {(
          [
            { key: "inquiry", label: "1:1 문의" },
            { key: "mall", label: "폐쇄몰 문의" },
            { key: "chatbot", label: "챗봇 FAQ 대화" },
            { key: "consult", label: "가입 상담" },
          ] as const
        ).map((t) => (
          <button
            key={t.key}
            onClick={() => {
              setTab(t.key);
              // 배지로 들어온 ?tab=consult 를 지워 두어야 다음에 배지를 눌러도 다시 가입 상담 탭으로 온다
              router.replace(pathname + "?tab=" + t.key, { scroll: false });
              setViaFilter("all");
              setFilter("all");
              if (selectedInquiryId && searchQuery === selectedInquiryId) setSearchQuery("");
              setPage(1);
            }}
            className={
              "px-3 sm:px-4 py-2 rounded-lg text-sm font-medium whitespace-nowrap transition-all " +
              (tab === t.key
                ? "bg-white text-gray-900 shadow-sm"
                : "text-gray-500 hover:text-gray-700")
            }
          >
            {t.label}
          </button>
        ))}
      </div>

      {tab === "chatbot" && <AdminFaqChatLogs />}

      {tab === "consult" && (
        <AdminSignupConsults onLoaded={setConsultSummary} />
      )}

      {(tab === "inquiry" || tab === "mall") && (
        <>
          {/* Search + Filter */}
          <div className="flex flex-col sm:flex-row sm:items-center gap-2 mb-4">
            <div className="relative flex-1 min-w-0">
              <Icon
                name="Search"
                size={14}
                className="absolute left-3 top-1/2 -translate-y-1/2 text-gray-400"
              />
              <input
                type="text"
                value={searchQuery}
                onChange={(e) => setSearchQuery(e.target.value)}
                placeholder="접수번호, 이름, 이메일, 내용, 쇼핑몰 검색"
                className="w-full pl-9 pr-8 py-2 text-sm border border-gray-200 rounded-lg focus:outline-none focus:ring-2 focus:ring-brand-500 bg-white"
              />
              {searchQuery && (
                <button
                  onClick={() => setSearchQuery("")}
                  className="absolute right-2.5 top-1/2 -translate-y-1/2 text-gray-400 hover:text-gray-600"
                >
                  <X size={14} />
                </button>
              )}
            </div>
            {tab !== "mall" && (
              <select
                value={viaFilter}
                onChange={(e) => {
                  setViaFilter(e.target.value);
                  setPage(1);
                }}
                className="px-3 py-2 text-xs border border-gray-200 rounded-lg bg-white focus:outline-none focus:ring-2 focus:ring-brand-500 sm:max-w-[12rem]"
                aria-label="접수 경로"
              >
                <option value="all">전체 경로</option>
                <option value="MAIN">
                  K LIVE BOX 본사이트 ({viaCounts.MAIN})
                </option>
                <option value="SHOP">셀러샵 전체 ({viaCounts.SHOP})</option>
                {shopOptions.map((o) => (
                  <option key={o.slug} value={`shop:${o.slug}`}>
                    · {o.name} ({o.count})
                  </option>
                ))}
                {viaCounts.UNKNOWN > 0 && (
                  <option value="UNKNOWN">
                    경로 기록 없음 ({viaCounts.UNKNOWN})
                  </option>
                )}
              </select>
            )}
            <div className="flex gap-1">
              {(["all", "pending", "replied"] as const).map((f) => (
                <button
                  key={f}
                  onClick={() => setFilter(f)}
                  className={`px-3 py-2 text-xs font-medium rounded-lg transition-colors ${filter === f ? "bg-gray-900 text-white tone-on" : "bg-gray-100 text-gray-500 hover:bg-gray-200"}`}
                >
                  {f === "all"
                    ? "전체"
                    : f === "pending"
                      ? "미답변"
                      : "답변완료"}
                </button>
              ))}
            </div>
          </div>

          {/* Inquiry List */}
          <div className="space-y-3">
            {inboxError && <p className="rounded-lg bg-red-50 px-4 py-3 text-sm text-red-700" role="alert">{inboxError}</p>}
            {inboxLoading && inquiries.length === 0 ? <p className="py-12 text-center text-sm text-gray-500" role="status">문의함을 불러오는 중입니다.</p> : filtered.length === 0 ? (
              <div className="text-center py-20 text-gray-400 bg-white rounded-xl border border-gray-100">
                <Icon
                  name="Message"
                  size={48}
                  strokeWidth={1.5}
                  className="mx-auto mb-3 opacity-30"
                />
                <p className="text-sm">
                  {searchQuery
                    ? "검색 결과가 없습니다."
                    : "문의 내역이 없습니다."}
                </p>
              </div>
            ) : (
              pageItems.map((inquiry) => (
                <div
                  key={inquiry.id}
                  className="bg-white rounded-xl border border-gray-100 overflow-hidden"
                >
                  <button
                    onClick={() =>
                      setExpandedId(
                        expandedId === inquiry.id ? null : inquiry.id,
                      )
                    }
                    className="w-full flex items-center gap-3 p-4 text-left hover:bg-gray-50 transition-colors"
                  >
                    <div
                      className={`w-2 h-2 rounded-full flex-shrink-0 ${inquiry.status === "pending" ? "bg-orange-500" : "bg-green-500"}`}
                    />
                    <div className="flex-1 min-w-0">
                      <div className="flex items-center gap-1.5 mb-0.5 flex-wrap">
                        <span className="text-[10px] px-2 py-0.5 rounded-full bg-gray-100 text-gray-600 font-medium">
                          {inquiry.category}
                        </span>
                        {(() => {
                          const v = inquiryViaInfo(inquiry);
                          return (
                            <span
                              className={`text-[10px] px-2 py-0.5 rounded-full font-medium ${VIA_BADGE[v.kind]}`}
                            >
                              {v.label}
                            </span>
                          );
                        })()}
                        <span
                          className={`text-[10px] px-2 py-0.5 rounded-full font-medium ${inquiry.status === "pending" ? "bg-orange-50 text-orange-600" : "bg-green-50 text-green-600"}`}
                        >
                          {inquiry.status === "pending" ? "미답변" : "답변완료"}
                        </span>
                      </div>
                      <p className="text-sm text-gray-900 truncate">
                        {inquiry.message}
                      </p>
                      <div className="flex items-center gap-x-3 gap-y-0.5 mt-1 text-[10px] text-gray-400 flex-wrap">
                        <span className="flex items-center gap-0.5">
                          <Icon name="MyPage" size={10} /> {inquiry.name}
                        </span>
                        <span className="flex items-center gap-0.5">
                          <Icon name="Mail" size={10} /> {inquiry.email}
                        </span>
                        <span className="flex items-center gap-0.5">
                          <Icon name="Clock" size={10} />{" "}
                          {new Date(inquiry.createdAt).toLocaleDateString(
                            "ko-KR",
                          )}
                        </span>
                      </div>
                    </div>
                    {expandedId === inquiry.id ? (
                      <Icon
                        name="ChevronDown"
                        size={16}
                        className="text-gray-400 rotate-180"
                      />
                    ) : (
                      <Icon
                        name="ChevronDown"
                        size={16}
                        className="text-gray-400"
                      />
                    )}
                  </button>

                  {expandedId === inquiry.id && (
                    <div className="border-t border-gray-100 p-4 bg-gray-50/50">
                      <div className="mb-3 flex flex-wrap items-center gap-x-3 gap-y-1 text-xs">
                        <span className="text-gray-500">접수 경로</span>
                        {inquiryViaInfo(inquiry).kind === "SHOP" &&
                        inquiry.shopSlug ? (
                          <a
                            href={`/shop/${inquiry.shopSlug}`}
                            target="_blank"
                            rel="noreferrer"
                            className="font-medium text-emerald-700 hover:underline"
                          >
                            {inquiry.shopName} 통해 문의
                          </a>
                        ) : (
                          <span className="font-medium text-gray-700">
                            {inquiryViaInfo(inquiry).label}
                          </span>
                        )}
                        {inquiry.pagePath && (
                          <span className="text-gray-400 break-all">
                            문의한 화면 {inquiry.pagePath}
                          </span>
                        )}
                        <span className="text-gray-400">
                          {formatKst(inquiry.createdAt)}
                        </span>
                        <span className="text-gray-500 break-all">접수번호 {inquiry.id}</span>
                      </div>
                      <div className="mb-3">
                        <p className="text-xs font-medium text-gray-500 mb-1">
                          문의 내용
                        </p>
                        <p className="text-sm text-gray-800 bg-white rounded-lg p-3 border border-gray-100 whitespace-pre-wrap break-words">
                          {inquiry.message}
                        </p>
                      </div>
                      {inquiry.conversation.length > 0 && <ol aria-label="문의 대화" className="mb-3 space-y-2">
                        {inquiry.conversation.map((message) => <li key={message.id} className={`rounded-lg border p-3 ${message.sender === "support" ? "border-green-100 bg-green-50" : "border-gray-100 bg-white"}`}>
                          <div className="mb-1 flex flex-wrap justify-between gap-x-2 text-xs"><strong>{message.sender === "support" ? "운영팀 답변" : "고객 추가 문의"}</strong><time dateTime={message.createdAt} className="text-gray-500">{formatKst(message.createdAt)}</time></div>
                          <p className="whitespace-pre-wrap break-words text-sm text-gray-800">{message.text}</p>
                        </li>)}
                      </ol>}
                      <div>
                        <p className="text-xs font-medium text-gray-500 mb-1">
                          {inquiry.reply ? "추가 답변" : "답변 작성"}
                        </p>
                        <div className="flex gap-2">
                          <textarea
                            value={replyText[inquiry.id] || ""}
                            onChange={(e) =>
                              setReplyText((prev) => ({
                                ...prev,
                                [inquiry.id]: e.target.value,
                              }))
                            }
                            placeholder="답변을 입력하세요..."
                            aria-label="운영팀 답변"
                            maxLength={6000}
                            className="flex-1 text-sm border border-gray-200 rounded-lg p-2.5 h-20 resize-none focus:outline-none focus:ring-2 focus:ring-brand-500"
                          />
                        </div>
                        {replyError?.id === inquiry.id && replying === null && (
                          <p className="mt-2 text-xs text-red-600" role="alert">
                            {replyError.message}
                          </p>
                        )}
                        <button
                          onClick={() => handleReply(inquiry)}
                          disabled={
                            !replyText[inquiry.id]?.trim() ||
                            replying !== null || inboxLoading
                          }
                          className="mt-2 flex items-center gap-1.5 px-4 py-2 bg-brand-600 text-white text-xs font-medium rounded-lg hover:bg-brand-700 transition-colors disabled:opacity-40 disabled:cursor-not-allowed"
                        >
                          <Icon name="Share" size={12} />{" "}
                          {replying === inquiry.id ? "저장 중..." : "답변 전송"}
                        </button>
                      </div>
                    </div>
                  )}
                </div>
              ))
            )}
          </div>
          <Pagination
            currentPage={page}
            totalPages={totalPages}
            onPageChange={setPage}
          />
        </>
      )}
    </div>
  );
}
