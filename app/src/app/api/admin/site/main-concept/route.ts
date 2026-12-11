import { NextRequest, NextResponse } from "next/server";
import { saveMainConcept } from "@/lib/klivebox/saveMainConcept";

export async function PUT(request: NextRequest) {
  const result = await saveMainConcept(await request.json().catch(() => null));
  if (result.status !== 200) return NextResponse.json({ error: result.error }, { status: result.status });
  return NextResponse.json({ ok: true });
}
