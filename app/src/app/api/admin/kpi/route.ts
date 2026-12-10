import { NextResponse } from "next/server";
import { auth } from "@/lib/auth";
import { getAdminKpi } from "@/lib/adminKpi/compute";

export const dynamic = "force-dynamic";

// GET: K 라이브 박스 핵심 지표(최고관리자). ?force=1 이면 1시간 캐시를 무시하고 새로 계산
export async function GET(req: Request) {
  const session = await auth();
  if (session?.user?.role !== "SUPER_ADMIN") return NextResponse.json({ error: "권한이 없습니다." }, { status: 403 });
  try {
    const force = new URL(req.url).searchParams.get("force") === "1";
    return NextResponse.json(await getAdminKpi({ force }));
  } catch (e) {
    console.error("[admin/kpi]", e);
    return NextResponse.json({ error: "핵심 지표를 계산하지 못했어요." }, { status: 500 });
  }
}
