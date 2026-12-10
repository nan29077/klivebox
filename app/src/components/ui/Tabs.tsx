"use client";

import { useCallback, useEffect, useRef, useState, type KeyboardEvent, type ReactNode } from "react";
import Link from "next/link";
import { cn } from "@/lib/utils";

/**
 * 밑줄형 탭.
 *  - 버튼형: value + onChange
 *  - 링크형: value + hrefFor(key) → next/link 로 이동 (서버 페이지에서 ?tab= 같은 쿼리로 탭을 고를 때)
 * 탭이 넘치면 가로 스크롤 + 오른쪽 흰색 페이드(아직 오른쪽에 더 있을 때만).
 */
export interface TabItem<K extends string = string> {
  key: K;
  label: ReactNode;
  /** 회색/노랑 숫자 알약 (0 도 표시. 숨기려면 undefined) */
  count?: number;
  /** 처리 필요 표시: true → 빨간 점, 숫자(>0) → 빨간 숫자 배지 */
  alert?: boolean | number;
  icon?: ReactNode;
  disabled?: boolean;
  /** 라벨 뒤에 붙는 자유 배지 (예: <StatusBadge tone="live">LIVE</StatusBadge>) */
  badge?: ReactNode;
}

export interface TabsProps<K extends string = string> {
  items: readonly TabItem<K>[];
  value: K;
  onChange?: (key: K) => void;
  /** 링크형: 각 탭의 주소. 지정하면 <Link> 로 렌더한다 */
  hrefFor?: (key: K) => string;
  /** 링크형(서버 페이지용): 탭 key → 주소. 서버 컴포넌트는 함수를 넘길 수 없으므로 이 객체를 쓴다 */
  hrefs?: Partial<Record<K, string>>;
  /** 링크형 이동 시 스크롤 맨 위로 올릴지 (next/link scroll, 기본 false) */
  scroll?: boolean;
  /** 스크린리더용 탭 묶음 이름 */
  ariaLabel?: string;
  /** 모바일에서 탭을 여러 줄에 모두 표시한다. */
  mobileGrid?: boolean;
  className?: string;
}

const TAB_BASE =
  "relative inline-flex items-center gap-1.5 px-4 py-2.5 text-sm font-semibold border-b-2 -mb-px whitespace-nowrap transition-colors " +
  "focus-visible:outline-none focus-visible:bg-gray-50";
const TAB_ON = "border-brand-500 text-gray-900";
const TAB_OFF = "border-transparent text-gray-400 hover:text-gray-700";

export function Tabs<K extends string = string>({
  items,
  value,
  onChange,
  hrefFor: hrefForProp,
  hrefs,
  scroll = false,
  ariaLabel,
  mobileGrid = false,
  className,
}: TabsProps<K>) {
  const hrefFor: ((key: K) => string) | undefined =
    hrefForProp ?? (hrefs ? (key: K) => hrefs[key] ?? "#" : undefined);
  const listRef = useRef<HTMLDivElement>(null);
  const [fade, setFade] = useState(false);

  const updateFade = useCallback(() => {
    const el = listRef.current;
    if (!el) return;
    setFade(el.scrollWidth - el.clientWidth - el.scrollLeft > 4);
  }, []);

  useEffect(() => {
    const el = listRef.current;
    if (!el) return;
    updateFade();
    el.addEventListener("scroll", updateFade, { passive: true });
    let ro: ResizeObserver | null = null;
    if (typeof ResizeObserver !== "undefined") {
      ro = new ResizeObserver(updateFade);
      ro.observe(el);
    } else {
      window.addEventListener("resize", updateFade);
    }
    return () => {
      el.removeEventListener("scroll", updateFade);
      if (ro) ro.disconnect();
      else window.removeEventListener("resize", updateFade);
    };
  }, [updateFade, items.length]);

  // 선택된 탭이 가려져 있으면 가로로만 보이게 스크롤 (페이지 세로 스크롤은 건드리지 않는다)
  useEffect(() => {
    const el = listRef.current;
    if (!el) return;
    const active = el.querySelector<HTMLElement>('[aria-selected="true"]');
    if (!active || (mobileGrid && getComputedStyle(el).display === "grid")) return;
    const left = active.offsetLeft - el.offsetLeft;
    const right = left + active.offsetWidth;
    if (left < el.scrollLeft) el.scrollLeft = Math.max(0, left - 16);
    else if (right > el.scrollLeft + el.clientWidth) el.scrollLeft = right - el.clientWidth + 16;
    updateFade();
  }, [mobileGrid, value, updateFade]);

  // 버튼형: ← → Home End 로 탭 이동
  const onKeyDown = (e: KeyboardEvent<HTMLDivElement>) => {
    if (hrefFor || !onChange) return;
    const enabled = items.filter((t) => !t.disabled);
    const idx = enabled.findIndex((t) => t.key === value);
    let next: TabItem<K> | undefined;
    if (e.key === "ArrowRight") next = enabled[(idx + 1) % enabled.length];
    else if (e.key === "ArrowLeft") next = enabled[(idx - 1 + enabled.length) % enabled.length];
    else if (e.key === "Home") next = enabled[0];
    else if (e.key === "End") next = enabled[enabled.length - 1];
    if (!next) return;
    e.preventDefault();
    onChange(next.key);
    requestAnimationFrame(() => {
      listRef.current?.querySelector<HTMLElement>(`[data-tab-key="${CSS.escape(next!.key)}"]`)?.focus();
    });
  };

  return (
    <div className={cn("relative", className)}>
      <div
        ref={listRef}
        role="tablist"
        aria-label={ariaLabel}
        onKeyDown={onKeyDown}
        className={cn(
          "border-b border-gray-200 flex overflow-x-auto overflow-y-hidden overscroll-x-contain scrollbar-hide",
          mobileGrid && "max-md:grid max-md:grid-cols-2 max-md:min-[375px]:grid-cols-3 max-md:gap-1.5 max-md:overflow-visible max-md:border-b-0",
        )}
      >
        {items.map((t) => {
          const active = t.key === value;
          const cls = cn(
            TAB_BASE,
            active ? TAB_ON : TAB_OFF,
            mobileGrid && "max-md:mb-0 max-md:min-h-[58px] max-md:min-w-0 max-md:flex-col max-md:justify-center max-md:gap-1 max-md:rounded-xl max-md:border max-md:px-1.5 max-md:py-2 max-md:text-center max-md:text-xs max-md:leading-tight max-md:whitespace-normal",
            mobileGrid && (active
              ? "max-md:border-brand-200 max-md:bg-brand-50 max-md:text-brand-700"
              : "max-md:border-gray-200 max-md:bg-white max-md:text-gray-600"),
            t.disabled && "opacity-40 cursor-not-allowed hover:text-gray-400",
          );
          const inner = (
            <>
              {t.icon}
              <span className={mobileGrid ? "max-md:break-keep" : undefined}>{t.label}</span>
              {t.count != null && (
                <span
                  className={cn(
                    "min-w-[1.25rem] px-1.5 py-px rounded-full text-[11px] font-bold leading-4 text-center",
                    active ? "bg-brand-100 text-brand-700" : "bg-gray-100 text-gray-500",
                    mobileGrid && "max-md:absolute max-md:right-1 max-md:top-1 max-md:min-w-4 max-md:px-1 max-md:text-[10px]",
                  )}
                >
                  {t.count.toLocaleString("ko-KR")}
                </span>
              )}
              {t.badge}
              {typeof t.alert === "number" && t.alert > 0 ? (
                <span
                  className={cn(
                    "min-w-[1.125rem] h-[1.125rem] px-1 rounded-full bg-red-500 text-white text-[10px] font-bold leading-[1.125rem] text-center",
                    mobileGrid && "max-md:absolute max-md:right-1 max-md:top-1",
                  )}
                >
                  <span aria-hidden>{t.alert > 99 ? "99+" : t.alert}</span>
                  <span className="sr-only">처리 필요 {t.alert}건</span>
                </span>
              ) : t.alert === true ? (
                <span className={cn("w-1.5 h-1.5 rounded-full bg-red-500 self-start mt-0.5",
                  mobileGrid && "max-md:absolute max-md:right-2 max-md:top-2 max-md:mt-0")}>
                  <span className="sr-only">처리 필요</span>
                </span>
              ) : null}
            </>
          );

          if (hrefFor && !t.disabled) {
            return (
              <Link
                key={t.key}
                href={hrefFor(t.key)}
                scroll={scroll}
                role="tab"
                aria-selected={active}
                aria-current={active ? "page" : undefined}
                data-tab-key={t.key}
                className={cls}
              >
                {inner}
              </Link>
            );
          }
          return (
            <button
              key={t.key}
              type="button"
              role="tab"
              aria-selected={active}
              aria-disabled={t.disabled || undefined}
              disabled={t.disabled}
              tabIndex={hrefFor ? undefined : active ? 0 : -1}
              data-tab-key={t.key}
              onClick={() => {
                if (!t.disabled && !active) onChange?.(t.key);
              }}
              className={cls}
            >
              {inner}
            </button>
          );
        })}
      </div>
      {fade && (
        <div
          aria-hidden
          className={cn("pointer-events-none absolute right-0 top-0 bottom-px w-10 bg-gradient-to-l from-white to-transparent",
            mobileGrid && "max-md:hidden")}
        />
      )}
    </div>
  );
}

export default Tabs;
