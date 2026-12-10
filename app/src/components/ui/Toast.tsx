"use client";

import { createContext, useCallback, useContext, useEffect, useMemo, useRef, useState, type ReactNode } from "react";
import { CheckCircle2, AlertCircle, Info } from "lucide-react";
import { cn } from "@/lib/utils";

/**
 * 짧은 알림(토스트). 상단 가운데, 성공·안내 2.5초 / 오류 4초 뒤 사라진다. 누르면 바로 닫힌다.
 *   const toast = useToast();
 *   toast.success("저장되었습니다");
 *   toast.error("저장하지 못했어요");
 * Providers.tsx 에 ToastProvider 가 이미 들어 있다(AppDialogProvider 안쪽).
 */
export type ToastKind = "success" | "error" | "info";

export interface ToastOptions {
  /** 표시 시간(ms). 기본: success/info 2500, error 4000 */
  duration?: number;
}

export interface ToastApi {
  success: (message: string, opts?: ToastOptions) => void;
  error: (message: string, opts?: ToastOptions) => void;
  info: (message: string, opts?: ToastOptions) => void;
  show: (kind: ToastKind, message: string, opts?: ToastOptions) => void;
}

interface ToastItem {
  id: number;
  kind: ToastKind;
  message: string;
}

const ToastContext = createContext<ToastApi | null>(null);

const MAX_VISIBLE = 3;

export function ToastProvider({ children }: { children: ReactNode }) {
  const [items, setItems] = useState<ToastItem[]>([]);
  const timers = useRef(new Map<number, ReturnType<typeof setTimeout>>());
  const seq = useRef(0);

  const dismiss = useCallback((id: number) => {
    const t = timers.current.get(id);
    if (t) clearTimeout(t);
    timers.current.delete(id);
    setItems((prev) => prev.filter((x) => x.id !== id));
  }, []);

  const show = useCallback(
    (kind: ToastKind, message: string, opts?: ToastOptions) => {
      if (!message) return;
      const id = ++seq.current;
      setItems((prev) => {
        // 같은 문구가 이미 떠 있으면 그것을 지우고 새로 띄운다(연타 시 쌓이지 않게)
        const rest = prev.filter((x) => !(x.kind === kind && x.message === message));
        return [...rest, { id, kind, message }].slice(-MAX_VISIBLE);
      });
      const ms = opts?.duration ?? (kind === "error" ? 4000 : 2500);
      timers.current.set(id, setTimeout(() => dismiss(id), ms));
    },
    [dismiss],
  );

  useEffect(() => {
    const map = timers.current;
    return () => {
      map.forEach((t) => clearTimeout(t));
      map.clear();
    };
  }, []);

  const api = useMemo<ToastApi>(
    () => ({
      show,
      success: (m, o) => show("success", m, o),
      error: (m, o) => show("error", m, o),
      info: (m, o) => show("info", m, o),
    }),
    [show],
  );

  return (
    <ToastContext.Provider value={api}>
      {children}
      <div
        role="status"
        aria-live="polite"
        aria-atomic="false"
        className="pointer-events-none fixed inset-x-0 top-[max(1rem,env(safe-area-inset-top))] z-[10200] flex flex-col items-center gap-2 px-4"
      >
        {items.map((t) => (
          <button
            key={t.id}
            type="button"
            onClick={() => dismiss(t.id)}
            className={cn(
              "pointer-events-auto animate-fade-in inline-flex items-center gap-2 max-w-[min(92vw,420px)]",
              "rounded-xl bg-gray-900/95 text-white px-4 py-2.5 text-sm font-medium shadow-lg text-left",
            )}
          >
            {t.kind === "success" && <CheckCircle2 size={16} className="text-emerald-400 shrink-0" aria-hidden />}
            {t.kind === "error" && <AlertCircle size={16} className="text-red-400 shrink-0" aria-hidden />}
            {t.kind === "info" && <Info size={16} className="text-brand-400 shrink-0" aria-hidden />}
            <span className="break-keep">{t.message}</span>
          </button>
        ))}
      </div>
    </ToastContext.Provider>
  );
}

const NOOP_API: ToastApi = {
  show: () => {},
  success: () => {},
  error: () => {},
  info: () => {},
};

/** ToastProvider 밖(예: 테스트·단독 렌더)에서는 아무것도 하지 않는 객체를 돌려준다 */
export function useToast(): ToastApi {
  return useContext(ToastContext) ?? NOOP_API;
}

export default ToastProvider;
