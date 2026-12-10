// 숏폼 영상 작업 공간 (AWS Lambda, Node.js 20) — 앱 서버와 분리되어 ffmpeg 작업만 한다.
//  · render     : 앱이 보낸 ffmpeg 계획을 실행 → S3 에 영상·표지 저장 → 앱에 완료 알림
//  · transcribe : 원본에서 오디오 추출 → S3 저장 → AWS Transcribe 작업 시작 → 앱에 작업 이름 알림
// 필요: ffmpeg/ffprobe 레이어(/opt/bin), 한글 글꼴(FONT_PATH, 기본 ./fonts/NotoSansKR-Bold.otf), 메모리 3008MB 이상, 제한 시간 900초
import { spawn } from "node:child_process";
import { mkdtemp, writeFile, readFile, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { S3Client, PutObjectCommand } from "@aws-sdk/client-s3";
import { TranscribeClient, StartTranscriptionJobCommand } from "@aws-sdk/client-transcribe";

const FFMPEG = process.env.FFMPEG_PATH || "/opt/bin/ffmpeg";
const FFPROBE = process.env.FFPROBE_PATH || "/opt/bin/ffprobe";
const FONT = process.env.FONT_PATH || new URL("./fonts/NotoSansKR-Bold.otf", import.meta.url).pathname;
const s3 = new S3Client({});
const transcribe = new TranscribeClient({});

function run(cmd, args) {
  return new Promise((resolve, reject) => {
    const p = spawn(cmd, args, { stdio: ["ignore", "pipe", "pipe"] });
    let out = "", err = "";
    p.stdout.on("data", (d) => (out += d));
    p.stderr.on("data", (d) => (err = (err + d).slice(-4000)));
    p.on("error", reject);
    p.on("close", (code) => (code === 0 ? resolve(out) : reject(new Error(err.trim().split("\n").slice(-3).join(" ") || `exit ${code}`))));
  });
}
const hasAudio = async (src) => (await run(FFPROBE, ["-v", "error", "-select_streams", "a", "-show_entries", "stream=index", "-of", "csv=p=0", src]).catch(() => "")).trim().length > 0;
const duration = async (file) => Number((await run(FFPROBE, ["-v", "error", "-show_entries", "format=duration", "-of", "csv=p=0", file]).catch(() => "")).trim()) || undefined;

async function callback(url, body) {
  for (let i = 0; i < 3; i++) {
    try {
      const r = await fetch(url, { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify(body) });
      if (r.ok) return;
    } catch {}
    await new Promise((r) => setTimeout(r, 1500 * (i + 1)));
  }
}

async function runPlan(plan, dir) {
  for (const f of plan.files || []) await writeFile(join(dir, f.name), f.content, "utf8");
  for (const c of plan.commands) await run(FFMPEG, c.args.map((a) => a.replaceAll("{TMP}", dir).replaceAll("{FONT}", FONT)));
}

async function put(bucket, key, file, type) {
  await s3.send(new PutObjectCommand({ Bucket: bucket, Key: key, Body: await readFile(file), ContentType: type, CacheControl: "public, max-age=31536000, immutable" }));
}

export const handler = async (event) => {
  const dir = await mkdtemp(join(tmpdir(), "sf-"));
  const base = { jobId: event.jobId, token: event.token, task: event.task };
  try {
    if (event.task === "render") {
      const plan = (await hasAudio(event.sourceUrl)) ? event.plans.withAudio : event.plans.silent;
      await runPlan(plan, dir);
      const { bucket, prefix, publicBase } = event.output;
      const videoKey = `${prefix}/${plan.outputs.video}`;
      const coverKey = `${prefix}/${plan.outputs.cover}`;
      await put(bucket, videoKey, join(dir, plan.outputs.video), "video/mp4");
      await put(bucket, coverKey, join(dir, plan.outputs.cover), "image/jpeg");
      await callback(event.callbackUrl, { ...base, ok: true, videoUrl: `${publicBase}/${videoKey}`, coverUrl: `${publicBase}/${coverKey}`, durationSec: await duration(join(dir, plan.outputs.video)) });
    } else if (event.task === "transcribe") {
      await runPlan(event.plan, dir);
      const { bucket, prefix } = event.output;
      const audioKey = `${prefix}/audio.m4a`;
      await put(bucket, audioKey, join(dir, "audio.m4a"), "audio/mp4");
      const jobName = event.transcribe.jobName.replace(/[^0-9a-zA-Z._-]/g, "-");
      await transcribe.send(new StartTranscriptionJobCommand({
        TranscriptionJobName: jobName,
        LanguageCode: event.transcribe.languageCode || "ko-KR",
        MediaFormat: "mp4",
        Media: { MediaFileUri: `s3://${bucket}/${audioKey}` },
        OutputBucketName: bucket,
        OutputKey: `${prefix}/${jobName}.json`,
      }));
      await callback(event.callbackUrl, { ...base, ok: true, transcriptId: event.transcriptId, jobName });
    }
  } catch (e) {
    await callback(event.callbackUrl, { ...base, ok: false, transcriptId: event.transcriptId, error: String(e?.message || e).slice(0, 500) });
  } finally {
    await rm(dir, { recursive: true, force: true }).catch(() => {});
  }
};
