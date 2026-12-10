"use client";

import { useEffect, useState } from "react";
import { Bot, User, Loader2, X, ChevronDown, AlertCircle } from "lucide-react";
import { Icon } from "@/components/shared/Icon";

type ChatMsg = {
  id: string;
  role: "USER" | "BOT";
  source: "TYPED" | "FAQ_CLICK" | "SYSTEM";
  text: string;
  matched: boolean | null;
  createdAt: string;
};

type ChatSession = {
  sessionId: string;
  startedAt: string | null;
  lastAt: string | null;
  userId: string | null;
  userName: string | null;
  userEmail: string | null;
  pagePath: string | null;
  firstQuestion: string;
  questionCount: number;
  typedCount: number;
  unmatchedCount: number;
  messages: ChatMsg[];
};

function fmtDateTime(iso: string | null) {
  if (!iso) return "-";
  return new Date(iso).toLocaleString("ko-KR", {
    year: "2-digit",
    month: "2-digit",
    day: "2-digit",
    hour: "2-digit",
    minute: "2-digit",
  });
}

function fmtTime(iso: string) {
  return new Date(iso).toLocaleTimeString("ko-KR", { hour: "2-digit", minute: "2-digit" });
}

// 문의하기 > 챗봇 FAQ 에서 오간 대화를 세션 단위로 보여준다.
// FAQ 에 없어 상담원 안내로 떨어진 질문(미답변)이 FAQ 보강 대상이라 따로 강조한다.
export default function AdminFaqChatLogs() {
  const [sessions, setSessions] = useState<ChatSession[]>([]);
  const [total, setTotal] = useState(0);
  const [page, setPage] = useState(1);
  const [pageSize, setPageSize] = useState(20);
  const [q, setQ] = useState("");
  const [query, setQuery] = useState("");
  const [unmatchedOnly, setUnmatchedOnly] = useState(false);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState("");
  const [expanded, setExpanded] = useState<string | null>(null);

  useEffect(() => {
    let alive = true;
    setLoading(true);
    setError("");
    const params = new URLSearchParams({ page: String(page) });
    if (query) params.set("q", query);
    if (unmatchedOnly) params.set("unmatched", "1");
    fetch(`/api/admin/faq-chat-logs?${params.toString()}`, { cache: "no-store" })
      .then(async (r) => {
        const d = await r.json();
        if (!r.ok) throw new Error(d?.error || "불러오지 못했습니다.");
        return d;
      })
      .then((d) => {
        if (!alive) return;
        setSessions(d.sessions || []);
        setTotal(d.total || 0);
        setPageSize(d.pageSize || 20);
      })
      .catch((e) => alive && setError(e.message))
      .finally(() => alive && setLoading(false));
    return () => {
      alive = false;
    };
  }, [page, query, unmatchedOnly]);

  const totalPages = Math.max(1, Math.ceil(total / pageSize));

  return (
    <div className="space-y-4">
      <div className="flex flex-col sm:flex-row sm:items-center gap-2">
        <div className="relative flex-1">
          <Icon name="Search" size={14} className="absolute left-3 top-1/2 -translate-y-1/2 text-gray-400" />
          <input
            type="text"
            value={q}
            onChange={(e) => setQ(e.target.value)}
            onKeyDown={(e) => {
              if (e.key === "Enter") {
                setPage(1);
                setQuery(q.trim());
              }
            }}
            placeholder="질문 내용, 이름, 이메일 검색 후 Enter"
            className="w-full pl-9 pr-8 py-2 text-sm border border-gray-200 rounded-lg focus:outline-none focus:ring-2 focus:ring-brand-500 bg-white"
          />
          {q && (
            <button
              onClick={() => {
                setQ("");
                setQuery("");
                setPage(1);
              }}
              className="absolute right-2.5 top-1/2 -translate-y-1/2 text-gray-400 hover:text-gray-600"
            >
              <X size={14} />
            </button>
          )}
        </div>
        <button
          onClick={() => {
            setUnmatchedOnly((v) => !v);
            setPage(1);
          }}
          className={`px-3 py-2 text-xs font-medium rounded-lg transition-colors whitespace-nowrap ${
            unmatchedOnly ? "bg-orange-500 text-white" : "bg-gray-100 text-gray-500 hover:bg-gray-200"
          }`}
        >
          FAQ 미답변 질문만
        </button>
      </div>

      <p className="text-xs text-gray-400">
        대화 {total.toLocaleString("ko-KR")}건 · 채팅창을 연 단위로 묶어 최신순 표시
      </p>

      {error && (
        <div className="flex items-center gap-2 text-red-600 text-sm bg-red-50 rounded-lg px-3 py-2">
          <AlertCircle size={14} /> {error}
        </div>
      )}

      {loading ? (
        <div className="flex items-center justify-center py-16 text-gray-400 gap-2">
          <Loader2 size={16} className="animate-spin" /> <span className="text-sm">불러오는 중…</span>
        </div>
      ) : sessions.length === 0 ? (
        <div className="text-center py-20 text-gray-400 bg-white rounded-xl border border-gray-100">
          <Bot size={44} strokeWidth={1.2} className="mx-auto mb-3 opacity-30" />
          <p className="text-sm">{query || unmatchedOnly ? "조건에 맞는 대화가 없습니다." : "아직 기록된 챗봇 대화가 없습니다."}</p>
        </div>
      ) : (
        <div className="space-y-3">
          {sessions.map((s) => {
            const open = expanded === s.sessionId;
            return (
              <div key={s.sessionId} className="bg-white rounded-xl border border-gray-100 overflow-hidden">
                <button
                  onClick={() => setExpanded(open ? null : s.sessionId)}
                  className="w-full flex items-center gap-3 p-4 text-left hover:bg-gray-50 transition-colors"
                >
                  <div
                    className={`w-2 h-2 rounded-full flex-shrink-0 ${s.unmatchedCount > 0 ? "bg-orange-500" : "bg-green-500"}`}
                  />
                  <div className="flex-1 min-w-0">
                    <div className="flex items-center gap-2 mb-0.5 flex-wrap">
                      <span className="text-[10px] px-2 py-0.5 rounded-full bg-gray-100 text-gray-600 font-medium">
                        질문 {s.questionCount}건
                      </span>
                      {s.typedCount > 0 && (
                        <span className="text-[10px] px-2 py-0.5 rounded-full bg-blue-50 text-blue-600 font-medium">
                          직접 입력 {s.typedCount}
                        </span>
                      )}
                      {s.unmatchedCount > 0 && (
                        <span className="text-[10px] px-2 py-0.5 rounded-full bg-orange-50 text-orange-600 font-medium">
                          FAQ 미답변 {s.unmatchedCount}
                        </span>
                      )}
                    </div>
                    <p className="text-sm text-gray-900 truncate">{s.firstQuestion || "(질문 없음)"}</p>
                    <div className="flex items-center gap-3 mt-1 text-[10px] text-gray-400 flex-wrap">
                      <span className="flex items-center gap-0.5">
                        <User size={10} /> {s.userName || "비회원"}
                        {s.userEmail ? ` · ${s.userEmail}` : ""}
                      </span>
                      <span className="flex items-center gap-0.5">
                        <Icon name="Clock" size={10} /> {fmtDateTime(s.startedAt)}
                      </span>
                      {s.pagePath && <span className="truncate max-w-[200px]">{s.pagePath}</span>}
                    </div>
                  </div>
                  <ChevronDown size={16} className={`text-gray-400 transition-transform ${open ? "rotate-180" : ""}`} />
                </button>

                {open && (
                  <div className="border-t border-gray-100 p-4 bg-gray-50/60 space-y-2">
                    {s.messages.map((m) => {
                      const isUser = m.role === "USER";
                      const isUnmatched = m.role === "BOT" && m.matched === false;
                      return (
                        <div key={m.id} className={`flex ${isUser ? "justify-end" : "justify-start"}`}>
                          <div className="max-w-[85%]">
                            <div
                              className={`px-3 py-2 rounded-2xl text-[13px] whitespace-pre-line ${
                                isUser
                                  ? "bg-brand-600 text-white rounded-br-md"
                                  : isUnmatched
                                    ? "bg-orange-50 text-orange-800 border border-orange-200 rounded-bl-md"
                                    : "bg-white text-gray-800 border border-gray-100 rounded-bl-md"
                              }`}
                            >
                              {m.text}
                            </div>
                            <p className={`text-[10px] text-gray-400 mt-0.5 ${isUser ? "text-right" : ""}`}>
                              {isUser
                                ? m.source === "FAQ_CLICK"
                                  ? "자주 묻는 질문 버튼"
                                  : "직접 입력"
                                : isUnmatched
                                  ? "FAQ 미매칭 → 상담원 안내"
                                  : m.source === "SYSTEM"
                                    ? "시스템"
                                    : "FAQ 답변"}
                              {" · "}
                              {fmtTime(m.createdAt)}
                            </p>
                          </div>
                        </div>
                      );
                    })}
                  </div>
                )}
              </div>
            );
          })}
        </div>
      )}

      {totalPages > 1 && (
        <div className="flex items-center justify-center gap-2 pt-2">
          <button
            onClick={() => setPage((p) => Math.max(1, p - 1))}
            disabled={page <= 1}
            className="px-3 py-1.5 text-xs rounded-lg bg-gray-100 text-gray-600 disabled:opacity-40"
          >
            이전
          </button>
          <span className="text-xs text-gray-500">
            {page} / {totalPages}
          </span>
          <button
            onClick={() => setPage((p) => Math.min(totalPages, p + 1))}
            disabled={page >= totalPages}
            className="px-3 py-1.5 text-xs rounded-lg bg-gray-100 text-gray-600 disabled:opacity-40"
          >
            다음
          </button>
        </div>
      )}
    </div>
  );
}
