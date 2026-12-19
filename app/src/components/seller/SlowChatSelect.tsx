"use client";

import { useEffect, useId, useRef, useState } from "react";
import { Timer, Check, ChevronDown, Loader2 } from "lucide-react";
import { SLOW_OPTIONS } from "@/lib/live/chatShared";

const label = (seconds: number) => (seconds ? seconds + "초" : "끔");

export default function SlowChatSelect({
  seconds,
  disabled,
  pending,
  onChange,
}: {
  seconds: number;
  disabled: boolean;
  pending: boolean;
  onChange: (seconds: number) => void;
}) {
  const id = useId();
  const box = useRef<HTMLDivElement>(null);
  const button = useRef<HTMLButtonElement>(null);
  const selected = Math.max(
    0,
    SLOW_OPTIONS.findIndex((s) => s === seconds),
  );
  const [cursor, move] = useState<number | null>(null);
  const open = cursor !== null && !disabled && !pending;
  useEffect(() => {
    if (disabled || pending) move(null);
  }, [disabled, pending]);
  useEffect(() => {
    if (!open) return;
    const outside = (e: PointerEvent) => {
      if (!box.current?.contains(e.target as Node)) move(null);
    };
    document.addEventListener("pointerdown", outside);
    return () => document.removeEventListener("pointerdown", outside);
  }, [open]);
  useEffect(() => {
    if (open)
      document
        .getElementById(id + "-" + cursor)
        ?.scrollIntoView({ block: "nearest" });
  }, [cursor, open, id]);
  function choose(index: number) {
    move(null);
    button.current?.focus({ preventScroll: true });
    const next = SLOW_OPTIONS[index];
    if (!disabled && !pending && seconds !== next) onChange(next);
  }
  return (
    <div
      ref={box}
      className="relative ml-auto"
      onBlur={(e) => {
        if (!e.currentTarget.contains(e.relatedTarget)) move(null);
      }}
    >
      <button
        ref={button}
        type="button"
        role="combobox"
        aria-label={"느린 채팅 " + label(seconds)}
        aria-haspopup="listbox"
        aria-controls={open ? id : undefined}
        aria-expanded={open}
        aria-activedescendant={open ? id + "-" + cursor : undefined}
        disabled={disabled}
        aria-disabled={pending}
        onClick={() => {
          if (!pending) {
            button.current?.focus({ preventScroll: true });
            move(open ? null : selected);
          }
        }}
        onKeyDown={(e) => {
          if (pending) return;
          const last = SLOW_OPTIONS.length - 1;
          if (e.key === "Escape" && open) {
            e.preventDefault();
            e.stopPropagation();
            move(null);
          } else if (e.key === "Enter" || e.key === " ") {
            e.preventDefault();
            if (open) choose(cursor);
            else move(selected);
          } else if (e.key === "ArrowDown" || e.key === "ArrowUp") {
            e.preventDefault();
            move(
              open
                ? Math.min(
                    last,
                    Math.max(0, cursor + (e.key === "ArrowDown" ? 1 : -1)),
                  )
                : selected,
            );
          } else if (e.key === "Home" || e.key === "End") {
            e.preventDefault();
            move(e.key === "Home" ? 0 : last);
          }
        }}
        className={
          "inline-flex min-h-9 items-center gap-1 rounded-full border px-2 sm:gap-1.5 sm:px-3 text-xs font-semibold transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-brand-300 disabled:opacity-50 " +
          (open || seconds
            ? "border-brand-200 bg-brand-50 text-brand-700"
            : "border-slate-200 bg-white text-slate-600 hover:border-brand-300")
        }
      >
        {pending ? (
          <Loader2 size={14} className="animate-spin" />
        ) : (
          <Timer size={15} className="text-brand-600" />
        )}
        느린 채팅{" "}
        <span className="font-bold tabular-nums">{label(seconds)}</span>
        <ChevronDown
          aria-hidden
          size={14}
          className={open ? "rotate-180" : ""}
        />
      </button>
      {open && (
        <div
          id={id}
          role="listbox"
          aria-label="느린 채팅 간격"
          className="absolute right-0 top-full z-30 mt-1.5 max-h-[min(42dvh,18rem)] w-48 max-w-[calc(100vw-4rem)] overflow-y-auto overscroll-contain rounded-2xl border border-slate-100 bg-white p-1.5 shadow-[0_10px_36px_rgba(20,46,87,0.17)]"
          onMouseDown={(e) => e.preventDefault()}
        >
          {SLOW_OPTIONS.map((n, i) => (
            <div
              key={n}
              id={id + "-" + i}
              role="option"
              aria-selected={seconds === n}
              onClick={() => choose(i)}
              className={
                "flex min-h-11 cursor-pointer items-center justify-between rounded-xl px-3 text-[13px] transition-colors hover:bg-slate-50 " +
                (n === seconds
                  ? "bg-brand-50 font-bold text-brand-700 hover:bg-brand-50"
                  : "font-medium text-slate-700") +
                (cursor === i && n !== seconds
                  ? " bg-slate-100 ring-1 ring-inset ring-brand-200"
                  : "")
              }
            >
              느린 채팅 {label(n)}
              {seconds === n && (
                <span className="grid h-5 w-5 place-items-center rounded-full bg-brand-600 text-white">
                  <Check size={13} strokeWidth={3} />
                </span>
              )}
            </div>
          ))}
        </div>
      )}
    </div>
  );
}
