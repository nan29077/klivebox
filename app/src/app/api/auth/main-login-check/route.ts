// GET /api/auth/main-login-check — 본 사이트(K 라이브 박스) 로그인 대상인지 (2026-11-24)
// K 브랜드몰에서 가입한 셀러는 '셀러 승인 신청 → 최고관리자 승인' 전에는 K 라이브 박스에 로그인할 수 없다(K 브랜드몰에서 로그인).
import { NextResponse } from "next/server";
import { auth } from "@/lib/auth";
import { isInfluencerOnly } from "@/lib/kliveboxGuard";
import { HIDE_MAIN_DISTRIBUTOR, PARTNER_ENABLED } from "@/lib/accountLabels";

export const dynamic = "force-dynamic";

export async function GET() {
  const session = await auth();
  const user = session?.user as { id?: string; role?: string } | undefined;
  if (!user?.id) return NextResponse.json({ allowed: false, loggedIn: false });
  // K 라이브 박스는 총판·파트너 계정을 쓰지 않는다(2026-11-25, 에이전시로 대체) — K 라이브 박스는 그대로 로그인
  if (HIDE_MAIN_DISTRIBUTOR && (user.role === "NODE" || (user.role === "MIDDLE_ADMIN" && !PARTNER_ENABLED))) return NextResponse.json({ allowed: false, loggedIn: true, unused: true });
  const mallOnly = user.role === "SELLER" ? await isInfluencerOnly(user.id).catch(() => false) : false;
  return NextResponse.json({ allowed: !mallOnly, loggedIn: true, mallOnly });
}
