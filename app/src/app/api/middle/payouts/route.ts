// 파트너 정산 예정·확정·출금 (2026-12-04, K 라이브 박스)
// GET → 정산 예정/확정/출금 가능·신청 내역 / POST { amount? } → 출금 신청(비우면 출금 가능 금액 전부)
import { NextRequest, NextResponse } from "next/server";
import { partnerPayoutState, requestPartnerPayout } from "@/lib/partnerPayout";
import { partnerFail, requirePartner } from "../_partner";

export const dynamic = "force-dynamic";

export async function GET() {
  try {
    const me = await requirePartner({ approved: false });
    return NextResponse.json(await partnerPayoutState(me.middleAdminId));
  } catch (e) {
    return partnerFail(e, "payouts");
  }
}

export async function POST(req: NextRequest) {
  try {
    const me = await requirePartner();
    const body = await req.json().catch(() => ({}));
    const r = await requestPartnerPayout(me.middleAdminId, { amount: body?.amount });
    return NextResponse.json({ ...r, state: await partnerPayoutState(me.middleAdminId) });
  } catch (e) {
    return partnerFail(e, "payouts");
  }
}
