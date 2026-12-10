import { NextRequest, NextResponse } from "next/server";
import { auth } from "@/lib/auth";
import { getIzbeauSettings } from "@/lib/izbeau/settings";
import { saveSection } from "@/lib/izbeau/save";

export const dynamic = "force-dynamic";
const ID = /^[A-Za-z0-9_-]{6,40}$/;
const noStore = { "Cache-Control": "no-store" };

async function guard() {
  const session = await auth();
  return session?.user?.role === "SUPER_ADMIN";
}

// GET: 메인(브랜드 상품) 노출 상품 id 목록
export async function GET() {
  if (!(await guard())) return NextResponse.json({ error: "권한이 없습니다." }, { status: 403 });
  const { config } = await getIzbeauSettings();
  return NextResponse.json({ ids: config.catalog.featuredIds }, { headers: noStore });
}

// POST { productId, on } : 상품관리 목록의 '메인 노출' 버튼. 켜면 맨 뒤에 추가, 끄면 빼낸다.
// 다른 관리자가 동시에 바꿔 버전이 어긋나면 최신 값을 다시 읽어 한 번 더 시도한다.
export async function POST(request: NextRequest) {
  if (!(await guard())) return NextResponse.json({ error: "권한이 없습니다." }, { status: 403 });
  const body = await request.json().catch(() => null);
  const productId = typeof body?.productId === "string" ? body.productId : "";
  if (!ID.test(productId) || typeof body?.on !== "boolean")
    return NextResponse.json({ error: "상품과 노출 여부를 확인하세요." }, { status: 400 });
  for (let attempt = 0; attempt < 2; attempt++) {
    const { config, versions } = await getIzbeauSettings();
    const current = config.catalog.featuredIds;
    const next = body.on ? (current.includes(productId) ? current : [...current, productId]) : current.filter((id) => id !== productId);
    if (next.length > 200) return NextResponse.json({ error: "메인 노출 상품은 최대 200개입니다." }, { status: 400 });
    const result = await saveSection("catalog", { ...config.catalog, featuredIds: next }, versions.catalog);
    if (result.ok) return NextResponse.json({ ids: next }, { headers: noStore });
    if (result.status !== 409) return NextResponse.json({ error: result.error }, { status: result.status });
  }
  return NextResponse.json({ error: "다른 관리자가 먼저 수정했습니다. 새로고침 후 다시 시도하세요." }, { status: 409 });
}
