"use client";

import { createContext, useContext, useState, useCallback, useRef, useEffect, ReactNode } from "react";
import { AlertTriangle, CheckCircle, Info, AlertCircle, Zap } from "lucide-react";

// ─── Types ───
type DialogType = "confirm" | "alert" | "success" | "warning" | "highlight" | "error";

interface DialogOptions {
  title?: string;
  message: string;
  type?: DialogType;
  confirmText?: string;
  cancelText?: string;
}

// 사유 입력형 다이얼로그(appPrompt) 전용 옵션
interface PromptOptions extends DialogOptions {
  placeholder?: string;
  // true면 값을 입력해야만 확인 버튼이 활성화된다 (반려 사유처럼 필수 입력일 때)
  required?: boolean;
  maxLength?: number;
}

interface DialogState extends PromptOptions {
  isOpen: boolean;
  isPrompt?: boolean;
  // appConfirm/appPrompt 로 연 경우에만 취소 버튼을 둔다.
  // (appAlert 는 type 이 warning/error 여도 안내만 하므로 "확인" 한 버튼)
  withCancel?: boolean;
  resolve: ((value: any) => void) | null;
}

interface DialogContextType {
  appConfirm: (options: DialogOptions | string) => Promise<boolean>;
  appAlert: (options: DialogOptions | string) => Promise<boolean>;
  // 확인 시 입력값(trim), 취소 시 null 반환
  appPrompt: (options: PromptOptions | string) => Promise<string | null>;
}

// ─── Context ───
const DialogContext = createContext<DialogContextType | null>(null);

export function useAppDialog() {
  const ctx = useContext(DialogContext);
  if (!ctx) throw new Error("useAppDialog must be used within AppDialogProvider");
  return ctx;
}

// ─── Provider ───
export function AppDialogProvider({ children }: { children: ReactNode }) {
  const [dialog, setDialog] = useState<DialogState>({
    isOpen: false,
    message: "",
    resolve: null,
  });

  const resolveRef = useRef<((value: any) => void) | null>(null);
  // 입력형(appPrompt) 여부 — 닫을 때 boolean이 아닌 입력값을 돌려줘야 하므로 ref로 들고 있는다
  const isPromptRef = useRef(false);
  // 입력형 다이얼로그의 현재 입력값
  const [promptValue, setPromptValue] = useState("");

  const openDialog = useCallback((options: DialogOptions, isConfirm: boolean): Promise<boolean> => {
    return new Promise((resolve) => {
      resolveRef.current = resolve;
      isPromptRef.current = false;
      setDialog({
        isOpen: true,
        ...options,
        type: options.type || (isConfirm ? "confirm" : "alert"),
        withCancel: isConfirm,
        resolve,
      });
    });
  }, []);

  const appConfirm = useCallback((options: DialogOptions | string) => {
    const opts = typeof options === "string" ? { message: options } : options;
    return openDialog({ ...opts, type: opts.type || "confirm" }, true);
  }, [openDialog]);

  const appAlert = useCallback((options: DialogOptions | string) => {
    const opts = typeof options === "string" ? { message: options } : options;
    return openDialog({ ...opts, type: opts.type || "alert" }, false);
  }, [openDialog]);

  // 사유 입력 다이얼로그 — 확인 시 입력값(trim), 취소/백드롭 클릭 시 null
  const appPrompt = useCallback((options: PromptOptions | string): Promise<string | null> => {
    const opts = typeof options === "string" ? { message: options } : options;
    setPromptValue("");
    return new Promise<string | null>((resolve) => {
      resolveRef.current = resolve;
      isPromptRef.current = true;
      setDialog({
        isOpen: true,
        isPrompt: true,
        withCancel: true,
        ...opts,
        type: opts.type || "confirm",
        resolve,
      });
    });
  }, []);

  const handleClose = useCallback((result: boolean) => {
    if (resolveRef.current) {
      // 입력형이면 boolean 대신 입력값(취소는 null)을 돌려준다
      resolveRef.current(
        isPromptRef.current ? (result ? promptValue.trim() : null) : result,
      );
      resolveRef.current = null;
    }
    isPromptRef.current = false;
    setDialog((prev) => ({ ...prev, isOpen: false, isPrompt: false, resolve: null }));
  }, [promptValue]);

  // ESC 로 닫기 (취소와 동일)
  useEffect(() => {
    if (!dialog.isOpen) return;
    const onKey = (e: KeyboardEvent) => {
      if (e.key !== "Escape" || e.isComposing) return;
      // 확인창 아래에 열린 모달까지 같이 닫히지 않도록 여기서 이벤트를 멈춘다
      e.stopImmediatePropagation();
      e.preventDefault();
      handleClose(false);
    };
    // capture 단계 — 다른 모달의 ESC 처리보다 먼저 받는다
    window.addEventListener("keydown", onKey, true);
    return () => window.removeEventListener("keydown", onKey, true);
  }, [dialog.isOpen, handleClose]);

  const iconConfig = {
    confirm: { icon: AlertTriangle, bgColor: "bg-amber-50", iconColor: "text-amber-500" },
    alert: { icon: Info, bgColor: "bg-brand-50", iconColor: "text-brand-500" },
    success: { icon: CheckCircle, bgColor: "bg-green-50", iconColor: "text-green-500" },
    warning: { icon: AlertTriangle, bgColor: "bg-red-50", iconColor: "text-red-500" },
    error: { icon: AlertCircle, bgColor: "bg-red-50", iconColor: "text-red-500" },
    highlight: { icon: Zap, bgColor: "bg-brand-50", iconColor: "text-brand-500" },
  };

  const type = dialog.type || "alert";
  const config = iconConfig[type];
  const IconComponent = config.icon;
  const isPrompt = !!dialog.isPrompt;
  // 입력형은 항상 취소 버튼이 필요하므로 confirm 계열로 취급한다
  const isConfirm = isPrompt || !!dialog.withCancel;
  const isHighlight = type === "highlight";
  // 필수 입력인데 아직 비어 있으면 확인 버튼 비활성화
  const promptBlocked = isPrompt && !!dialog.required && promptValue.trim().length === 0;

  return (
    <DialogContext.Provider value={{ appConfirm, appAlert, appPrompt }}>
      {children}

      {/* Dialog Overlay */}
      {dialog.isOpen && (
        <div role="alertdialog" aria-modal="true" aria-label={dialog.title || dialog.message} className="fixed inset-0 z-[10100] flex items-center justify-center p-4" style={{ WebkitBackfaceVisibility: "hidden" }}>
          {/* Backdrop */}
          <div
            className="absolute inset-0 bg-black/40 backdrop-blur-[2px] animate-[fadeIn_150ms_ease-out]"
            onClick={() => { if (!isPrompt || promptValue.trim().length === 0) handleClose(false); }}
          />

          {/* Dialog Card */}
          <div className={`relative w-full max-w-[320px] rounded-2xl shadow-2xl overflow-hidden animate-[dialogIn_200ms_ease-out] ${isHighlight ? "bg-brand-50" : "bg-white"}`}>
            {/* Top accent line */}
            <div className={`h-1.5 ${
              type === "highlight" ? "bg-gradient-to-r from-brand-400 via-brand-300 to-brand-400"
              : type === "warning" || type === "error" ? "bg-gradient-to-r from-red-400 to-rose-400"
              : type === "confirm" ? "bg-gradient-to-r from-brand-400 to-orange-400"
              : type === "success" ? "bg-gradient-to-r from-green-400 to-emerald-400"
              : "bg-gradient-to-r from-brand-400 via-brand-300 to-brand-400"
            }`} />

            {/* Content */}
            <div className="px-6 pt-6 pb-2 text-center">
              <div className={`w-14 h-14 mx-auto mb-4 rounded-2xl ${config.bgColor} flex items-center justify-center`}>
                <IconComponent size={26} className={config.iconColor} />
              </div>
              {dialog.title && (
                <h3 className={`text-[15px] font-bold mb-1.5 ${isHighlight || type === "alert" ? "text-brand-800" : "text-gray-900"}`}>{dialog.title}</h3>
              )}
              <p className={`text-[13px] leading-relaxed whitespace-pre-line ${isHighlight || type === "alert" ? "text-brand-700" : "text-gray-500"}`}>
                {dialog.message}
              </p>

              {/* 사유 입력 (appPrompt 전용) */}
              {isPrompt && (
                <div className="mt-4 text-left">
                  <textarea
                    autoFocus
                    value={promptValue}
                    onChange={(e) => setPromptValue(e.target.value)}
                    placeholder={dialog.placeholder || "내용을 입력해 주세요."}
                    maxLength={dialog.maxLength ?? 500}
                    rows={3}
                    className="w-full text-[13px] rounded-xl border border-gray-200 px-3 py-2.5 resize-none focus:outline-none focus:ring-2 focus:ring-brand-300 focus:border-transparent placeholder:text-gray-300"
                  />
                  <div className="flex items-center justify-between mt-1">
                    <span className="text-[10px] text-gray-400">
                      {dialog.required ? "필수 입력" : ""}
                    </span>
                    <span className="text-[10px] text-gray-300">
                      {promptValue.length}/{dialog.maxLength ?? 500}
                    </span>
                  </div>
                </div>
              )}
            </div>

            {/* Buttons */}
            <div className={`p-4 pt-5 ${isConfirm ? "flex gap-2.5" : ""}`}>
              {isConfirm ? (
                <>
                  <button
                    onClick={() => handleClose(false)}
                    className="flex-1 py-3 text-[13px] font-semibold text-gray-500 bg-gray-100 rounded-xl hover:bg-gray-200 active:scale-[0.98] transition-all"
                  >
                    {dialog.cancelText || "취소"}
                  </button>
                  <button
                    onClick={() => handleClose(true)}
                    disabled={promptBlocked}
                    className={`flex-1 py-3 text-[13px] font-bold text-white rounded-xl active:scale-[0.98] transition-all disabled:opacity-40 disabled:cursor-not-allowed disabled:active:scale-100 ${
                      type === "warning" || type === "error"
                        ? "bg-red-500 hover:bg-red-600"
                        : "bg-brand-500 hover:bg-brand-600"
                    }`}
                  >
                    {dialog.confirmText || "확인"}
                  </button>
                </>
              ) : (
                <button
                  onClick={() => handleClose(true)}
                  className="w-full py-3 text-[13px] font-bold text-white bg-brand-500 rounded-xl hover:bg-brand-600 active:scale-[0.98] transition-all shadow-sm"
                >
                  {dialog.confirmText || "확인"}
                </button>
              )}
            </div>
          </div>
        </div>
      )}

      {/* Animations */}
      <style jsx global>{`
        @keyframes fadeIn {
          from { opacity: 0; }
          to { opacity: 1; }
        }
        @keyframes dialogIn {
          from {
            opacity: 0;
            transform: scale(0.92) translateY(8px);
          }
          to {
            opacity: 1;
            transform: scale(1) translateY(0);
          }
        }
      `}</style>
    </DialogContext.Provider>
  );
}
