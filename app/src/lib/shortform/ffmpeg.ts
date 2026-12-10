// 편집 내용(editSpec) → ffmpeg 실행 계획.
// 영상 작업 공간(AWS 작업자 또는 개발용 로컬 작업자)은 이 계획을 그대로 실행만 한다.
// 자리표시자: {TMP} = 작업 폴더, {FONT} = 한글 글꼴 파일 경로.
// 원본에 소리가 없을 수도 있어서 소리 있는 계획/없는 계획 두 벌을 만들고, 작업자가 원본을 확인해 고른다.
import type { EditSpec, EditTextItem, SubtitleItem } from "./types";
import { totalDuration } from "./types";

export const OUTPUT_W = 1080;
export const OUTPUT_H = 1920;

export type FfmpegPlan = {
  commands: { args: string[] }[];
  files: { name: string; content: string }[];
  outputs: { video: string; cover: string };
  durationSec: number;
};

const num = (v: number) => (Math.round(v * 1000) / 1000).toString();
const color = (hex: string, alpha = 1) => `0x${hex.replace("#", "")}${alpha < 1 ? "@" + alpha : ""}`;

/** 한 줄이 너무 길지 않게 줄바꿈(한글 기준 글자 수). drawtext 는 자동 줄바꿈이 없다. */
export function wrapText(text: string, maxChars: number): string {
  // 영상 글꼴에 없는 이모지는 네모로 보이므로 뺀다.
  const clean = text.replace(/[\p{Extended_Pictographic}\u{FE0F}\u{200D}]/gu, "");
  const words = clean.replace(/\s+/g, " ").trim().split(" ");
  const lines: string[] = [];
  let line = "";
  for (const w of words) {
    if (!line) line = w;
    else if ((line + " " + w).length <= maxChars) line += " " + w;
    else {
      lines.push(line);
      line = w;
    }
    while (line.length > maxChars) {
      lines.push(line.slice(0, maxChars));
      line = line.slice(maxChars);
    }
  }
  if (line) lines.push(line);
  return lines.slice(0, 3).join("\n");
}

function drawText(
  file: string,
  o: { size: number; color: string; bg: string | null; x: number; y: number; start: number; end: number; bold?: boolean },
) {
  const parts = [
    `fontfile={FONT}`,
    `textfile={TMP}/${file}`,
    `fontsize=${Math.round(o.size)}`,
    `fontcolor=${color(o.color)}`,
    `line_spacing=10`,
    `expansion=none`,
    `x=w*${num(o.x)}-text_w/2`,
    `y=h*${num(o.y)}-text_h/2`,
    `enable='between(t\\,${num(o.start)}\\,${num(o.end)})'`,
  ];
  if (o.bg) parts.push(`box=1`, `boxcolor=${color(o.bg, 0.6)}`, `boxborderw=18`);
  else parts.push(`borderw=${o.bold ? 4 : 3}`, `bordercolor=0x000000@0.7`);
  return "drawtext=" + parts.join(":");
}

const SUB_Y = { bottom: 0.8, middle: 0.5, top: 0.18 } as const;

export function buildFfmpegPlan(opts: {
  spec: EditSpec;
  sourceUrl: string;
  musicUrl: string | null;
  hasAudio: boolean;
}): FfmpegPlan {
  const { spec, sourceUrl, musicUrl, hasAudio } = opts;
  const total = totalDuration(spec.segments);
  const args: string[] = ["-y", "-hide_banner", "-loglevel", "error"];
  const files: FfmpegPlan["files"] = [];

  spec.segments.forEach((s) => {
    args.push("-ss", num(s.start), "-t", num(s.end - s.start), "-i", sourceUrl);
  });
  const n = spec.segments.length;
  let idx = n;
  let musicIdx = -1;
  if (musicUrl && spec.music) {
    args.push("-stream_loop", "-1", "-i", musicUrl);
    musicIdx = idx++;
  }
  let silentIdx = -1;
  if (!hasAudio) {
    args.push("-f", "lavfi", "-t", num(total), "-i", "anullsrc=channel_layout=stereo:sample_rate=48000");
    silentIdx = idx++;
  }

  const W = OUTPUT_W,
    H = OUTPUT_H;
  const videoFit =
    spec.fit === "cover"
      ? `scale=${W}:${H}:force_original_aspect_ratio=increase,crop=${W}:${H}:(in_w-${W})*${num(spec.cropX)}:(in_h-${H})/2`
      : `scale=${W}:${H}:force_original_aspect_ratio=decrease,pad=${W}:${H}:(ow-iw)/2:(oh-ih)/2:color=black`;

  const chains: string[] = [];
  const concatIn: string[] = [];
  for (let i = 0; i < n; i++) {
    chains.push(`[${i}:v]${videoFit},fps=30,format=yuv420p,setsar=1,setpts=PTS-STARTPTS[v${i}]`);
    if (hasAudio) {
      chains.push(`[${i}:a]aresample=48000,aformat=channel_layouts=stereo,asetpts=PTS-STARTPTS[a${i}]`);
      concatIn.push(`[v${i}][a${i}]`);
    } else concatIn.push(`[v${i}]`);
  }
  chains.push(`${concatIn.join("")}concat=n=${n}:v=1:a=${hasAudio ? 1 : 0}[vc]${hasAudio ? "[ac]" : ""}`);

  // 텍스트·자막
  const overlays: string[] = [];
  spec.texts.forEach((t: EditTextItem, k) => {
    const name = `text_${k}.txt`;
    files.push({ name, content: wrapText(t.text, 14) });
    overlays.push(
      drawText(name, { size: t.size, color: t.color, bg: t.bg, x: t.x, y: t.y, start: t.start, end: t.end, bold: t.bold }),
    );
  });
  if (spec.subtitles.enabled) {
    const st = spec.subtitles;
    st.items.forEach((it: SubtitleItem, k) => {
      if (it.start >= total) return;
      const name = `sub_${k}.txt`;
      files.push({ name, content: wrapText(it.text, 16) });
      overlays.push(
        drawText(name, { size: st.size, color: st.color, bg: st.bg, x: 0.5, y: SUB_Y[st.position], start: it.start, end: Math.min(it.end, total) }),
      );
    });
  }
  chains.push(`[vc]${overlays.length ? overlays.join(",") : "null"}[vout]`);

  // 소리: 원본 크기 조절 + 배경음악 섞기
  const srcAudio = hasAudio ? "[ac]" : `[${silentIdx}:a]`;
  chains.push(`${srcAudio}volume=${num(hasAudio ? spec.sourceVolume : 0)}[as]`);
  if (musicIdx >= 0 && spec.music) {
    chains.push(
      `[${musicIdx}:a]aresample=48000,aformat=channel_layouts=stereo,volume=${num(spec.music.volume)},atrim=0:${num(total)},asetpts=PTS-STARTPTS[am]`,
    );
    chains.push(`[as][am]amix=inputs=2:duration=first:dropout_transition=0:normalize=0[aout]`);
  } else chains.push(`[as]anull[aout]`);

  args.push(
    "-filter_complex",
    chains.join(";"),
    "-map",
    "[vout]",
    "-map",
    "[aout]",
    "-c:v",
    "libx264",
    "-preset",
    "veryfast",
    "-crf",
    "23",
    "-pix_fmt",
    "yuv420p",
    "-c:a",
    "aac",
    "-b:a",
    "128k",
    "-movflags",
    "+faststart",
    "-t",
    num(total),
    "{TMP}/video.mp4",
  );

  const coverAt = Math.min(Math.max(0, spec.coverAt), Math.max(0, total - 0.1));
  const coverArgs = ["-y", "-hide_banner", "-loglevel", "error", "-ss", num(coverAt), "-i", "{TMP}/video.mp4", "-frames:v", "1", "-q:v", "3", "{TMP}/cover.jpg"];

  return {
    commands: [{ args }, { args: coverArgs }],
    files,
    outputs: { video: "video.mp4", cover: "cover.jpg" },
    durationSec: +total.toFixed(2),
  };
}

/** 음성 변환용 오디오 추출 계획(원본 → 16kHz 모노 m4a). */
export function buildAudioExtractPlan(sourceUrl: string): FfmpegPlan {
  return {
    commands: [
      {
        args: ["-y", "-hide_banner", "-loglevel", "error", "-i", sourceUrl, "-vn", "-ac", "1", "-ar", "16000", "-c:a", "aac", "-b:a", "48k", "{TMP}/audio.m4a"],
      },
    ],
    files: [],
    outputs: { video: "audio.m4a", cover: "" },
    durationSec: 0,
  };
}
