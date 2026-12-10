import { NextResponse } from "next/server";
import { auth } from "@/lib/auth";
import { prisma } from "@/lib/prisma";
import { GA4_ID_KEY, GSC_VERIFICATION_KEY, cleanGa4Id, cleanGscCode } from "@/lib/analytics/settings";

export const dynamic = "force-dynamic";

// 최고관리자 > 통계 > 외부 연동 저장. 빈 값으로 저장하면 연동이 꺼진다.
export async function POST(request: Request) {
  const session = await auth();
  if (!session || (session.user as any).role !== "SUPER_ADMIN") {
    return NextResponse.json({ error: "권한이 없습니다." }, { status: 403 });
  }
  const body = await request.json().catch(() => null);
  if (!body || typeof body !== "object") return NextResponse.json({ error: "잘못된 요청입니다." }, { status: 400 });

  const rawGa = typeof body.ga4Id === "string" ? body.ga4Id.trim() : "";
  const rawGsc = typeof body.gscCode === "string" ? body.gscCode.trim() : "";
  const ga4Id = cleanGa4Id(rawGa);
  const gscCode = cleanGscCode(rawGsc);
  if (rawGa && !ga4Id) return NextResponse.json({ error: "GA4 측정 ID 는 G- 로 시작하는 값이어야 합니다. (예: G-AB12CD34EF)" }, { status: 400 });
  if (rawGsc && !gscCode) return NextResponse.json({ error: "구글 서치콘솔 인증 코드 형식이 올바르지 않습니다. 메타태그를 통째로 붙여넣어도 됩니다." }, { status: 400 });

  for (const [key, value] of [[GA4_ID_KEY, ga4Id], [GSC_VERIFICATION_KEY, gscCode]] as const) {
    await prisma.setting.upsert({ where: { key }, update: { value }, create: { key, value } });
  }
  return NextResponse.json({ ok: true, ga4Id, gscCode });
}
