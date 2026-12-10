"use client";

import { useEffect, useId, useRef, useState, type ReactNode } from "react";
import { createPortal } from "react-dom";
import { X } from "lucide-react";
import { cn } from "@/lib/utils";
import { Button, type ButtonVariant } from "@/components/ui/Button";

/**
 * 공용 모달. sm 이상 = 화면 가운데, 모바일 = 아래에서 올라오는 시트.
 *  - ESC 로 닫힘(한글 입력 조합 중에는 무시, 위에 appConfirm 등이 떠 있으면 그쪽이 먼저 받는다)
 *  - 바깥 클릭으로 닫기는 기본 꺼짐(입력 폼 보호) — closeOnBackdrop 로 켠다
 *  - 열려 있는 동안 body 스크롤 잠금
 *  - z-[90] (AppDialog z-[10100] 보다 아래)
 * footer 규칙: 왼쪽 취소(secondary), 오른쪽 주 버튼(primary) — <ModalActions> 를 쓰면 자동으로 맞춰진다.
 */
export interface ModalProps {
  open: boolean;
  onClose: () => void;
  title?: ReactNode;
  /** 제목 아래 회색 설명 */
  description?: ReactNode;
  children?: ReactNode;
  /** 하단 고정 영역 (보통 <ModalActions />) */
  footer?: ReactNode;
  /** 가로 최대 폭: sm 384px · md 448px(기본) · lg 512px · xl 672px · 2xl 768px */
  size?: "sm" | "md" | "lg" | "xl" | "2xl";
  /** 바깥(어두운 배경) 클릭 시 닫기. 기본 false */
  closeOnBackdrop?: boolean;
  /** ESC 로 닫기. 기본 true (저장 중 등 닫으면 안 될 때 false) */
  closeOnEsc?: boolean;
  /** 오른쪽 위 X 버튼 숨기기 */
  hideCloseButton?: boolean;
  /** 본문 영역 클래스 (기본 패딩 px-5 py-4) */
  bodyClassName?: string;
  className?: string;
}

const SIZE: Record<NonNullable<ModalProps["size"]>, string> = {
  sm: "sm:max-w-sm",
  md: "sm:max-w-md",
  lg: "sm:max-w-lg",
  xl: "sm:max-w-2xl",
  "2xl": "sm:max-w-3xl",
};

// 여러 모달이 겹칠 때 맨 위 모달만 ESC 를 받고, 스크롤 잠금은 마지막 모달이 닫힐 때 푼다
const openStack: string[] = [];
let savedOverflow: string | null = null;

export function Modal({
  open,
  onClose,
  title,
  description,
  children,
  footer,
  size = "md",
  closeOnBackdrop = false,
  closeOnEsc = true,
  hideCloseButton = false,
  bodyClassName,
  className,
}: ModalProps) {
  const id = useId();
  const titleId = `${id}-title`;
  const descId = `${id}-desc`;
  const panelRef = useRef<HTMLDivElement>(null);
  const [mounted, setMounted] = useState(false);
  const onCloseRef = useRef(onClose);
  onCloseRef.current = onClose;
  const escRef = useRef(closeOnEsc);
  escRef.current = closeOnEsc;

  useEffect(() => setMounted(true), []);

  useEffect(() => {
    if (!open) return;
    const prevFocus = document.activeElement as HTMLElement | null;

    openStack.push(id);
    if (openStack.length === 1) {
      savedOverflow = document.body.style.overflow;
      document.body.style.overflow = "hidden";
    }

    const onKey = (e: KeyboardEvent) => {
      if (e.key !== "Escape" || e.isComposing || e.keyCode === 229 || e.defaultPrevented) return;
      if (openStack[openStack.length - 1] !== id) return;
      if (!escRef.current) return;
      e.preventDefault();
      onCloseRef.current();
    };
    window.addEventListener("keydown", onKey);

    // 열릴 때 패널로 포커스 (안에 autoFocus 요소가 있으면 그대로 둔다)
    const raf = requestAnimationFrame(() => {
      const panel = panelRef.current;
      if (panel && !panel.contains(document.activeElement)) panel.focus({ preventScroll: true });
    });

    return () => {
      cancelAnimationFrame(raf);
      window.removeEventListener("keydown", onKey);
      const i = openStack.lastIndexOf(id);
      if (i >= 0) openStack.splice(i, 1);
      if (openStack.length === 0) {
        document.body.style.overflow = savedOverflow ?? "";
        savedOverflow = null;
      }
      if (prevFocus && typeof prevFocus.focus === "function" && document.contains(prevFocus)) {
        prevFocus.focus({ preventScroll: true });
      }
    };
  }, [open, id]);

  if (!open || !mounted) return null;

  return createPortal(
    <div className="fixed inset-0 z-[90] flex items-end sm:items-center justify-center sm:p-4">
      <div
        aria-hidden
        className="absolute inset-0 bg-black/40"
        onClick={closeOnBackdrop ? () => onCloseRef.current() : undefined}
      />
      <div
        ref={panelRef}
        role="dialog"
        aria-modal="true"
        aria-labelledby={title ? titleId : undefined}
        aria-describedby={description ? descId : undefined}
        tabIndex={-1}
        className={cn(
          "relative w-full bg-white shadow-xl flex flex-col max-h-[90vh] supports-[height:100dvh]:max-h-[90dvh] outline-none",
          "rounded-t-2xl sm:rounded-2xl",
          SIZE[size],
          className,
        )}
      >
        {(title || !hideCloseButton) && (
          <div className="flex items-start gap-3 px-5 pt-4 pb-3 border-b border-gray-100 shrink-0">
            <div className="min-w-0 flex-1">
              {title && (
                <h2 id={titleId} className="text-base font-bold text-gray-900 leading-snug">
                  {title}
                </h2>
              )}
              {description && (
                <p id={descId} className="text-xs sm:text-sm text-gray-500 mt-1">
                  {description}
                </p>
              )}
            </div>
            {!hideCloseButton && (
              <button
                type="button"
                onClick={() => onCloseRef.current()}
                aria-label="닫기"
                className="-mr-2 -mt-1 p-2 rounded-lg text-gray-400 hover:text-gray-700 hover:bg-gray-100 transition-colors shrink-0"
              >
                <X size={18} />
              </button>
            )}
          </div>
        )}
        <div className={cn("flex-1 min-h-0 overflow-y-auto overscroll-contain px-5 py-4", bodyClassName)}>
          {children}
        </div>
        {footer && (
          <div className="shrink-0 border-t border-gray-100 px-5 pt-3 pb-[max(0.75rem,env(safe-area-inset-bottom))]">
            {footer}
          </div>
        )}
      </div>
    </div>,
    document.body,
  );
}

/**
 * 모달 하단 버튼 줄 — 왼쪽 취소(secondary), 오른쪽 주 버튼.
 * 모바일은 두 버튼이 반반, sm 이상은 오른쪽 정렬.
 */
export interface ModalActionsProps {
  onCancel?: () => void;
  cancelText?: string;
  onConfirm?: () => void;
  confirmText?: string;
  /** 주 버튼 모양 (기본 primary, 삭제 등은 "danger" 또는 "dark") */
  confirmVariant?: ButtonVariant;
  confirmLoading?: boolean;
  confirmDisabled?: boolean;
  /** 주 버튼을 form submit 으로 쓸 때: <form id="x"> 의 id */
  confirmForm?: string;
  /** 버튼 앞(왼쪽)에 넣을 자유 요소 (예: 안내 문구) */
  extra?: ReactNode;
}

export function ModalActions({
  onCancel,
  cancelText = "취소",
  onConfirm,
  confirmText = "확인",
  confirmVariant = "primary",
  confirmLoading = false,
  confirmDisabled = false,
  confirmForm,
  extra,
}: ModalActionsProps) {
  return (
    <div className="flex flex-col gap-2 sm:flex-row sm:items-center sm:justify-end">
      {extra && <div className="text-xs text-gray-500 sm:mr-auto">{extra}</div>}
      <div className="flex items-center gap-2 w-full sm:w-auto">
        {onCancel && (
          <Button variant="secondary" size="lg" onClick={onCancel} className="flex-1 sm:flex-none sm:min-w-[96px]">
            {cancelText}
          </Button>
        )}
        <Button
          variant={confirmVariant}
          size="lg"
          type={confirmForm ? "submit" : "button"}
          form={confirmForm}
          onClick={onConfirm}
          loading={confirmLoading}
          disabled={confirmDisabled}
          className="flex-1 sm:flex-none sm:min-w-[96px]"
        >
          {confirmText}
        </Button>
      </div>
    </div>
  );
}

export default Modal;
