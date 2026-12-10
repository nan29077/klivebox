// 에이전시 소속 셀러 목록 / 셀러 직접 등록 (2026-11-28)
// GET  → { sellers }
// POST { name, email, phone, shopName?, channelUrl?, occupation?, tempPassword? } → 승인 대기 셀러 등록(최고관리자 승인 후 활동)
import { NextRequest, NextResponse } from "next/server";
import { auth } from "@/lib/auth";
import { agencySellers, registerSellerByAgency, requireApprovedAgency } from "@/lib/agencyAccount";
import { agencyFail } from "../_shared";

export const dynamic = "force-dynamic";

export async function GET() {
  try {
    const session = await auth();
    const link = await requireApprovedAgency(session?.user?.id);
    return NextResponse.json({ sellers: await agencySellers(link) });
  } catch (e) {
    return agencyFail(e, "sellers");
  }
}

export async function POST(req: NextRequest) {
  try {
    const session = await auth();
    const link = await requireApprovedAgency(session?.user?.id);
    const body = await req.json().catch(() => ({}));
    const r = await registerSellerByAgency(link, body);
    return NextResponse.json({ ok: true, userId: r.userId, shopName: r.seller?.shopName ?? null, tempPassword: r.tempPassword });
  } catch (e) {
    return agencyFail(e, "register-seller");
  }
}
