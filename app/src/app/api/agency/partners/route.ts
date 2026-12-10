// 에이전시 › 파트너 지정 (2026-12-08, K 라이브 박스) — 에이전시 1곳이 여러 파트너에 소속될 수 있다
// GET → 파트너 연결 목록(승인 대기·반려 포함, 파트너별 셀러 가입 코드)
// POST { partnerCode } → 그 파트너에 소속 요청(그 파트너가 승인하면 활동)
// DELETE { linkId } → 승인 대기·반려된 요청 취소
import { NextRequest, NextResponse } from "next/server";
import { auth } from "@/lib/auth";
import { requireApprovedAgency } from "@/lib/agencyAccount";
import { cancelAgencyPartnerRequest, listAgencyPartners, partnerAgencyReady, requestAgencyPartner } from "@/lib/partnerAgency";
import { agencyFail } from "../_shared";

export const dynamic = "force-dynamic";

export async function GET() {
  try {
    const session = await auth();
    const link = await requireApprovedAgency(session?.user?.id);
    const ready = await partnerAgencyReady();
    return NextResponse.json({ ready, defaultCode: link.agency.code, partners: ready ? await listAgencyPartners(link.agencyId) : [] });
  } catch (e) {
    return agencyFail(e, "partners");
  }
}

export async function POST(req: NextRequest) {
  try {
    const session = await auth();
    const link = await requireApprovedAgency(session?.user?.id);
    const body = await req.json().catch(() => ({}));
    const r = await requestAgencyPartner(link.agencyId, body?.partnerCode, link.userId);
    return NextResponse.json({ ...r, partners: await listAgencyPartners(link.agencyId) });
  } catch (e) {
    return agencyFail(e, "partners");
  }
}

export async function DELETE(req: NextRequest) {
  try {
    const session = await auth();
    const link = await requireApprovedAgency(session?.user?.id);
    const body = await req.json().catch(() => ({}));
    await cancelAgencyPartnerRequest(link.agencyId, body?.linkId);
    return NextResponse.json({ ok: true, partners: await listAgencyPartners(link.agencyId) });
  } catch (e) {
    return agencyFail(e, "partners");
  }
}
