// 내 에이전시 계정 상태 + (승인됐으면) 대시보드 묶음 (2026-11-28)
// GET → { isAgency:false } | { isAgency:true, status, rejectReason, agency, dashboard? }
import { NextResponse } from "next/server";
import { auth } from "@/lib/auth";
import { agencyDashboard, getAgencyLinkForUser } from "@/lib/agencyAccount";
import { agencyFail } from "../_shared";

export const dynamic = "force-dynamic";

export async function GET(req: Request) {
  try {
    const session = await auth();
    const userId = session?.user?.id;
    if (!userId) return NextResponse.json({ loggedIn: false, isAgency: false });
    const link = await getAgencyLinkForUser(userId);
    if (new URL(req.url).searchParams.get("scope") === "login") return NextResponse.json({ isAgency: !!link });
    if (!link) return NextResponse.json({ loggedIn: true, isAgency: false });
    const base = {
      loggedIn: true,
      isAgency: true,
      status: link.status,
      rejectReason: link.rejectReason,
      appliedAt: link.appliedAt,
      agency: link.agency,
      occupation: link.occupation,
      bizNumber: link.bizNumber,
      // 승인은 됐지만 최고관리자가 '쉬게 하기'로 꺼 둔 상태
      paused: link.status === "APPROVED" && !link.agency.isActive,
    };
    if (link.status !== "APPROVED" || !link.agency.isActive) return NextResponse.json(base);
    return NextResponse.json({ ...base, dashboard: await agencyDashboard(link) });
  } catch (e) {
    return agencyFail(e, "me");
  }
}
