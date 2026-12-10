// 숏폼 편집 내용(editSpec) — 편집기·서버·영상 작업 공간이 함께 쓰는 형식.
// 시간 단위는 모두 초. segments 는 원본 기준, texts/subtitles 는 완성 영상(타임라인) 기준.
import { z } from "zod";

export const SHORTFORM_LIMITS = {
  maxSegments: 10,
  maxTotalSec: 90,
  minTotalSec: 3,
  maxTexts: 10,
  maxSubtitleItems: 300,
  maxTextLength: 60,
  maxSubtitleLength: 80,
  maxTitle: 60,
  maxDescription: 500,
  maxProducts: 10,
  maxUploadBytes: 1024 * 1024 * 1024, // 1GB
} as const;

const hex = z.string().regex(/^#[0-9a-fA-F]{6}$/);
const unit = z.number().min(0).max(1);

export const segmentSchema = z
  .object({ start: z.number().min(0), end: z.number().min(0) })
  .refine((s) => s.end - s.start >= 0.5, "구간은 0.5초 이상이어야 해요.");

export const textItemSchema = z.object({
  id: z.string().min(1).max(40),
  text: z.string().trim().min(1).max(SHORTFORM_LIMITS.maxTextLength),
  start: z.number().min(0),
  end: z.number().min(0),
  x: unit, // 가운데 기준 위치(0~1)
  y: unit,
  size: z.number().min(24).max(140),
  color: hex,
  bg: hex.nullable(),
  bold: z.boolean(),
});

export const subtitleItemSchema = z.object({
  start: z.number().min(0),
  end: z.number().min(0),
  text: z.string().trim().min(1).max(SHORTFORM_LIMITS.maxSubtitleLength),
});

export const editSpecSchema = z.object({
  segments: z.array(segmentSchema).min(1).max(SHORTFORM_LIMITS.maxSegments),
  fit: z.enum(["cover", "contain"]),
  cropX: unit, // 가로 영상을 세로로 자를 때 보여 줄 가로 위치(0=왼쪽, 0.5=가운데, 1=오른쪽)
  texts: z.array(textItemSchema).max(SHORTFORM_LIMITS.maxTexts),
  subtitles: z.object({
    enabled: z.boolean(),
    size: z.number().min(28).max(90),
    color: hex,
    bg: hex.nullable(),
    position: z.enum(["bottom", "middle", "top"]),
    items: z.array(subtitleItemSchema).max(SHORTFORM_LIMITS.maxSubtitleItems),
  }),
  music: z
    .object({ id: z.string().min(1), volume: unit })
    .nullable(),
  sourceVolume: unit,
  coverAt: z.number().min(0), // 완성 영상 몇 초 장면을 표지로 쓸지
});

export type EditSpec = z.infer<typeof editSpecSchema>;
export type EditSegment = z.infer<typeof segmentSchema>;
export type EditTextItem = z.infer<typeof textItemSchema>;
export type SubtitleItem = z.infer<typeof subtitleItemSchema>;

export const defaultEditSpec = (sourceDuration: number | null): EditSpec => ({
  segments: [{ start: 0, end: Math.max(3, Math.min(SHORTFORM_LIMITS.maxTotalSec, sourceDuration ?? 30)) }],
  fit: "cover",
  cropX: 0.5,
  texts: [],
  subtitles: { enabled: false, size: 46, color: "#FFFFFF", bg: "#000000", position: "bottom", items: [] },
  music: null,
  sourceVolume: 1,
  coverAt: 0,
});

export const totalDuration = (segments: EditSegment[]) =>
  segments.reduce((sum, s) => sum + Math.max(0, s.end - s.start), 0);

/** 형식 검사 + 업무 규칙 검사. 문제가 있으면 한국어 메시지를 돌려준다. */
export function validateEditSpec(
  raw: unknown,
  sourceDuration: number | null,
): { ok: true; spec: EditSpec } | { ok: false; error: string } {
  const parsed = editSpecSchema.safeParse(raw);
  if (!parsed.success) {
    const first = parsed.error.issues[0];
    return { ok: false, error: first?.message && !/^Invalid|^Too|^Expected/.test(first.message) ? first.message : "편집 내용 형식이 올바르지 않아요." };
  }
  const spec = parsed.data;
  const total = totalDuration(spec.segments);
  if (total < SHORTFORM_LIMITS.minTotalSec) return { ok: false, error: `영상 길이는 ${SHORTFORM_LIMITS.minTotalSec}초 이상이어야 해요.` };
  if (total > SHORTFORM_LIMITS.maxTotalSec + 0.01) return { ok: false, error: `숏폼은 최대 ${SHORTFORM_LIMITS.maxTotalSec}초까지 만들 수 있어요. (지금 ${Math.ceil(total)}초)` };
  for (const s of spec.segments) {
    if (sourceDuration != null && s.end > sourceDuration + 0.5) return { ok: false, error: "원본 영상 길이를 넘는 구간이 있어요." };
  }
  for (const t of spec.texts) {
    if (t.end <= t.start) return { ok: false, error: "텍스트의 끝 시간은 시작 시간보다 뒤여야 해요." };
  }
  for (const it of spec.subtitles.items) {
    if (it.end <= it.start) return { ok: false, error: "자막의 끝 시간은 시작 시간보다 뒤여야 해요." };
  }
  if (spec.coverAt > total) spec.coverAt = 0;
  return { ok: true, spec };
}

export function parseEditSpec(json: string | null | undefined): EditSpec | null {
  if (!json) return null;
  try {
    const r = editSpecSchema.safeParse(JSON.parse(json));
    return r.success ? r.data : null;
  } catch {
    return null;
  }
}

/** 원본 구간 → 완성 영상 타임라인으로 옮긴 시각(초). 구간 밖이면 null. */
export function sourceToOutput(segments: EditSegment[], sourceSec: number): number | null {
  let acc = 0;
  for (const s of segments) {
    if (sourceSec >= s.start && sourceSec <= s.end) return acc + (sourceSec - s.start);
    acc += s.end - s.start;
  }
  return null;
}

/** 원본 자막(원본 시각 기준)을 고른 구간에 맞춰 완성 영상 시각으로 바꾼다. */
export function mapTranscriptToOutput(
  segments: EditSegment[],
  transcript: { start: number; end: number; text: string }[],
): SubtitleItem[] {
  const out: SubtitleItem[] = [];
  let acc = 0;
  for (const s of segments) {
    for (const t of transcript) {
      const a = Math.max(t.start, s.start),
        b = Math.min(t.end, s.end);
      if (b - a < 0.3) continue;
      out.push({
        start: +(acc + a - s.start).toFixed(2),
        end: +(acc + b - s.start).toFixed(2),
        text: t.text.slice(0, SHORTFORM_LIMITS.maxSubtitleLength),
      });
    }
    acc += s.end - s.start;
  }
  return out.slice(0, SHORTFORM_LIMITS.maxSubtitleItems);
}
