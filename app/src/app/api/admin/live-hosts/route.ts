// 최고관리자 › 파트너·에이전시 라이브 채널 동시 방송 수 (2026-12-08, K 라이브 박스)
// GET → { ready, defaultMax, limits: [{ hostType, hostId, maxConcurrent }] }
// PATCH { hostType, hostId, maxConcurrent }
import { NextRequest, NextResponse } from "next/server";
import { auth } from "@/lib/auth";
import { DEFAULT_MAX_CONCURRENT, isHostType, listHostLimits, liveChannelReady, LiveChannelError, MAX_CONCURRENT_LIMIT, setHostMaxConcurrent } from "@/lib/liveChannel";

export const dynamic = "force-dynamic";

async function requireAdmin() {
  const session = await auth();
  return session?.user?.role === "SUPER_ADMIN" ? session.user.id : null;
}

export async function GET() {
  if (!(await requireAdmin())) return NextResponse.json({ error: "권한이 없습니다." }, { status: 403 });
  const ready = await liveChannelReady();
  return NextResponse.json({ ready, defaultMax: DEFAULT_MAX_CONCURRENT, maxLimit: MAX_CONCURRENT_LIMIT, limits: ready ? await listHostLimits() : [] });
}

export async function PATCH(req: NextRequest) {
  const adminId = await requireAdmin();
  if (!adminId) return NextResponse.json({ error: "권한이 없습니다." }, { status: 403 });
  const body = await req.json().catch(() => ({}));
  if (!isHostType(body?.hostType) || typeof body?.hostId !== "string" || !body.hostId) return NextResponse.json({ error: "대상을 알 수 없어요." }, { status: 400 });
  try {
    const settings = await setHostMaxConcurrent(body.hostType, body.hostId, body.maxConcurrent, adminId);
    return NextResponse.json({ ok: true, settings });
  } catch (e) {
    if (e instanceof LiveChannelError) return NextResponse.json({ error: e.message }, { status: e.status });
    console.error("[admin/live-hosts]", e);
    return NextResponse.json({ error: "저장하지 못했어요." }, { status: 500 });
  }
}
