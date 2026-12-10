// 에이전시 직접 가입 신청 (2026-11-28, K 라이브 박스)
// POST { agencyName, managerName, phone, email, password, bizNumber?, settleMethod?, intro? } — 누구나(로그아웃 상태)
// POST { reapply: true, ... } — 반려된 본인 신청을 고쳐서 다시 신청(로그인 필요)
import { NextRequest, NextResponse } from "next/server";
import { auth } from "@/lib/auth";
import { applyAgency, reapplyAgency } from "@/lib/agencyAccount";
import { signupBlocked, signupSucceeded } from "@/lib/simpleRateLimit";
import { agencyFail } from "../_shared";

export const dynamic = "force-dynamic";

export async function POST(req: NextRequest) {
  try {
    const body = await req.json().catch(() => ({}));
    if (body?.reapply) {
      const session = await auth();
      if (!session?.user?.id) return NextResponse.json({ error: "로그인이 필요해요." }, { status: 401 });
      return NextResponse.json(await reapplyAgency(session.user.id, body));
    }
    const limited = signupBlocked(req, "agency-apply");
    if (limited) return NextResponse.json({ error: limited }, { status: 429 });
    const r = await applyAgency(body);
    signupSucceeded(req, "agency-apply");
    return NextResponse.json({ ok: true, message: "에이전시 가입 신청을 받았어요. 최고관리자 승인 후 로그인해 이용할 수 있어요." , agencyId: r.agencyId });
  } catch (e) {
    return agencyFail(e, "apply");
  }
}
