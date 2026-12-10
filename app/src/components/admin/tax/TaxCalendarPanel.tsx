"use client";

import { useEffect, useState } from "react";
import { Icon } from "@/components/shared/Icon";

interface CalendarEvent {
  key: string;
  label: string;
  description: string;
  submitTo: string;
  due: string;
  year: number;
  dDay: number;
  level: "danger" | "warning" | "ok";
  isDone: boolean;
}

const LEVEL_STYLE: Record<string, { badge: string; card: string }> = {
  danger: { badge: "bg-red-100 text-red-700", card: "border-red-200" },
  warning: { badge: "bg-amber-100 text-amber-700", card: "border-amber-200" },
  ok: { badge: "bg-emerald-100 text-emerald-700", card: "border-gray-100" },
};

export default function TaxCalendarPanel() {
  const [events, setEvents] = useState<CalendarEvent[]>([]);
  const [loading, setLoading] = useState(true);
  const [expanded, setExpanded] = useState(false);

  const load = () => {
    setLoading(true);
    fetch("/api/admin/tax/calendar")
      .then((r) => r.json())
      .then((d) => setEvents(d.events || []))
      .finally(() => setLoading(false));
  };

  useEffect(() => {
    load();
  }, []);

  const toggleDone = async (e: CalendarEvent) => {
    await fetch("/api/admin/tax/calendar", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ year: e.year, eventKey: e.key, isDone: !e.isDone }),
    });
    load();
  };

  if (loading) {
    return <div className="bg-white rounded-xl border border-gray-100 p-4 mb-5 text-sm text-gray-400">캘린더 불러오는 중…</div>;
  }

  const visible = expanded ? events : events.slice(0, 4);

  return (
    <div className="bg-white rounded-xl border border-gray-100 p-4 mb-5">
      <div className="flex items-center justify-between mb-3">
        <h2 className="text-sm font-bold text-gray-900 flex items-center gap-1.5">
          <Icon name="Calendar" size={16} strokeWidth={1.5} />
          세무 캘린더
        </h2>
        {events.length > 4 && (
          <button onClick={() => setExpanded((v) => !v)} className="text-xs text-brand-600 font-medium">
            {expanded ? "접기" : `전체 ${events.length}건 보기`}
          </button>
        )}
      </div>
      <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-3">
        {visible.map((e) => {
          const style = LEVEL_STYLE[e.level];
          return (
            <div key={e.key} className={`rounded-lg border p-3 ${e.isDone ? "border-gray-100 bg-gray-50" : style.card}`}>
              <div className="flex items-center justify-between mb-1.5">
                <span className={`text-[11px] font-bold px-2 py-0.5 rounded-full ${e.isDone ? "bg-gray-200 text-gray-500" : style.badge}`}>
                  {e.isDone ? "완료" : e.dDay === 0 ? "D-DAY" : e.dDay > 0 ? `D-${e.dDay}` : `D+${-e.dDay}`}
                </span>
                <span className="text-[10px] text-gray-400">{e.submitTo}</span>
              </div>
              <p className="text-[13px] font-semibold text-gray-900 mb-1">{e.label}</p>
              <p className="text-[11px] text-gray-500 leading-snug mb-2 line-clamp-2">{e.description}</p>
              <div className="flex items-center justify-between">
                <span className="text-[10px] text-gray-400">{new Date(e.due).toLocaleDateString("ko-KR")}까지</span>
                <button
                  onClick={() => toggleDone(e)}
                  className={`text-[10px] font-semibold px-2 py-1 rounded-md ${
                    e.isDone ? "bg-white border border-gray-200 text-gray-500" : "bg-gray-900 text-white"
                  }`}
                >
                  {e.isDone ? "완료 취소" : "처리 완료"}
                </button>
              </div>
            </div>
          );
        })}
      </div>
    </div>
  );
}
