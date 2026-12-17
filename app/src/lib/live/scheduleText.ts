// 예약 방송 시각을 한국 시간으로 짧게 보여 준다(2026-12-17). 예) "12월 18일 (금) 오후 8:00"
export function liveScheduleText(value: string | Date | null | undefined): string | null {
  if (!value) return null;
  const d = new Date(value);
  if (!Number.isFinite(d.getTime())) return null;
  const day = d.toLocaleDateString("ko-KR", { timeZone: "Asia/Seoul", month: "long", day: "numeric", weekday: "short" });
  const time = d.toLocaleTimeString("ko-KR", { timeZone: "Asia/Seoul", hour: "numeric", minute: "2-digit" });
  return `${day.replace(/\s*\((.)\)$/, " ($1)")} ${time}`;
}
