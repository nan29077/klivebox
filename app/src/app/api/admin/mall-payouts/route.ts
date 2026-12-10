import { NextRequest, NextResponse } from "next/server";
import { mallErrorResponse, requireSuperAdmin } from "@/lib/mall/server";
import { processMallPayout } from "@/lib/mall/payout";

export const dynamic = "force-dynamic";

// POST /api/admin/mall-payouts { id, action: approve | pay | reject, note? } — 몰 셀러 출금 처리 (2026-11-25, 최고관리자)
export async function POST(req: NextRequest) {
  try {
    const admin = await requireSuperAdmin();
    const b = await req.json().catch(() => ({}));
    return NextResponse.json(await processMallPayout(admin.id, String(b.id ?? ""), String(b.action ?? ""), typeof b.note === "string" ? b.note : null));
  } catch (e) {
    return mallErrorResponse(e);
  }
}
