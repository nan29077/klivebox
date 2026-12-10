"use client";

import { Icon } from "@/components/shared/Icon";
import { useEffect } from "react";

interface SavedPopupProps {
  show: boolean;
  onClose: () => void;
}

/**
 * 저장 완료 팝업 — K LIVE BOX 테마
 * - 화면 상단 중앙 고정, 2.5초 후 자동 소멸
 * - 점 패턴 + 로즈 그라디언트 배경
 * - 라인형 체크 아이콘 + "저장되었습니다" 텍스트
 */
export default function SavedPopup({ show, onClose }: SavedPopupProps) {
  useEffect(() => {
    if (!show) return;
    const timer = setTimeout(onClose, 2500);
    return () => clearTimeout(timer);
    // onClose 참조 변경에 의한 중복 타이머 방지를 위해 show만 감지
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [show]);

  if (!show) return null;

  return (
    <>
      <style>{`
        @keyframes saved-popup-in {
          from { opacity: 0; transform: translateX(-50%) translateY(-12px) scale(0.94); }
          to   { opacity: 1; transform: translateX(-50%) translateY(0)      scale(1);    }
        }
        @keyframes saved-popup-out {
          from { opacity: 1; }
          to   { opacity: 0; transform: translateX(-50%) translateY(-6px) scale(0.97); }
        }
      `}</style>

      <div
        role="status"
        aria-live="polite"
        className="fixed top-5 left-1/2 z-[9999] pointer-events-none"
        style={{
          transform: "translateX(-50%)",
          animation: "saved-popup-in 0.3s cubic-bezier(0.34,1.56,0.64,1) forwards",
        }}
      >
        <div
          className="pointer-events-auto relative overflow-hidden rounded-2xl shadow-xl border border-brand-300/70"
          style={{
            background: "linear-gradient(135deg, #eff5ff 0%, #e0ebff 45%, #ffd2d7 100%)",
            minWidth: 220,
          }}
        >
          {/* 점 패턴 오버레이 */}
          <div
            aria-hidden="true"
            className="absolute inset-0"
            style={{
              backgroundImage: `url("data:image/svg+xml,%3Csvg xmlns='http://www.w3.org/2000/svg' width='16' height='16'%3E%3Ccircle cx='3' cy='3' r='1.4' fill='%23ffffff'/%3E%3C/svg%3E")`,
              backgroundSize: "16px 16px",
              opacity: 0.07,
            }}
          />

          {/* 상단 브랜드 강조선 */}
          <div
            aria-hidden="true"
            className="absolute top-0 left-0 right-0 h-0.5"
            style={{ background: "linear-gradient(90deg, transparent, #1f66d6 30%, #5e95ea 70%, transparent)" }}
          />

          {/* 콘텐츠 */}
          <div className="relative flex items-center gap-2.5 px-4 py-3">
            {/* K LIVE BOX 심벌 */}
            <img
              src="/klivebox/mark.svg"
              alt=""
              aria-hidden="true"
              width={30}
              height={30}
              className="flex-shrink-0 select-none"
              style={{ mixBlendMode: "multiply" }}
            />

            {/* 라인형 체크 아이콘 */}
            <Icon name="CircleCheck" size={20} className="flex-shrink-0 text-brand-800" />

            {/* 텍스트 */}
            <span className="text-sm font-semibold text-brand-900 whitespace-nowrap">
              저장되었습니다
            </span>

            {/* 닫기 버튼 */}
            <button
              type="button"
              onClick={onClose}
              className="ml-2 flex-shrink-0 text-brand-500 hover:text-brand-800 transition-colors"
              aria-label="닫기"
            >
              <Icon name="Close" size={13} strokeWidth={2.5} />
            </button>
          </div>
        </div>
      </div>
    </>
  );
}
