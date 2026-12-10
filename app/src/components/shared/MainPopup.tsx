"use client";

import { ChevronLeft } from "lucide-react";
import { Icon } from "@/components/shared/Icon";
import { useEffect, useState, useCallback } from "react";
import { X } from "lucide-react";

interface PopupItem {
  id: number;
  title: string;
  imageUrl: string;
  linkUrl: string | null;
}

const STORAGE_KEY = "main_popup_hidden_until";

function isHiddenToday(): boolean {
  try {
    const val = localStorage.getItem(STORAGE_KEY);
    if (!val) return false;
    return Date.now() < parseInt(val, 10);
  } catch {
    return false;
  }
}

function hideForToday() {
  try {
    const until = Date.now() + 24 * 60 * 60 * 1000;
    localStorage.setItem(STORAGE_KEY, String(until));
  } catch {}
}

export default function MainPopup({ popups }: { popups: PopupItem[] }) {
  const [visible, setVisible] = useState(false);
  const [current, setCurrent] = useState(0);
  const [touchStartX, setTouchStartX] = useState<number | null>(null);

  useEffect(() => {
    if (popups.length === 0) return;
    if (isHiddenToday()) return;
    setVisible(true);
  }, [popups.length]);

  const close = useCallback(() => setVisible(false), []);

  const hideToday = useCallback(() => {
    hideForToday();
    setVisible(false);
  }, []);

  const prev = () => setCurrent((c) => (c - 1 + popups.length) % popups.length);
  const next = () => setCurrent((c) => (c + 1) % popups.length);

  function handleTouchStart(e: React.TouchEvent) {
    setTouchStartX(e.touches[0].clientX);
  }

  function handleTouchEnd(e: React.TouchEvent) {
    if (touchStartX === null) return;
    const dx = e.changedTouches[0].clientX - touchStartX;
    if (Math.abs(dx) > 40) {
      if (dx < 0) next();
      else prev();
    }
    setTouchStartX(null);
  }

  if (!visible || popups.length === 0) return null;

  const popup = popups[current];

  return (
    <>
      {/* 딤 오버레이 */}
      <div className="fixed inset-0 z-[80] bg-black/50" onClick={close} />

      {/* 바텀시트 */}
      <div className="fixed bottom-0 left-0 right-0 z-[90] flex justify-center">
        <div
          className="relative w-full max-w-[480px] bg-white rounded-t-3xl overflow-hidden shadow-2xl"
          onTouchStart={handleTouchStart}
          onTouchEnd={handleTouchEnd}
        >
          {/* 닫기 버튼 */}
          <button
            onClick={close}
            className="absolute top-3 right-3 z-10 bg-black/40 rounded-full p-1.5 text-white"
            aria-label="닫기"
          >
            <X size={18} />
          </button>

          {/* 이미지 */}
          {popup.linkUrl ? (
            <a href={popup.linkUrl} target="_blank" rel="noopener noreferrer" onClick={close}>
              <img src={popup.imageUrl} alt={popup.title} className="w-full aspect-[4/3] object-cover" draggable={false} />
            </a>
          ) : (
            <img src={popup.imageUrl} alt={popup.title} className="w-full aspect-[4/3] object-cover" draggable={false} />
          )}

          {/* 도트 인디케이터 (팝업 2개 이상) */}
          {popups.length > 1 && (
            <div className="absolute bottom-[52px] left-0 right-0 flex justify-center gap-1.5">
              {popups.map((_, i) => (
                <button
                  key={i}
                  onClick={() => setCurrent(i)}
                  className={`h-1.5 rounded-full transition-all ${i === current ? "w-4 bg-white" : "w-1.5 bg-white/50"}`}
                />
              ))}
            </div>
          )}

          {/* 좌우 스와이프 버튼 (팝업 2개 이상) */}
          {popups.length > 1 && (
            <>
              <button onClick={prev} className="absolute left-2 top-1/2 -translate-y-1/2 bg-black/30 rounded-full p-2 text-white">
                <ChevronLeft size={14} strokeWidth={2.5} aria-hidden="true" />
              </button>
              <button onClick={next} className="absolute right-2 top-1/2 -translate-y-1/2 bg-black/30 rounded-full p-2 text-white">
                <Icon name="ChevronRight" size={14} strokeWidth={2.5} />
              </button>
            </>
          )}

          {/* 버튼 바 */}
          <div className="flex border-t border-gray-100">
            <button
              onClick={hideToday}
              className="flex-1 py-3.5 text-[13px] text-gray-400 font-medium border-r border-gray-100 hover:bg-gray-50 transition-colors"
            >
              하루동안 보지 않기
            </button>
            <button
              onClick={close}
              className="flex-1 py-3.5 text-[13px] text-gray-700 font-semibold hover:bg-gray-50 transition-colors"
            >
              닫기
            </button>
          </div>
        </div>
      </div>
    </>
  );
}
