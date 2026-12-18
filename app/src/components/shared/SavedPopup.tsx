"use client";

import { useEffect, useRef } from "react";
import { createPortal } from "react-dom";
import { Check, X } from "lucide-react";

interface SavedPopupProps {
  show: boolean;
  onClose: () => void;
  message?: string;
}

export default function SavedPopup({ show, onClose, message = "저장되었습니다" }: SavedPopupProps) {
  const close = useRef(onClose);
  useEffect(() => { close.current = onClose; }, [onClose]);
  useEffect(() => {
    if (!show) return;
    const timer = setTimeout(() => close.current(), 2400);
    return () => clearTimeout(timer);
  }, [show, message]);

  if (!show || typeof document === "undefined") return null;

  // 대시보드 애니메이션과 스크롤 영역의 영향을 받지 않도록 본문 바로 아래에 표시한다.
  return createPortal(
    <div role="status" aria-live="polite" className="saved-notice">
      <span className="saved-mark">
        <Check size={19} strokeWidth={3} aria-hidden="true" />
      </span>
      <span>{message}</span>
      <button type="button" onClick={onClose} aria-label="저장 알림 닫기">
        <X aria-hidden="true" size={16} />
      </button>
    </div>,
    document.body,
  );
}
