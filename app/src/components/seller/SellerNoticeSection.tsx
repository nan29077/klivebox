"use client";

import { useState } from "react";
import { Pin, ChevronRight, Bell } from "lucide-react";
import NoticeModal from "@/components/shared/NoticeModal";
import { fmtDate } from "@/lib/format";

interface Notice {
  id: number;
  title: string;
  content: string;
  imageUrl: string | null;
  fileUrl: string | null;
  fileName: string | null;
  isPinned: boolean;
  createdAt: string;
}

interface Props {
  notices: Notice[];
}

export default function SellerNoticeSection({ notices }: Props) {
  const [modalOpen, setModalOpen] = useState(false);
  const [initialId, setInitialId] = useState<number | undefined>(undefined);

  if (notices.length === 0) return null;

  const preview = notices.slice(0, 3);

  function openDetail(id: number) {
    setInitialId(id);
    setModalOpen(true);
  }

  function openAll() {
    setInitialId(undefined);
    setModalOpen(true);
  }

  return (
    <>
      <div className="bg-white rounded-xl border border-gray-100 overflow-hidden">
        <div className="flex items-center justify-between px-5 py-3.5 border-b border-gray-50">
          <div className="flex items-center gap-2">
            <Bell size={14} className="text-brand-500" />
            <h2 className="text-sm font-bold text-gray-900">공지사항</h2>
          </div>
          <button type="button" onClick={openAll} className="text-[11px] text-gray-400 hover:text-gray-600 transition-colors">
            전체 공지사항 보기 →
          </button>
        </div>
        <ul className="divide-y divide-gray-50">
          {preview.map((n) => (
            <li key={n.id}>
              <button
                type="button"
                onClick={() => openDetail(n.id)}
                className="w-full text-left flex items-center gap-3 px-5 py-3 hover:bg-gray-50/50 transition-colors"
              >
                {n.isPinned && <Pin size={12} className="text-brand-500 flex-shrink-0" />}
                <span className={`flex-1 text-[13px] font-medium text-gray-800 truncate ${!n.isPinned ? "pl-0" : ""}`}>
                  {n.title}
                </span>
                <span className="text-[11px] text-gray-400 flex-shrink-0 mr-1">
                  {fmtDate(n.createdAt)}
                </span>
                <ChevronRight size={13} className="text-gray-300 flex-shrink-0" />
              </button>
            </li>
          ))}
        </ul>
      </div>

      {modalOpen && (
        <NoticeModal
          notices={notices}
          initialId={initialId}
          onClose={() => setModalOpen(false)}
        />
      )}
    </>
  );
}
