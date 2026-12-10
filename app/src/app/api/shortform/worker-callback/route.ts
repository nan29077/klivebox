// 영상 작업 공간(AWS) 완료 알림 — 서명(작업별 토큰)이 맞을 때만 반영한다
import { NextRequest, NextResponse } from "next/server";
import { completeRender } from "@/lib/shortform/service";
import { markTranscribeFailed, markTranscribeStarted } from "@/lib/shortform/transcript";
import { verifyJobToken } from "@/lib/shortform/worker";

export const dynamic = "force-dynamic";
const isHttpUrl = (u: unknown) => typeof u === "string" && /^https:\/\//.test(u) && u.length < 2000;

export async function POST(req: NextRequest) {
  const b = await req.json().catch(() => null);
  const jobId = String(b?.jobId ?? "");
  if (!jobId || !verifyJobToken(jobId, String(b?.token ?? ""))) return NextResponse.json({ error: "서명이 올바르지 않아요." }, { status: 403 });
  try {
    if (b.task === "render") {
      const ok = !!b.ok && isHttpUrl(b.videoUrl);
      await completeRender({
        jobId,
        ok,
        videoUrl: ok ? b.videoUrl : undefined,
        coverUrl: isHttpUrl(b.coverUrl) ? b.coverUrl : undefined,
        durationSec: Number.isFinite(Number(b.durationSec)) ? Number(b.durationSec) : undefined,
        error: ok ? undefined : String(b.error ?? "영상 만들기에 실패했어요.").slice(0, 500),
      });
    } else if (b.task === "transcribe") {
      const transcriptId = String(b.transcriptId ?? "");
      if (!transcriptId) return NextResponse.json({ error: "정보가 부족해요." }, { status: 400 });
      if (b.ok && b.jobName) await markTranscribeStarted(transcriptId, String(b.jobName).slice(0, 190));
      else await markTranscribeFailed(transcriptId, String(b.error ?? "음성 변환을 시작하지 못했어요."));
    }
    return NextResponse.json({ ok: true });
  } catch (e) {
    console.error("[shortform] 작업 완료 처리 실패", (e as Error).message);
    return NextResponse.json({ error: "처리 실패" }, { status: 500 });
  }
}
