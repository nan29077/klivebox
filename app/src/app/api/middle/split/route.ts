// 파트너 정산 비율 (파트너 본인, K 라이브 박스 2026-11-28)
// GET → K 라이브 박스 추가 수수료(보기만)·기본 파트너 몫·소속 셀러별 몫·경고용 우리 상품 가격
// POST { partnerRate?, sellers?: [{ sellerId, partnerRate | null }] } → 저장(셀러 값 비우면 기본값 사용)
import { NextRequest, NextResponse } from "next/server";
import { auth } from "@/lib/auth";
import { PARTNER_SPLIT_ENABLED, PartnerSplitError, getPartnerSplitSettings, savePartnerRates } from "@/lib/partnerSplit";
import { explainDbError } from "@/lib/agencyAccount";
import { getPlatformFees } from "@/lib/settlement";
import { partnerPendingResponse } from "@/lib/partnerSignup";

export const dynamic = "force-dynamic";

async function partner() {
  const session = await auth();
  const middleAdminId = session?.user?.middleAdminId as string | undefined;
  if (session?.user?.role !== "MIDDLE_ADMIN" || !middleAdminId) throw new PartnerSplitError("권한이 없습니다.", 403);
  if (!PARTNER_SPLIT_ENABLED) throw new PartnerSplitError("이 사이트에서는 쓰지 않는 기능이에요.", 404);
  return { middleAdminId, userId: session.user.id as string };
}
function fail(e: unknown) {
  if (e instanceof PartnerSplitError) return NextResponse.json({ error: e.message }, { status: e.status });
  const db = explainDbError(e);
  if (db) return NextResponse.json({ error: db.message }, { status: db.status });
  console.error("[middle/split]", e);
  return NextResponse.json({ error: "처리 중 오류가 발생했습니다." }, { status: 500 });
}

export async function GET() {
  try {
    const me = await partner();
    const fees = await getPlatformFees();
    return NextResponse.json({ ...(await getPartnerSplitSettings(me.middleAdminId)), sellerFeeRate: fees.sellerFeeRate });
  } catch (e) {
    return fail(e);
  }
}

export async function POST(req: NextRequest) {
  try {
    const me = await partner();
    { const __pend = await partnerPendingResponse({ user: { role: "MIDDLE_ADMIN", middleAdminId: me.middleAdminId } }); if (__pend) return __pend; } // 승인 전 파트너 막기
    const body = await req.json().catch(() => ({}));
    await savePartnerRates(me.middleAdminId, { partnerRate: body?.partnerRate, sellers: Array.isArray(body?.sellers) ? body.sellers : undefined }, me.userId);
    return NextResponse.json({ ok: true, settings: await getPartnerSplitSettings(me.middleAdminId) });
  } catch (e) {
    return fail(e);
  }
}
