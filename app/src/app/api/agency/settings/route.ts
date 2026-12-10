// 에이전시 본인 설정(담당자·연락처·정산 방식·계좌) (2026-11-28) — 수수료율·코드·소속은 최고관리자만
import { NextRequest, NextResponse } from "next/server";
import { auth } from "@/lib/auth";
import { requireApprovedAgency, saveAgencySettings } from "@/lib/agencyAccount";
import { agencyFail } from "../_shared";

export const dynamic = "force-dynamic";

export async function POST(req: NextRequest) {
  try {
    const session = await auth();
    const link = await requireApprovedAgency(session?.user?.id);
    const body = await req.json().catch(() => ({}));
    return NextResponse.json({ ok: true, agency: await saveAgencySettings(link, body) });
  } catch (e) {
    return agencyFail(e, "settings");
  }
}
