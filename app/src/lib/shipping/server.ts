/** 송장관리 API 공용 — 로그인 계정 확인·오류 응답 */
import { NextResponse } from "next/server";
import { auth } from "@/lib/auth";
import { resolveViewer, ShipError, type ShipViewer } from "./scope";

export async function shipViewer(): Promise<ShipViewer> {
  const session = await auth();
  return resolveViewer(session?.user as any);
}

export function shipErrorResponse(e: unknown, tag: string) {
  if (e instanceof ShipError) return NextResponse.json({ error: e.message }, { status: e.status });
  const msg = (e as Error)?.message || String(e);
  // 새 표가 아직 DB 에 없을 때(배포 직후 DB 반영 전) 알아보기 쉽게
  if (/shipping_(courier_contracts|export_templates|export_marks|package_trackings)/.test(msg) || /does not exist in the current database/.test(msg)) {
    console.error(`[shipping:${tag}] table missing`, msg);
    return NextResponse.json({ error: "송장관리 DB 반영이 아직 안 됐어요. 관리자에게 알려 주세요." }, { status: 503 });
  }
  console.error(`[shipping:${tag}]`, msg);
  return NextResponse.json({ error: "처리 중 오류가 났어요. 잠시 뒤 다시 시도해 주세요." }, { status: 500 });
}

/** "YYYY-MM-DD" → KST 0시 (end=true 면 다음날 0시) */
export function kstDay(v: string | null | undefined, end = false): Date | null {
  if (!v || !/^\d{4}-\d{2}-\d{2}$/.test(v)) return null;
  const d = new Date(`${v}T00:00:00+09:00`);
  if (Number.isNaN(d.getTime())) return null;
  if (end) d.setUTCDate(d.getUTCDate() + 1);
  return d;
}
