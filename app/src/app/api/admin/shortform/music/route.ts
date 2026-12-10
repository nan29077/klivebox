// 최고관리자 무료 배경음악 관리 — 셀러는 여기 등록된(사용 중) 음악만 숏폼에 쓸 수 있다.
import { NextRequest, NextResponse } from "next/server";
import { z } from "zod";
import { prisma } from "@/lib/prisma";
import { requireAdmin, shortformDemo, shortformErrorResponse, ShortformError } from "@/lib/shortform/server";
import { readOnlyGuard } from "@/lib/shortform/studio";

export const dynamic = "force-dynamic";

const urlSchema = z
  .string()
  .trim()
  .max(1000)
  .refine((u) => /^https:\/\//.test(u) || /^\/uploads\//.test(u) || /^\/shortform\//.test(u), "음악 파일 주소가 올바르지 않아요.");
const fields = {
  title: z.string().trim().min(1, "음악 제목을 입력해 주세요.").max(80),
  artist: z.string().trim().max(80).nullish(),
  mood: z.string().trim().max(40).nullish(),
  url: urlSchema,
  durationSec: z.number().positive().max(3600).nullish(),
  isActive: z.boolean().optional(),
  sortOrder: z.number().int().min(-100000).max(100000).optional(),
};
const createSchema = z.object(fields);
const patchSchema = z.object({ id: z.string().min(1), ...Object.fromEntries(Object.entries(fields).map(([k, v]) => [k, (v as z.ZodTypeAny).optional()])) });

export async function GET() {
  try {
    await requireAdmin();
    if (await shortformDemo()) return NextResponse.json({ demo: true, music: [] });
    const music = await prisma.shortFormMusic.findMany({ orderBy: [{ sortOrder: "asc" }, { createdAt: "desc" }] });
    return NextResponse.json({ demo: false, music });
  } catch (e) {
    return shortformErrorResponse(e);
  }
}

export async function POST(req: NextRequest) {
  try {
    await requireAdmin();
    readOnlyGuard(await shortformDemo());
    const p = createSchema.safeParse(await req.json().catch(() => null));
    if (!p.success) throw new ShortformError(p.error.issues[0]?.message ?? "입력값을 확인해 주세요.");
    const music = await prisma.shortFormMusic.create({ data: { ...p.data, artist: p.data.artist ?? null, mood: p.data.mood ?? null, durationSec: p.data.durationSec ?? null } });
    return NextResponse.json({ music });
  } catch (e) {
    return shortformErrorResponse(e);
  }
}

export async function PATCH(req: NextRequest) {
  try {
    await requireAdmin();
    readOnlyGuard(await shortformDemo());
    const p = patchSchema.safeParse(await req.json().catch(() => null));
    if (!p.success) throw new ShortformError(p.error.issues[0]?.message ?? "입력값을 확인해 주세요.");
    const { id, ...data } = p.data as { id: string } & Record<string, unknown>;
    const music = await prisma.shortFormMusic.update({ where: { id }, data }).catch(() => null);
    if (!music) throw new ShortformError("음악을 찾을 수 없어요.", 404);
    return NextResponse.json({ music });
  } catch (e) {
    return shortformErrorResponse(e);
  }
}

// 삭제: 이미 만든 숏폼 영상에는 영향 없음(영상에 합쳐져 있음). 편집 중인 숏폼은 음악 없음으로 처리된다.
export async function DELETE(req: NextRequest) {
  try {
    await requireAdmin();
    readOnlyGuard(await shortformDemo());
    const id = req.nextUrl.searchParams.get("id") ?? "";
    const r = await prisma.shortFormMusic.deleteMany({ where: { id } });
    if (!r.count) throw new ShortformError("음악을 찾을 수 없어요.", 404);
    return NextResponse.json({ ok: true });
  } catch (e) {
    return shortformErrorResponse(e);
  }
}
