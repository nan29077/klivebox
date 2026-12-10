// 음성 → 자막(원본 기준). GET 상태 확인 · POST 변환 시작
import { NextRequest, NextResponse } from "next/server";
import { resolveSource } from "@/lib/shortform/service";
import { shortformDemo, shortformErrorResponse, ShortformError } from "@/lib/shortform/server";
import { readOnlyGuard, studioOwner } from "@/lib/shortform/studio";
import { getTranscript, startTranscript } from "@/lib/shortform/transcript";

export const dynamic = "force-dynamic";

function parse(req: NextRequest, body?: any) {
  const sp = new URL(req.url).searchParams;
  const type = (body?.sourceType ?? sp.get("sourceType")) as string;
  const id = String(body?.sourceId ?? sp.get("sourceId") ?? "");
  if ((type !== "VOD" && type !== "UPLOAD") || !id) throw new ShortformError("영상 정보가 올바르지 않아요.");
  return { type: type as "VOD" | "UPLOAD", id };
}

export async function GET(req: NextRequest) {
  try {
    const owner = await studioOwner(req);
    readOnlyGuard(await shortformDemo());
    const s = parse(req);
    await resolveSource(owner, s);
    return NextResponse.json(await getTranscript(s.type, s.id));
  } catch (e) {
    return shortformErrorResponse(e);
  }
}

export async function POST(req: NextRequest) {
  try {
    const owner = await studioOwner(req);
    readOnlyGuard(await shortformDemo());
    const b = await req.json().catch(() => ({}));
    const s = parse(req, b);
    const src = await resolveSource(owner, s);
    return NextResponse.json(await startTranscript({ sourceType: s.type, sourceId: s.id, sourceUrl: src.sourceUrl, durationSec: src.duration }));
  } catch (e) {
    return shortformErrorResponse(e);
  }
}
