import "server-only";
// 음성 → 글자(자막·AI 하이라이트용). VOD/업로드 영상마다 한 번 만들고 저장해 둔다.
import { prisma } from "@/lib/prisma";
import { presignS3Get, signedFetch } from "./aws";
import { callbackBase, SF_BUCKET, SF_REGION, transcribeMode, workerMode } from "./config";
import { buildAudioExtractPlan } from "./ffmpeg";
import { dispatchTranscribe, newJobId } from "./worker";

export type TranscriptSegment = { start: number; end: number; text: string };
export type TranscriptView = { status: "NONE" | "PENDING" | "PROCESSING" | "READY" | "FAILED" | "OFF"; segments: TranscriptSegment[]; error: string | null };

const parseSegs = (s: string | null): TranscriptSegment[] => {
  try {
    const v = s ? JSON.parse(s) : [];
    return Array.isArray(v) ? v : [];
  } catch {
    return [];
  }
};

/** AWS Transcribe 결과(JSON) → 짧은 문장 단위 자막 조각 */
export function parseAwsTranscript(json: any): TranscriptSegment[] {
  const items: any[] = json?.results?.items ?? [];
  const out: TranscriptSegment[] = [];
  let cur: { start: number; end: number; words: string[] } | null = null;
  const flush = () => {
    if (cur && cur.words.length) out.push({ start: +cur.start.toFixed(2), end: +cur.end.toFixed(2), text: cur.words.join(" ").replace(/\s+([.,?!])/g, "$1").trim() });
    cur = null;
  };
  for (const it of items) {
    const word = it?.alternatives?.[0]?.content ?? "";
    if (it.type === "punctuation") {
      if (cur) {
        cur.words.push(word);
        if (/[.?!]/.test(word)) flush();
      }
      continue;
    }
    const s = Number(it.start_time),
      e = Number(it.end_time);
    if (!Number.isFinite(s) || !Number.isFinite(e)) continue;
    if (cur && (s - cur.end > 0.8 || e - cur.start > 6 || cur.words.join(" ").length > 28)) flush();
    if (!cur) cur = { start: s, end: e, words: [] };
    cur.words.push(word);
    cur.end = e;
  }
  flush();
  return out;
}

/** 개발용 가짜 자막(실제 음성 변환 없이 화면·흐름 점검) */
function fakeTranscript(durationSec: number): TranscriptSegment[] {
  const lines = ["안녕하세요 오늘 라이브 시작할게요", "오늘 소개할 상품은 정말 인기 많은 제품이에요", "지금 라이브 특가로 할인 중이에요", "선착순 한정 수량이니까 서둘러 주세요", "구매는 아래 상품 버튼을 눌러 주세요", "무료배송까지 되니까 지금이 기회예요"];
  const out: TranscriptSegment[] = [];
  for (let t = 2, k = 0; t + 3 < Math.max(10, durationSec); t += 9, k++) out.push({ start: t, end: t + 3.5, text: lines[k % lines.length] });
  return out;
}

export async function getTranscript(sourceType: "VOD" | "UPLOAD", sourceId: string): Promise<TranscriptView> {
  if (transcribeMode() === "off") {
    const row = await prisma.mediaTranscript.findUnique({ where: { sourceType_sourceId: { sourceType, sourceId } } });
    if (!row || row.status !== "READY") return { status: "OFF", segments: [], error: "음성 변환이 아직 설정되지 않았어요." };
  }
  let row = await prisma.mediaTranscript.findUnique({ where: { sourceType_sourceId: { sourceType, sourceId } } });
  if (!row) return { status: "NONE", segments: [], error: null };
  if (row.status === "PROCESSING" && row.jobName) row = (await refreshAwsJob(row.id, row.jobName)) ?? row;
  return { status: row.status as TranscriptView["status"], segments: parseSegs(row.segments), error: row.error };
}

export async function startTranscript(opts: { sourceType: "VOD" | "UPLOAD"; sourceId: string; sourceUrl: string; durationSec: number | null }): Promise<TranscriptView> {
  const mode = transcribeMode();
  if (mode === "off") return { status: "OFF", segments: [], error: "음성 변환이 아직 설정되지 않았어요." };
  const key = { sourceType_sourceId: { sourceType: opts.sourceType, sourceId: opts.sourceId } };
  const existing = await prisma.mediaTranscript.findUnique({ where: key });
  if (existing && (existing.status === "READY" || existing.status === "PROCESSING" || existing.status === "PENDING")) return getTranscript(opts.sourceType, opts.sourceId);
  const row = existing
    ? await prisma.mediaTranscript.update({ where: { id: existing.id }, data: { status: "PENDING", error: null, segments: null, jobName: null } })
    : await prisma.mediaTranscript.create({ data: { sourceType: opts.sourceType, sourceId: opts.sourceId, status: "PENDING" } });
  if (mode === "fake") {
    await prisma.mediaTranscript.update({ where: { id: row.id }, data: { status: "READY", segments: JSON.stringify(fakeTranscript(opts.durationSec ?? 120)) } });
    return getTranscript(opts.sourceType, opts.sourceId);
  }
  try {
    const src = opts.sourceUrl.startsWith("/") && workerMode() === "lambda" ? callbackBase() + opts.sourceUrl : opts.sourceUrl;
    await dispatchTranscribe({ jobId: newJobId("t"), transcriptId: row.id, sourceUrl: src, plan: buildAudioExtractPlan(src) });
    await prisma.mediaTranscript.update({ where: { id: row.id }, data: { status: "PROCESSING" } });
  } catch (e) {
    await prisma.mediaTranscript.update({ where: { id: row.id }, data: { status: "FAILED", error: (e as Error).message.slice(0, 500) } });
  }
  return getTranscript(opts.sourceType, opts.sourceId);
}

/** 작업자가 Transcribe 작업을 시작했다고 알려 오면 작업 이름을 저장한다. */
export async function markTranscribeStarted(transcriptId: string, jobName: string) {
  await prisma.mediaTranscript.update({ where: { id: transcriptId }, data: { status: "PROCESSING", jobName } });
}
export async function markTranscribeFailed(transcriptId: string, error: string) {
  await prisma.mediaTranscript.update({ where: { id: transcriptId }, data: { status: "FAILED", error: error.slice(0, 500) } });
}

async function refreshAwsJob(id: string, jobName: string) {
  try {
    const res = await signedFetch({
      service: "transcribe",
      method: "POST",
      host: `transcribe.${SF_REGION}.amazonaws.com`,
      path: "/",
      headers: { "content-type": "application/x-amz-json-1.1", "x-amz-target": "Transcribe.GetTranscriptionJob" },
      body: JSON.stringify({ TranscriptionJobName: jobName }),
    });
    if (!res.ok) return null;
    const job = (await res.json())?.TranscriptionJob;
    const status = job?.TranscriptionJobStatus;
    if (status === "FAILED") return prisma.mediaTranscript.update({ where: { id }, data: { status: "FAILED", error: String(job?.FailureReason ?? "음성 변환 실패").slice(0, 500) } });
    if (status !== "COMPLETED") return null;
    // 결과는 우리 버킷에 저장되도록 작업자가 지정한다 → 1회용 주소로 읽는다
    const uri: string = job?.Transcript?.TranscriptFileUri ?? "";
    let url = uri;
    const m = uri.match(/amazonaws\.com\/([^/]+)\/(.+)$/);
    if (m && SF_BUCKET() && m[1] === SF_BUCKET()) url = await presignS3Get(m[1], decodeURIComponent(m[2]));
    const data = await (await fetch(url, { cache: "no-store" })).json();
    return prisma.mediaTranscript.update({ where: { id }, data: { status: "READY", segments: JSON.stringify(parseAwsTranscript(data)) } });
  } catch (e) {
    console.error("[shortform] 음성 변환 결과 확인 실패", (e as Error).message);
    return null;
  }
}
