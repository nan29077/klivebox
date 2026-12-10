// 핵심 지표 화면 공용 표시 함수 (2026-12-06)
export const won = (v: number | null | undefined) => (v === null || v === undefined ? "-" : `${Math.round(v).toLocaleString("ko-KR")}원`);
export const cnt = (v: number | null | undefined, unit = "") => (v === null || v === undefined ? "-" : `${Math.round(v).toLocaleString("ko-KR")}${unit}`);
export const rate = (v: number | null | undefined) => (v === null || v === undefined ? "-" : `${v.toLocaleString("ko-KR", { maximumFractionDigits: 1 })}%`);
export const kstDateTime = (iso: string | null | undefined) =>
  iso ? new Date(iso).toLocaleString("ko-KR", { timeZone: "Asia/Seoul", month: "numeric", day: "numeric", hour: "2-digit", minute: "2-digit" }) : "-";
export const kstDate = (iso: string | null | undefined) => (iso ? new Date(iso).toLocaleDateString("ko-KR", { timeZone: "Asia/Seoul", month: "numeric", day: "numeric", weekday: "short" }) : "-");
