// 숏폼 영상 만들기(렌더) 요청 — 영상 작업 공간에서 처리하고 끝나면 상태가 READY/FAILED 로 바뀐다
import { NextRequest, NextResponse } from "next/server";
import { requestRender } from "@/lib/shortform/service";
import { shortformDemo, shortformErrorResponse } from "@/lib/shortform/server";
import { readOnlyGuard, studioOwner } from "@/lib/shortform/studio";

export const dynamic = "force-dynamic";

export async function POST(req: NextRequest, { params }: { params: { id: string } }) {
  try {
    const owner = await studioOwner(req);
    readOnlyGuard(await shortformDemo());
    const r = await requestRender(params.id, owner);
    return NextResponse.json({ ok: true, jobId: r.jobId }, { status: 202 });
  } catch (e) {
    return shortformErrorResponse(e);
  }
}
