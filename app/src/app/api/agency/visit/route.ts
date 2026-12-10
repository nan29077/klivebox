// 에이전시 셀러 가입 링크 방문 수 +1 (2026-11-28) — POST { code }
// 같은 브라우저에서 여러 번 열어도 한 번만 세도록 화면이 sessionStorage 로 막는다. 실패해도 가입 흐름에는 영향 없음.
import { NextRequest, NextResponse } from "next/server";
import { countAgencyLinkVisit } from "@/lib/agencyAccount";
import { lookupBlocked } from "@/lib/simpleRateLimit";

export const dynamic = "force-dynamic";

export async function POST(req: NextRequest) {
  if (lookupBlocked(req, "agency-visit")) return NextResponse.json({ ok: false });
  const body = await req.json().catch(() => ({}));
  const ok = await countAgencyLinkVisit(body?.code).catch(() => false);
  return NextResponse.json({ ok });
}
