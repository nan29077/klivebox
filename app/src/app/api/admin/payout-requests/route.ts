// 최고관리자 › 파트너·에이전시 출금 요청 (2026-12-04, K 라이브 박스)
// GET ?status=REQUESTED|ALL → 파트너·에이전시 출금 신청 목록
// POST { type: "PARTNER"|"AGENCY", id, action: "PAID"|"REJECTED", reason? } → 지급 완료·반려
import { NextRequest, NextResponse } from "next/server";
import { decidePartnerPayout, listPartnerPayoutRequests } from "@/lib/partnerPayout";
import { decideAgencyPayout, listAgencyPayoutRequests } from "@/lib/agencyLedger";
import { adminFail, AdminApiError, requireSuperAdmin } from "../_super";

export const dynamic = "force-dynamic";

export async function GET(req: NextRequest) {
  try {
    await requireSuperAdmin();
    const status = req.nextUrl.searchParams.get("status") === "REQUESTED" ? "REQUESTED" : "ALL";
    const [partners, agencies] = await Promise.all([listPartnerPayoutRequests(status), listAgencyPayoutRequests(status)]);
    return NextResponse.json({ partners, agencies: agencies.rows, agencyReady: agencies.ready });
  } catch (e) {
    return adminFail(e, "payout-requests");
  }
}

export async function POST(req: NextRequest) {
  try {
    const adminId = await requireSuperAdmin();
    const body = await req.json().catch(() => ({}));
    if (body?.type === "PARTNER") await decidePartnerPayout(body);
    else if (body?.type === "AGENCY") await decideAgencyPayout(adminId, body);
    else throw new AdminApiError("요청이 올바르지 않아요.");
    return NextResponse.json({ ok: true });
  } catch (e) {
    return adminFail(e, "payout-requests");
  }
}
