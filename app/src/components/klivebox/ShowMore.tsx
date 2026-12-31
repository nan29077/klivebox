import Link from "next/link";

const STEP = 100;
const MAX = 3000;

/** 주소의 n 값으로 보여 줄 개수를 정한다(기본 100개, 한 번에 100개씩 늘림). */
export function listLimit(n: unknown): number {
  const v = Math.floor(Number(Array.isArray(n) ? n[0] : n));
  return Number.isFinite(v) ? Math.min(MAX, Math.max(STEP, v)) : STEP;
}

/** 목록이 더 있을 때만 보이는 [더 보기]. params 는 지금 걸려 있는 검색·탭 조건 */
export default function ShowMore({ more, limit, params = {} }: { more: boolean; limit: number; params?: Record<string, string | undefined> }) {
  if (!more || limit >= MAX) return null;
  const q = new URLSearchParams();
  for (const [k, v] of Object.entries(params)) if (v) q.set(k, v);
  q.set("n", String(Math.min(MAX, limit + STEP)));
  return <Link scroll={false} href={"?" + q.toString()} className="block w-full rounded-xl border border-gray-200 bg-white py-3 text-center text-sm font-semibold text-gray-700 hover:bg-gray-50">
    더 보기 <span className="font-normal text-gray-500">(최근 {limit.toLocaleString("ko-KR")}개까지 표시 중)</span>
  </Link>;
}
