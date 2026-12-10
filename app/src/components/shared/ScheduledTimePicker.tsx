"use client";

import { Icon } from "@/components/shared/Icon";
import { useCallback, useEffect, useState } from "react";
import { ChevronLeft, ChevronRight } from "lucide-react";
import { Modal, ModalActions } from "@/components/ui/Modal";
import { cn } from "@/lib/utils";

// 라이브 예정시간 선택.
// 브라우저 기본 date/select 입력은 iOS 등에서 회색 칸·잘림·10/16/26 형식으로 보여서 쓰지 않고,
// 달력과 시·분 버튼을 직접 그린다. 모바일은 하단 시트, PC 는 가운데 창(공용 Modal).
// 값 형식은 기존과 동일: 한국 시간 기준 "YYYY-MM-DDTHH:mm".

const WEEKDAYS = ["일", "월", "화", "수", "목", "금", "토"];
const MINUTES = Array.from({ length: 12 }, (_, i) => i * 5);
const HOUR_LABELS = [12, 1, 2, 3, 4, 5, 6, 7, 8, 9, 10, 11]; // 오전/오후 탭 안의 표시 순서

const pad = (n: number) => String(n).padStart(2, "0");
const ymd = (y: number, m: number, d: number) => `${y}-${pad(m + 1)}-${pad(d)}`; // m: 0~11

// 지금 한국 시간 (기기 시간대와 무관)
function nowKst() {
  const d = new Date(Date.now() + 9 * 60 * 60 * 1000);
  return {
    y: d.getUTCFullYear(),
    m: d.getUTCMonth(),
    d: d.getUTCDate(),
    minutes: d.getUTCHours() * 60 + d.getUTCMinutes(),
  };
}

function parse(v: string) {
  const m = /^(\d{4})-(\d{2})-(\d{2})T(\d{2}):(\d{2})/.exec(v || "");
  if (!m) return null;
  return { date: `${m[1]}-${m[2]}-${m[3]}`, y: +m[1], mo: +m[2] - 1, hour: +m[4], minute: +m[5] };
}

function weekdayOf(date: string) {
  const [y, m, d] = date.split("-").map(Number);
  return WEEKDAYS[new Date(Date.UTC(y, m - 1, d)).getUTCDay()];
}

// "2026년 10월 16일 (금) 오후 2:05" — 기기 언어 설정과 무관하게 한국식으로 표시
export function formatScheduled(date: string, hour: number, minute: number, withYear = true) {
  const [y, m, d] = date.split("-").map(Number);
  const ap = hour < 12 ? "오전" : "오후";
  const h12 = hour % 12 === 0 ? 12 : hour % 12;
  return `${withYear ? `${y}년 ` : ""}${m}월 ${d}일 (${weekdayOf(date)}) ${ap} ${h12}:${pad(minute)}`;
}

export default function ScheduledTimePicker({
  value,
  onChange,
  autoOpen = false,
  onCancel,
}: {
  value: string; // "YYYY-MM-DDTHH:mm"
  onChange: (v: string) => void;
  autoOpen?: boolean;
  onCancel?: () => void;
}) {
  const [open, setOpen] = useState(false);
  const [date, setDate] = useState("");
  const [hour, setHour] = useState<number | null>(null);
  const [minute, setMinute] = useState<number | null>(null);
  const [pm, setPm] = useState(false);
  const [viewY, setViewY] = useState(0);
  const [viewM, setViewM] = useState(0);
  // 열 때 기준 시각 (열려 있는 동안 고정 — 지난 날짜/시각 판정용)
  const [now, setNow] = useState(nowKst);

  const today = ymd(now.y, now.m, now.d);
  const isToday = date === today;
  const isPastSlot = (h: number, m: number) => isToday && h * 60 + m < now.minutes;

  const openPicker = useCallback(() => {
    const n = nowKst();
    setNow(n);
    const p = parse(value);
    if (p) {
      setDate(p.date);
      setHour(p.hour);
      setMinute(p.minute);
      setPm(p.hour >= 12);
      setViewY(p.y);
      setViewM(p.mo);
    } else {
      // 처음 열면 "오늘, 다음 정각" 을 미리 골라 둔다 (23시대면 내일 0시)
      let h = Math.floor(n.minutes / 60) + 1;
      let base = new Date(Date.UTC(n.y, n.m, n.d));
      if (h >= 24) {
        h = 0;
        base = new Date(Date.UTC(n.y, n.m, n.d + 1));
      }
      const y = base.getUTCFullYear();
      const mo = base.getUTCMonth();
      setDate(ymd(y, mo, base.getUTCDate()));
      setHour(h);
      setMinute(0);
      setPm(h >= 12);
      setViewY(y);
      setViewM(mo);
    }
    setOpen(true);
  }, [value]);

  useEffect(() => {
    if (autoOpen) openPicker();
  }, [autoOpen, openPicker]);

  const closePicker = () => {
    setOpen(false);
    onCancel?.();
  };

  const pickDate = (d: string) => {
    setDate(d);
    // 오늘로 바꿨는데 이미 지난 시각이 골라져 있으면 시간은 다시 고르게 비운다
    if (d === today && hour != null && minute != null && hour * 60 + minute < now.minutes) {
      setHour(null);
      setMinute(null);
    }
  };

  const pickHour = (label: number) => {
    const h = (label % 12) + (pm ? 12 : 0);
    setHour(h);
    if (minute != null && isPastSlot(h, minute)) setMinute(null);
  };

  const switchAmPm = (toPm: boolean) => {
    setPm(toPm);
    if (hour == null) return;
    const h = (hour % 12) + (toPm ? 12 : 0);
    if (isToday && h * 60 + 55 < now.minutes) {
      setHour(null);
      setMinute(null);
      return;
    }
    setHour(h);
    if (minute != null && isPastSlot(h, minute)) setMinute(null);
  };

  const moveMonth = (delta: number) => {
    const d = new Date(Date.UTC(viewY, viewM + delta, 1));
    setViewY(d.getUTCFullYear());
    setViewM(d.getUTCMonth());
  };

  const confirm = () => {
    if (!date || hour == null || minute == null) return;
    onChange(`${date}T${pad(hour)}:${pad(minute)}`);
    setOpen(false);
  };

  // 달력 칸: 앞쪽 빈칸 + 1일~말일
  const firstDow = new Date(Date.UTC(viewY, viewM, 1)).getUTCDay();
  const daysInMonth = new Date(Date.UTC(viewY, viewM + 1, 0)).getUTCDate();
  const cells: (number | null)[] = [
    ...Array.from({ length: firstDow }, () => null),
    ...Array.from({ length: daysInMonth }, (_, i) => i + 1),
  ];
  const canGoPrev = viewY > now.y || (viewY === now.y && viewM > now.m);

  const current = parse(value);
  const ready = !!date && hour != null && minute != null;

  return (
    <div className="mt-1.5">
      <button
        type="button"
        onClick={openPicker}
        className="w-full flex items-center gap-2 rounded-xl border border-gray-200 bg-white px-3 py-2.5 text-sm text-left hover:border-brand-300 transition-colors"
      >
        <Icon name="Calendar" size={15} className="text-brand-500 flex-shrink-0" />
        <span className={cn("flex-1 truncate", current ? "text-gray-900 font-medium" : "text-gray-400")}>
          {current ? formatScheduled(current.date, current.hour, current.minute) : "예정 시간 선택"}
        </span>
        {current && (
          <span className="text-[11px] font-semibold text-brand-600 flex-shrink-0">변경</span>
        )}
      </button>

      <Modal
        open={open}
        onClose={closePicker}
        title="예정 시간 선택"
        size="sm"
        closeOnBackdrop
        bodyClassName="px-5 py-4 space-y-5"
        footer={
          <ModalActions
            onCancel={closePicker}
            onConfirm={confirm}
            confirmDisabled={!ready}
            extra={
              <span className={cn("font-semibold", ready ? "text-gray-900" : "text-gray-400")}>
                {ready ? formatScheduled(date, hour!, minute!, false) : "날짜와 시간을 골라 주세요"}
              </span>
            }
          />
        }
      >
        {/* ── 날짜 ── */}
        <section>
          <div className="flex items-center justify-between mb-2">
            <button
              type="button"
              onClick={() => moveMonth(-1)}
              disabled={!canGoPrev}
              aria-label="이전 달"
              className="p-1.5 rounded-lg text-gray-500 hover:bg-gray-100 disabled:opacity-25 disabled:hover:bg-transparent"
            >
              <ChevronLeft size={18} />
            </button>
            <span className="text-sm font-bold text-gray-900">
              {viewY}년 {viewM + 1}월
            </span>
            <button
              type="button"
              onClick={() => moveMonth(1)}
              aria-label="다음 달"
              className="p-1.5 rounded-lg text-gray-500 hover:bg-gray-100"
            >
              <ChevronRight size={18} />
            </button>
          </div>

          <div className="grid grid-cols-7 text-center text-[11px] font-semibold mb-1">
            {WEEKDAYS.map((w, i) => (
              <span key={w} className={cn("py-1", i === 0 ? "text-red-400" : i === 6 ? "text-blue-400" : "text-gray-400")}>
                {w}
              </span>
            ))}
          </div>

          <div className="grid grid-cols-7 gap-y-1">
            {cells.map((d, i) => {
              if (d == null) return <span key={`e${i}`} />;
              const key = ymd(viewY, viewM, d);
              const past = key < today;
              const selected = key === date;
              const isTodayCell = key === today;
              const dow = i % 7;
              return (
                <button
                  key={key}
                  type="button"
                  disabled={past}
                  onClick={() => pickDate(key)}
                  className={cn(
                    "relative mx-auto flex h-10 w-10 flex-col items-center justify-center rounded-full text-sm transition-colors",
                    selected
                      ? "bg-brand-500 text-white font-bold tone-on"
                      : past
                        ? "text-gray-300 cursor-not-allowed"
                        : cn(
                            "hover:bg-brand-50",
                            dow === 0 ? "text-red-500" : dow === 6 ? "text-blue-500" : "text-gray-800",
                            isTodayCell && "ring-1 ring-brand-400 font-bold",
                          ),
                  )}
                >
                  {d}
                  {isTodayCell && (
                    <span className={cn("absolute -bottom-0.5 text-[9px] leading-none font-bold", selected ? "text-white" : "text-brand-600")}>
                      오늘
                    </span>
                  )}
                </button>
              );
            })}
          </div>
        </section>

        {/* ── 시간 ── */}
        <section className="border-t border-gray-100 pt-4">
          <div className="flex items-center justify-between mb-2">
            <span className="text-xs font-bold text-gray-700 flex items-center gap-1">
              <Icon name="Clock" size={12} /> 시간
            </span>
            <div className="inline-flex rounded-lg bg-gray-100 p-0.5">
              {[false, true].map((isPm) => (
                <button
                  key={String(isPm)}
                  type="button"
                  onClick={() => switchAmPm(isPm)}
                  className={cn(
                    "px-3 py-1 text-xs font-semibold rounded-md transition-colors",
                    pm === isPm ? "bg-white text-gray-900 shadow-sm" : "text-gray-500",
                  )}
                >
                  {isPm ? "오후" : "오전"}
                </button>
              ))}
            </div>
          </div>

          <p className="text-[11px] text-gray-400 mb-1.5">시</p>
          <div className="grid grid-cols-6 gap-1.5">
            {HOUR_LABELS.map((label) => {
              const h = (label % 12) + (pm ? 12 : 0);
              const disabled = isToday && h * 60 + 55 < now.minutes;
              const selected = hour === h;
              return (
                <button
                  key={label}
                  type="button"
                  disabled={disabled}
                  onClick={() => pickHour(label)}
                  className={cn(
                    "h-9 rounded-lg text-sm font-medium transition-colors",
                    selected
                      ? "bg-brand-500 text-white font-bold tone-on"
                      : disabled
                        ? "bg-gray-50 text-gray-300 cursor-not-allowed"
                        : "bg-gray-50 text-gray-800 hover:bg-brand-50",
                  )}
                >
                  {label}
                </button>
              );
            })}
          </div>

          <p className="text-[11px] text-gray-400 mt-3 mb-1.5">분</p>
          <div className="grid grid-cols-6 gap-1.5">
            {MINUTES.map((m) => {
              const disabled = hour != null && isPastSlot(hour, m);
              const selected = minute === m;
              return (
                <button
                  key={m}
                  type="button"
                  disabled={disabled}
                  onClick={() => setMinute(m)}
                  className={cn(
                    "h-9 rounded-lg text-sm font-medium transition-colors",
                    selected
                      ? "bg-brand-500 text-white font-bold tone-on"
                      : disabled
                        ? "bg-gray-50 text-gray-300 cursor-not-allowed"
                        : "bg-gray-50 text-gray-800 hover:bg-brand-50",
                  )}
                >
                  {pad(m)}
                </button>
              );
            })}
          </div>
        </section>
      </Modal>
    </div>
  );
}
