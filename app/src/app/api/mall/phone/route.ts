// 폐쇄몰 등록용 휴대폰 문자 인증 — 간편로그인(카카오·네이버) 번호가 없는 회원만 쓴다.
import { NextRequest, NextResponse } from "next/server";
import { MallError } from "@/lib/mall/core";
import { maskMobile, resolveJoinPhone, sendPhoneCode, verifyPhoneCode } from "@/lib/mall/phone";
import { getSessionUser, mallErrorResponse, mallPreview, mallReady } from "@/lib/mall/server";

export const dynamic = "force-dynamic";

// GET — 지금 확인된 번호가 있는지(있으면 일부만)
export async function GET() {
  try {
    const user = await getSessionUser();
    if (!user) return NextResponse.json({ error: "로그인이 필요합니다." }, { status: 401 });
    if (!(await mallReady())) return NextResponse.json({ verified: false, demo: true });
    const p = await resolveJoinPhone(user.id);
    return NextResponse.json({ verified: !!p, source: p?.source ?? null, maskedPhone: p ? maskMobile(p.phone) : null });
  } catch (e) {
    return mallErrorResponse(e);
  }
}

// POST { action: "send", phone } | { action: "verify", code }
export async function POST(req: NextRequest) {
  try {
    const user = await getSessionUser();
    if (!user) return NextResponse.json({ error: "로그인이 필요합니다." }, { status: 401 });
    if (mallPreview() || !(await mallReady())) throw new MallError("미리보기에서는 문자 인증을 할 수 없어요.", 409);
    const b = await req.json().catch(() => ({}));
    if (b?.action === "send") return NextResponse.json(await sendPhoneCode(user.id, b.phone));
    if (b?.action === "verify") return NextResponse.json({ verified: true, ...(await verifyPhoneCode(user.id, b.code)) });
    throw new MallError("요청이 올바르지 않아요.");
  } catch (e) {
    return mallErrorResponse(e);
  }
}
