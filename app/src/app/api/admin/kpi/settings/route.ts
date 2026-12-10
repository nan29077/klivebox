import { NextResponse } from "next/server";
import { auth } from "@/lib/auth";
import { getKpiSettings, KpiSettingError, saveKpiSettings } from "@/lib/adminKpi/settings";
import { invalidateAdminKpi } from "@/lib/adminKpi/compute";

export const dynamic = "force-dynamic";

async function guard() {
  const session = await auth();
  return session?.user?.role === "SUPER_ADMIN";
}

export async function GET() {
  if (!(await guard())) return NextResponse.json({ error: "권한이 없습니다." }, { status: 403 });
  return NextResponse.json(await getKpiSettings());
}

// PUT: { convWindowMin?, defaultCostRate?, shipCostMain?, shipCostMall? } — 넘어온 값만 저장
export async function PUT(req: Request) {
  if (!(await guard())) return NextResponse.json({ error: "권한이 없습니다." }, { status: 403 });
  try {
    const body = await req.json().catch(() => ({}));
    const saved = await saveKpiSettings(body && typeof body === "object" ? body : {});
    invalidateAdminKpi();
    return NextResponse.json({ ok: true, settings: saved });
  } catch (e) {
    if (e instanceof KpiSettingError) return NextResponse.json({ error: e.message }, { status: 400 });
    console.error("[admin/kpi/settings]", e);
    return NextResponse.json({ error: "저장하지 못했어요." }, { status: 500 });
  }
}
