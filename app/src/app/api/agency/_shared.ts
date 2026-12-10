// 에이전시 API 공통 — 오류를 사람이 알아볼 수 있는 응답으로 바꾼다 (2026-11-28)
import { NextResponse } from "next/server";
import { AgencyError } from "@/lib/agency";
import { explainDbError } from "@/lib/agencyAccount";

export function agencyFail(e: unknown, where: string) {
  if (e instanceof AgencyError) return NextResponse.json({ error: e.message }, { status: e.status });
  const known = explainDbError(e);
  if (known) return NextResponse.json({ error: known.message }, { status: known.status });
  console.error(`[agency] ${where}`, e);
  return NextResponse.json({ error: "처리 중 오류가 발생했어요. 잠시 후 다시 시도해 주세요." }, { status: 500 });
}
