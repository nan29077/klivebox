// 최고관리자 API 공통 (2026-12-04, K 라이브 박스 정산 확정일·출금 요청·벌크 출고)
import { NextResponse } from "next/server";
import { auth } from "@/lib/auth";
import { AgencyError } from "@/lib/agency";
import { explainDbError } from "@/lib/agencyAccount";
import { PartnerPayoutError } from "@/lib/partnerPayout";
import { BulkShipError } from "@/lib/bulkShip";
import { SettleRuleError } from "@/lib/settleRule";

export class AdminApiError extends Error {
  status: number;
  constructor(message: string, status = 400) {
    super(message);
    this.status = status;
  }
}

export async function requireSuperAdmin() {
  const session = await auth();
  if (!session?.user?.id || session.user.role !== "SUPER_ADMIN") throw new AdminApiError("권한이 없습니다.", 403);
  return session.user.id as string;
}

export function adminFail(e: unknown, where: string) {
  if (e instanceof AdminApiError || e instanceof AgencyError || e instanceof PartnerPayoutError || e instanceof BulkShipError || e instanceof SettleRuleError)
    return NextResponse.json({ error: e.message }, { status: e.status });
  const known = explainDbError(e);
  if (known) return NextResponse.json({ error: known.message }, { status: known.status });
  console.error(`[admin/${where}]`, e);
  return NextResponse.json({ error: "처리 중 오류가 발생했어요. 잠시 후 다시 시도해 주세요." }, { status: 500 });
}
