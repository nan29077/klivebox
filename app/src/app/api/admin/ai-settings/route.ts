import { NextRequest, NextResponse } from "next/server";
import { auth } from "@/lib/auth";
import {
  getOpenAiConfig,
  getOpenAiSettingsMasked,
  saveOpenAiApiKey,
  saveOpenAiModel,
  deleteOpenAiApiKey,
  testOpenAiApiKey,
  isPlausibleOpenAiKey,
} from "@/lib/openaiSettings";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

async function requireSuperAdmin() {
  const session = await auth();
  return session?.user?.role === "SUPER_ADMIN";
}

// GET: 현재 GPT 키 설정 (키는 마스킹) — 최고관리자 전용
export async function GET() {
  if (!(await requireSuperAdmin())) return NextResponse.json({ error: "권한이 없습니다." }, { status: 403 });
  return NextResponse.json(await getOpenAiSettingsMasked());
}

// PUT: { apiKey?, model? } — 키는 입력된 경우에만 교체
export async function PUT(req: NextRequest) {
  if (!(await requireSuperAdmin())) return NextResponse.json({ error: "권한이 없습니다." }, { status: 403 });
  try {
    const body = await req.json().catch(() => ({}));
    let changed = false;

    if (typeof body.apiKey === "string" && body.apiKey.trim()) {
      const key = body.apiKey.trim();
      if (!isPlausibleOpenAiKey(key)) {
        return NextResponse.json({ error: "OpenAI API 키 형식이 아닙니다. sk- 로 시작하는 키를 입력해 주세요." }, { status: 400 });
      }
      await saveOpenAiApiKey(key);
      changed = true;
    }

    if (typeof body.model === "string") {
      const model = body.model.trim();
      if (model.length > 100 || /\s/.test(model)) {
        return NextResponse.json({ error: "모델명이 올바르지 않습니다." }, { status: 400 });
      }
      await saveOpenAiModel(model);
      changed = true;
    }

    if (!changed) return NextResponse.json({ error: "저장할 항목이 없습니다." }, { status: 400 });
    return NextResponse.json({ success: true, ...(await getOpenAiSettingsMasked()) });
  } catch (e: any) {
    console.error("[ai-settings PUT]", e?.message || e);
    return NextResponse.json({ error: "저장 중 오류가 발생했습니다." }, { status: 500 });
  }
}

// POST: 연결 테스트 — { apiKey? } 입력 키가 있으면 그 키로, 없으면 저장된 키로
export async function POST(req: NextRequest) {
  if (!(await requireSuperAdmin())) return NextResponse.json({ error: "권한이 없습니다." }, { status: 403 });
  try {
    const body = await req.json().catch(() => ({}));
    const cfg = await getOpenAiConfig();
    const inputKey = typeof body.apiKey === "string" ? body.apiKey.trim() : "";
    const key = inputKey || cfg.apiKey;
    if (!key) return NextResponse.json({ ok: false, message: "테스트할 API 키가 없습니다." }, { status: 400 });
    const model = typeof body.model === "string" && body.model.trim() ? body.model.trim() : cfg.model;
    const r = await testOpenAiApiKey(key, model);
    return NextResponse.json(r, { status: r.ok ? 200 : 400 });
  } catch (e: any) {
    console.error("[ai-settings POST]", e?.message || e);
    return NextResponse.json({ ok: false, message: "테스트 중 오류가 발생했습니다." }, { status: 500 });
  }
}

// DELETE: 저장된 키 삭제 (환경변수 키가 있으면 그쪽으로 폴백)
export async function DELETE() {
  if (!(await requireSuperAdmin())) return NextResponse.json({ error: "권한이 없습니다." }, { status: 403 });
  try {
    await deleteOpenAiApiKey();
    return NextResponse.json({ success: true, ...(await getOpenAiSettingsMasked()) });
  } catch (e: any) {
    console.error("[ai-settings DELETE]", e?.message || e);
    return NextResponse.json({ error: "삭제 중 오류가 발생했습니다." }, { status: 500 });
  }
}
