// 파트너 › 에이전시 관리 (2026-12-04, K 라이브 박스)
// GET → 소속 에이전시 목록(승인 대기 포함) / POST → 새 에이전시 등록(바로 활동) / PATCH { agencyId, ... } → 수정·수수료·쉬게 하기·비밀번호
// 2026-12-08 PATCH { agencyId, action: "APPROVE", rate } | { agencyId, action: "REJECT", reason } → 소속 요청(에이전시 가입 포함) 승인·반려
import { NextRequest, NextResponse } from "next/server";
import { createPartnerAgency, decidePartnerAgencyLink, listPartnerAgencies, partnerAgencyReady, PARTNER_AGENCY_MAX_RATE, updatePartnerAgency } from "@/lib/partnerAgency";
import { partnerFail, requirePartner } from "../_partner";

export const dynamic = "force-dynamic";

export async function GET() {
  try {
    const me = await requirePartner({ approved: false });
    const ready = await partnerAgencyReady();
    return NextResponse.json({ ready, maxRate: PARTNER_AGENCY_MAX_RATE, agencies: ready ? await listPartnerAgencies(me.middleAdminId) : [] });
  } catch (e) {
    return partnerFail(e, "agencies");
  }
}

export async function POST(req: NextRequest) {
  try {
    const me = await requirePartner();
    const body = await req.json().catch(() => ({}));
    const r = await createPartnerAgency(me.middleAdminId, body ?? {}, me.userId);
    return NextResponse.json(r);
  } catch (e) {
    return partnerFail(e, "agencies");
  }
}

export async function PATCH(req: NextRequest) {
  try {
    const me = await requirePartner();
    const body = await req.json().catch(() => ({}));
    const agencyId = typeof body?.agencyId === "string" ? body.agencyId : "";
    if (!agencyId) return NextResponse.json({ error: "에이전시를 골라 주세요." }, { status: 400 });
    if (body?.action === "APPROVE" || body?.action === "REJECT") {
      const r = await decidePartnerAgencyLink(me.middleAdminId, agencyId, body, me.userId);
      return NextResponse.json({ ...r, agencies: await listPartnerAgencies(me.middleAdminId) });
    }
    await updatePartnerAgency(me.middleAdminId, agencyId, body ?? {});
    return NextResponse.json({ ok: true, agencies: await listPartnerAgencies(me.middleAdminId) });
  } catch (e) {
    return partnerFail(e, "agencies");
  }
}
