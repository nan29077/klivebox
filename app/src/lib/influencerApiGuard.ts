// 인플루언서(셀러 승인 전, 몰 전용) API 차단 (2026-11-22)
// 셀러 화면은 layout 의 guardKlivebox 로 막지만, 화면 뒤 셀러용 API 를 주소로 직접 부르는 것도 막는다.
// - 셀러 역할이 아닌 사람(구매자·관리자 등)·로그인 안 한 사람은 그대로 통과 → 각 API 의 원래 검사를 따른다.
// - 최고관리자가 '셀러 승인'을 켜면 바로 풀린다(DB 기준).
import { NextResponse } from "next/server";
import { isInfluencerOnly } from "@/lib/kliveboxGuard";

type SessionLike = { user?: { id?: string | null; role?: string | null } | null } | null | undefined;

export async function influencerApiBlock(session: SessionLike): Promise<NextResponse | null> {
  const user = session?.user;
  if (!user?.id || user.role !== "SELLER") return null;
  if (!(await isInfluencerOnly(user.id))) return null;
  return NextResponse.json({ error: "셀러 승인 후 이용할 수 있어요. (인플루언서 계정은 몰 관리만 이용할 수 있어요)" }, { status: 403 });
}
