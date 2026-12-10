// 파트너 API 공통 (2026-12-04) — 로그인 파트너 확인 · 오류 응답
import { NextResponse } from "next/server";
import { auth } from "@/lib/auth";
import { AgencyError } from "@/lib/agency";
import { explainDbError } from "@/lib/agencyAccount";
import { PARTNER_SPLIT_ENABLED } from "@/lib/partnerSplit";
import { partnerPendingResponse } from "@/lib/partnerSignup";
import { PartnerPayoutError } from "@/lib/partnerPayout";
import { BulkShipError } from "@/lib/bulkShip";

export class PartnerApiError extends Error {
  status: number;
  constructor(message: string, status = 400) {
    super(message);
    this.status = status;
  }
}

/** 로그인한 K 라이브 박스 파트너(승인된)만 통과. approved=false 면 승인 전 파트너도 통과(읽기용) */
export async function requirePartner(opts: { approved?: boolean } = {}) {
  const session = await auth();
  const middleAdminId = session?.user?.middleAdminId as string | undefined;
  if (session?.user?.role !== "MIDDLE_ADMIN" || !middleAdminId) throw new PartnerApiError("권한이 없습니다.", 403);
  if (!PARTNER_SPLIT_ENABLED) throw new PartnerApiError("이 사이트에서는 쓰지 않는 기능이에요.", 404);
  if (opts.approved !== false) {
    const pend = await partnerPendingResponse({ user: { role: "MIDDLE_ADMIN", middleAdminId } });
    if (pend) throw new PartnerApiError((await pend.json()).error ?? "승인 전이에요.", 403);
  }
  return { middleAdminId, userId: session.user.id as string };
}

export function partnerFail(e: unknown, where: string) {
  if (e instanceof PartnerApiError || e instanceof AgencyError || e instanceof PartnerPayoutError || e instanceof BulkShipError)
    return NextResponse.json({ error: e.message }, { status: e.status });
  const known = explainDbError(e);
  if (known) return NextResponse.json({ error: known.message }, { status: known.status });
  console.error(`[middle/${where}]`, e);
  return NextResponse.json({ error: "처리 중 오류가 발생했어요. 잠시 후 다시 시도해 주세요." }, { status: 500 });
}
