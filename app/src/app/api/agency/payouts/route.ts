// 에이전시 정산 예정·확정·출금 (2026-12-04, K 라이브 박스)
// GET → 정산 예정/확정/출금 가능·줄별 내역·출금 신청 내역 / POST { amount? } → 출금 신청
import { NextRequest, NextResponse } from "next/server";
import { auth } from "@/lib/auth";
import { requireApprovedAgency } from "@/lib/agencyAccount";
import { agencyLedger, requestAgencyPayout } from "@/lib/agencyLedger";
import { agencyFail } from "../_shared";

export const dynamic = "force-dynamic";

export async function GET() {
  try {
    const session = await auth();
    const link = await requireApprovedAgency(session?.user?.id);
    return NextResponse.json(await agencyLedger(link.agencyId));
  } catch (e) {
    return agencyFail(e, "payouts");
  }
}

export async function POST(req: NextRequest) {
  try {
    const session = await auth();
    const link = await requireApprovedAgency(session?.user?.id);
    const body = await req.json().catch(() => ({}));
    const r = await requestAgencyPayout(link.agencyId, link.userId, { amount: body?.amount });
    // 신청은 이미 커밋됐다. 뒤이은 조회가 실패해도 접수 결과는 보존한다.
    const ledger = await agencyLedger(link.agencyId).catch(error => {
      console.error("[agency] 출금 접수 후 장부 조회 실패", error);
      return null;
    });
    return NextResponse.json({ ...r, ledger });
  } catch (e) {
    return agencyFail(e, "payouts");
  }
}
