"use client";

import { useState, useEffect } from "react";
import { X, ChevronLeft, Pin, Paperclip, ChevronRight } from "lucide-react";

interface Notice {
  id: number;
  title: string;
  content: string;
  imageUrl?: string | null;
  fileUrl?: string | null;
  fileName?: string | null;
  isPinned: boolean;
  createdAt: string;
}

interface NoticeModalProps {
  notices: Notice[];
  initialId?: number;
  onClose: () => void;
}

function formatDate(dateStr: string) {
  return new Date(dateStr).toLocaleDateString("ko-KR", { year: "numeric", month: "long", day: "numeric" });
}

export default function NoticeModal({ notices, initialId, onClose }: NoticeModalProps) {
  const [view, setView] = useState<"list" | "detail">(initialId ? "detail" : "list");
  const [selectedId, setSelectedId] = useState<number | null>(initialId ?? null);

  const selected = notices.find((n) => n.id === selectedId) ?? null;

  // ESC 닫기
  useEffect(() => {
    const handler = (e: KeyboardEvent) => { if (e.key === "Escape") onClose(); };
    window.addEventListener("keydown", handler);
    return () => window.removeEventListener("keydown", handler);
  }, [onClose]);

  // 배경 스크롤 잠금
  useEffect(() => {
    document.body.style.overflow = "hidden";
    return () => { document.body.style.overflow = ""; };
  }, []);

  function openDetail(notice: Notice) {
    setSelectedId(notice.id);
    setView("detail");
  }

  function goBack() {
    setView("list");
    setSelectedId(null);
  }

  const currentIdx = selected ? notices.findIndex((n) => n.id === selected.id) : -1;

  return (
    <>
      {/* 배경 오버레이 */}
      <div className="fixed inset-0 z-50 flex items-end sm:items-center justify-center bg-black/40" onClick={onClose}>
        {/* 모달 컨테이너: 모바일=바텀시트, PC=중앙 모달 */}
        <div
          className="relative w-full sm:max-w-2xl bg-white rounded-t-3xl sm:rounded-2xl shadow-2xl flex flex-col max-h-[85vh] sm:max-h-[80vh]"
          onClick={(e) => e.stopPropagation()}
        >
          {/* 헤더 */}
          <div className="flex items-center gap-3 px-5 py-4 border-b border-gray-100 flex-shrink-0">
            {view === "detail" && notices.length > 0 && (
              <button onClick={goBack} className="p-1.5 rounded-lg hover:bg-gray-100 text-gray-500 flex-shrink-0">
                <ChevronLeft size={18} />
              </button>
            )}
            <h2 className="flex-1 text-base font-bold text-gray-900 truncate">
              {view === "list" ? "공지사항" : (selected?.title ?? "")}
            </h2>
            {/* 상세에서 이전/다음 탐색 */}
            {view === "detail" && notices.length > 1 && (
              <div className="flex items-center gap-1 flex-shrink-0">
                <button
                  onClick={() => { const prev = notices[currentIdx - 1]; if (prev) setSelectedId(prev.id); }}
                  disabled={currentIdx <= 0}
                  className="p-1.5 rounded-lg hover:bg-gray-100 disabled:opacity-30"
                >
                  <ChevronLeft size={15} />
                </button>
                <span className="text-xs text-gray-400">{currentIdx + 1}/{notices.length}</span>
                <button
                  onClick={() => { const next = notices[currentIdx + 1]; if (next) setSelectedId(next.id); }}
                  disabled={currentIdx >= notices.length - 1}
                  className="p-1.5 rounded-lg hover:bg-gray-100 disabled:opacity-30"
                >
                  <ChevronRight size={15} />
                </button>
              </div>
            )}
            <button onClick={onClose} className="p-1.5 rounded-lg hover:bg-gray-100 text-gray-500 flex-shrink-0">
              <X size={18} />
            </button>
          </div>

          {/* 바디 */}
          <div className="flex-1 overflow-y-auto">
            {view === "list" ? (
              <ul className="divide-y divide-gray-50">
                {notices.length === 0 && (
                  <li className="py-12 text-center text-sm text-gray-400">등록된 공지사항이 없습니다.</li>
                )}
                {notices.map((n) => (
                  <li key={n.id}>
                    <button
                      onClick={() => openDetail(n)}
                      className="w-full text-left px-5 py-4 hover:bg-gray-50 transition-colors flex items-start gap-3"
                    >
                      {n.isPinned && <Pin size={13} className="text-brand-500 mt-0.5 flex-shrink-0" />}
                      <div className="flex-1 min-w-0">
                        <p className={`text-sm font-medium text-gray-900 truncate ${n.isPinned ? "" : "pl-0"}`}>{n.title}</p>
                        <p className="text-[11px] text-gray-400 mt-0.5">{formatDate(n.createdAt)}</p>
                      </div>
                      <ChevronRight size={15} className="text-gray-300 mt-0.5 flex-shrink-0" />
                    </button>
                  </li>
                ))}
              </ul>
            ) : selected ? (
              <div className="px-5 py-5 space-y-4">
                <div className="flex items-center gap-2">
                  {selected.isPinned && <span className="inline-flex items-center gap-1 text-[10px] bg-brand-100 text-brand-700 font-bold px-2 py-0.5 rounded-full"><Pin size={9} /> 공지</span>}
                  <span className="text-xs text-gray-400">{formatDate(selected.createdAt)}</span>
                </div>
                {selected.imageUrl && (
                  <div className="rounded-xl overflow-hidden bg-gray-100">
                    <img src={selected.imageUrl} alt="" className="w-full object-contain max-h-64" />
                  </div>
                )}
                <div className="text-sm text-gray-700 leading-relaxed whitespace-pre-wrap">{selected.content}</div>
                {selected.fileUrl && (
                  <a
                    href={selected.fileUrl}
                    target="_blank"
                    rel="noopener noreferrer"
                    className="inline-flex items-center gap-2 text-sm text-blue-600 hover:underline bg-blue-50 rounded-xl px-4 py-2.5"
                  >
                    <Paperclip size={14} />
                    {selected.fileName || "첨부파일 다운로드"}
                  </a>
                )}
              </div>
            ) : null}
          </div>

          {/* 드래그 핸들 (모바일) */}
          <div className="absolute top-2.5 left-1/2 -translate-x-1/2 w-10 h-1 rounded-full bg-gray-200 sm:hidden" />
        </div>
      </div>
    </>
  );
}
