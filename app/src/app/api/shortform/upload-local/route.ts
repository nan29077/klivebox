// 개발 전용: 원본 영상을 이 서버(public/uploads)에 저장. 운영(production)에서는 동작하지 않는다.
import { NextRequest, NextResponse } from "next/server";
import { createWriteStream, mkdirSync } from "fs";
import { dirname, join } from "path";
import { Readable } from "stream";
import { pipeline } from "stream/promises";
import { prisma } from "@/lib/prisma";
import { verifyJobToken } from "@/lib/shortform/worker";
import { SHORTFORM_LIMITS } from "@/lib/shortform/types";

export const dynamic = "force-dynamic";
export const runtime = "nodejs";

export async function PUT(req: NextRequest) {
  if (process.env.NODE_ENV === "production") return NextResponse.json({ error: "사용할 수 없어요." }, { status: 404 });
  const sp = new URL(req.url).searchParams;
  const id = sp.get("media") ?? "";
  if (!verifyJobToken("media:" + id, sp.get("token") ?? "")) return NextResponse.json({ error: "주소가 올바르지 않아요." }, { status: 403 });
  const media = await prisma.shortFormMedia.findUnique({ where: { id } });
  if (!media || media.status !== "UPLOADING" || !media.storageKey?.startsWith("/uploads/shortform/")) return NextResponse.json({ error: "올릴 수 없는 상태예요." }, { status: 409 });
  const len = Number(req.headers.get("content-length") || 0);
  if (len > SHORTFORM_LIMITS.maxUploadBytes) return NextResponse.json({ error: "영상이 너무 커요." }, { status: 413 });
  const file = join(process.cwd(), "public", media.storageKey);
  mkdirSync(dirname(file), { recursive: true });
  if (!req.body) return NextResponse.json({ error: "파일이 없어요." }, { status: 400 });
  await pipeline(Readable.fromWeb(req.body as any), createWriteStream(file));
  return NextResponse.json({ ok: true });
}
