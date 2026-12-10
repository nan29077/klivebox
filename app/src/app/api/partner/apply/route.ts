// 파트너 직접 가입 신청 (2026-11-28, K 라이브 박스)
// POST { companyName, managerName, phone, email, password, bizNumber? } — 누구나(로그아웃 상태). 최고관리자 승인 후 활동.
import { NextRequest, NextResponse } from "next/server";
import { applyPartner, PartnerSignupError } from "@/lib/partnerSignup";
import { explainDbError } from "@/lib/agencyAccount";
import { signupBlocked, signupSucceeded } from "@/lib/simpleRateLimit";
import { PARTNER_LABEL } from "@/lib/accountLabels";
import { notifyAdmins } from "@/lib/notifications";

export const dynamic = "force-dynamic";

export async function POST(req: NextRequest) {
  try {
    const limited = signupBlocked(req, "partner-apply");
    if (limited) return NextResponse.json({ error: limited }, { status: 429 });
    const body = await req.json().catch(() => ({}));
    const r = await applyPartner(body);
    signupSucceeded(req, "partner-apply");
    await notifyAdmins({ title: `새 ${PARTNER_LABEL} 가입 신청`, message: `${String(body?.companyName ?? "").slice(0, 40)} ${PARTNER_LABEL} 가입 신청이 들어왔어요. 확인 후 승인해 주세요.`, type: "system", linkUrl: "/admin/middle-admins?filter=pending" });
    return NextResponse.json({ ok: true, message: `${PARTNER_LABEL} 가입 신청을 받았어요. 최고관리자 승인 후 이용할 수 있어요.`, userId: r.userId });
  } catch (e) {
    if (e instanceof PartnerSignupError) return NextResponse.json({ error: e.message }, { status: e.status });
    const db = explainDbError(e);
    if (db) return NextResponse.json({ error: db.message }, { status: db.status });
    console.error("[partner/apply]", e);
    return NextResponse.json({ error: "신청 중 오류가 발생했어요. 잠시 후 다시 시도해 주세요." }, { status: 500 });
  }
}
