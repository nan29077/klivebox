import "server-only";
// 영상 작업 공간 호출 — 렌더(숏폼 만들기)와 음성 변환용 오디오 추출.
//   · lambda: AWS Lambda 를 비동기로 호출하고, 끝나면 /api/shortform/worker-callback 으로 결과가 온다.
//   · local : 개발 전용. 이 서버에서 ffmpeg 를 백그라운드로 돌리고 public/uploads 에 저장한다.
// 앱 서버는 무거운 영상 작업을 하지 않는다(로컬 모드 제외).
import { createHmac, randomBytes, timingSafeEqual } from "crypto";
import { spawn, execFile } from "child_process";
import { existsSync, mkdirSync, writeFileSync } from "fs";
import { join } from "path";
import { signedFetch } from "./aws";
import { callbackBase, callbackSecret, lambdaFunction, SF_BUCKET, SF_PREFIX, SF_REGION, sfPublicUrl, workerMode } from "./config";
import type { FfmpegPlan } from "./ffmpeg";

export type RenderResult = { jobId: string; ok: boolean; videoUrl?: string; coverUrl?: string; durationSec?: number; error?: string };
export type AudioResult = { jobId: string; ok: boolean; transcribeJobName?: string; error?: string };

export const newJobId = (kind: "r" | "t") => `${kind}${Date.now().toString(36)}${randomBytes(5).toString("hex")}`;

export function jobToken(jobId: string) {
  return createHmac("sha256", callbackSecret() || "shortform-dev").update("sfjob:" + jobId).digest("hex");
}
export function verifyJobToken(jobId: string, token: string) {
  const a = Buffer.from(jobToken(jobId));
  const b = Buffer.from(String(token || ""));
  return a.length === b.length && timingSafeEqual(a, b);
}

async function invokeLambda(payload: unknown) {
  const fn = lambdaFunction();
  const res = await signedFetch({
    service: "lambda",
    method: "POST",
    host: `lambda.${SF_REGION}.amazonaws.com`,
    path: `/2015-03-31/functions/${fn}/invocations`,
    headers: { "content-type": "application/json", "x-amz-invocation-type": "Event" },
    body: JSON.stringify(payload),
  });
  if (res.status !== 202 && !res.ok) {
    const t = await res.text().catch(() => "");
    throw new Error(`영상 작업 공간 호출 실패 (${res.status}) ${t.slice(0, 200)}`);
  }
}

// ── 로컬(개발) 작업자 ─────────────────────────────────────────────
function localFont() {
  const candidates = [
    process.env.SHORTFORM_FONT,
    "/usr/share/fonts/opentype/noto/NotoSansCJK-Bold.ttc",
    "/usr/share/fonts/truetype/nanum/NanumGothicBold.ttf",
    "C:/Windows/Fonts/malgunbd.ttf",
    "/System/Library/Fonts/AppleSDGothicNeo.ttc",
  ].filter(Boolean) as string[];
  return candidates.find((p) => existsSync(p)) ?? candidates[candidates.length - 1];
}
function run(cmd: string, args: string[]) {
  return new Promise<void>((resolve, reject) => {
    const p = spawn(cmd, args, { stdio: ["ignore", "ignore", "pipe"] });
    let err = "";
    p.stderr.on("data", (d) => (err += String(d)).length > 4000 && (err = err.slice(-4000)));
    p.on("error", reject);
    p.on("close", (code) => (code === 0 ? resolve() : reject(new Error(err.trim().split("\n").slice(-3).join(" ") || `ffmpeg 종료 코드 ${code}`))));
  });
}
function probeHasAudio(src: string) {
  return new Promise<boolean>((resolve) =>
    execFile("ffprobe", ["-v", "error", "-select_streams", "a", "-show_entries", "stream=index", "-of", "csv=p=0", src], (e, out) =>
      resolve(!e && String(out).trim().length > 0),
    ),
  );
}
function probeDuration(file: string) {
  return new Promise<number | undefined>((resolve) =>
    execFile("ffprobe", ["-v", "error", "-show_entries", "format=duration", "-of", "csv=p=0", file], (e, out) =>
      resolve(e ? undefined : Number(String(out).trim()) || undefined),
    ),
  );
}
function localPath(src: string) {
  // /uploads/... 같은 공개 경로는 로컬 파일로 바꿔 읽는다(개발 전용)
  if (src.startsWith("/")) return join(process.cwd(), "public", src);
  return src;
}
async function runPlanLocally(plan: FfmpegPlan, dir: string) {
  mkdirSync(dir, { recursive: true });
  for (const f of plan.files) writeFileSync(join(dir, f.name), f.content);
  const font = localFont();
  // 윈도우 드라이브 구분자는 필터 그래프와 drawtext 옵션에서 각각 이스케이프한다.
  const filterPath = (path: string) => process.platform === "win32"
    ? path.replaceAll("\\", "/").replace(/^([A-Za-z]):/, "$1\\\\:")
    : path;
  for (const c of plan.commands) {
    await run("ffmpeg", c.args.map((a, i) => c.args[i - 1] === "-filter_complex"
      ? a.replaceAll("{TMP}", filterPath(dir)).replaceAll("{FONT}", filterPath(font))
      : a.replaceAll("{TMP}", dir).replaceAll("{FONT}", font)));
  }
}

// ── 공개 함수 ───────────────────────────────────────────────────
export async function dispatchRender(opts: {
  jobId: string;
  shortFormId: string;
  plans: { withAudio: FfmpegPlan; silent: FfmpegPlan };
  sourceUrl: string;
  onLocalDone: (r: RenderResult) => Promise<void>;
}): Promise<void> {
  const mode = workerMode();
  if (mode === "none") throw new Error("영상 작업 공간이 아직 설정되지 않았어요. (관리자 설정 필요)");
  if (mode === "lambda") {
    await invokeLambda({
      task: "render",
      jobId: opts.jobId,
      token: jobToken(opts.jobId),
      callbackUrl: `${callbackBase()}/api/shortform/worker-callback`,
      sourceUrl: opts.sourceUrl,
      plans: opts.plans,
      output: { bucket: SF_BUCKET(), prefix: `${SF_PREFIX()}/sf/${opts.shortFormId}/${opts.jobId}`, publicBase: sfPublicUrl("").replace(/\/$/, "") },
    });
    return;
  }
  // 로컬: 응답을 기다리지 않고 백그라운드에서 처리
  const rel = `/uploads/shortform/${opts.shortFormId}/${opts.jobId}`;
  const dir = join(process.cwd(), "public", rel);
  void (async () => {
    try {
      const hasAudio = await probeHasAudio(localPath(opts.sourceUrl));
      const plan = hasAudio ? opts.plans.withAudio : opts.plans.silent;
      const localized: FfmpegPlan = {
        ...plan,
        commands: plan.commands.map((c) => ({ args: c.args.map((a) => (a.startsWith("/uploads/") || a.startsWith("/mall/") ? localPath(a) : a)) })),
      };
      await runPlanLocally(localized, dir);
      const durationSec = await probeDuration(join(dir, plan.outputs.video));
      await opts.onLocalDone({ jobId: opts.jobId, ok: true, videoUrl: `${rel}/${plan.outputs.video}`, coverUrl: `${rel}/${plan.outputs.cover}`, durationSec });
    } catch (e) {
      await opts.onLocalDone({ jobId: opts.jobId, ok: false, error: (e as Error).message.slice(0, 500) }).catch(() => {});
    }
  })();
}

/** 음성 변환: 작업자가 오디오를 뽑아 AWS Transcribe 작업을 시작하고 작업 이름을 알려 준다. */
export async function dispatchTranscribe(opts: { jobId: string; transcriptId: string; sourceUrl: string; plan: FfmpegPlan }) {
  if (workerMode() !== "lambda") throw new Error("음성 변환 작업 공간이 설정되지 않았어요.");
  await invokeLambda({
    task: "transcribe",
    jobId: opts.jobId,
    transcriptId: opts.transcriptId,
    token: jobToken(opts.jobId),
    callbackUrl: `${callbackBase()}/api/shortform/worker-callback`,
    sourceUrl: opts.sourceUrl,
    plan: opts.plan,
    output: { bucket: SF_BUCKET(), prefix: `${SF_PREFIX()}/transcripts/${opts.transcriptId}` },
    transcribe: { languageCode: "ko-KR", jobName: `sf-${opts.transcriptId}-${opts.jobId}`.slice(0, 190) },
  });
}
