import { NextRequest, NextResponse } from "next/server";
import { auth } from "@/lib/auth";
import { writeFile, mkdir } from "fs/promises";
import { join } from "path";
import { existsSync } from "fs";
import { randomUUID } from "crypto";
import { S3Client, PutObjectCommand } from "@aws-sdk/client-s3";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

const IMAGE_EXTS = new Set(["jpg", "jpeg", "png", "gif", "webp"]);

const S3_BUCKET = process.env.AWS_S3_BUCKET;
const S3_REGION = process.env.AWS_S3_REGION || "ap-northeast-2";
const S3_PUBLIC_URL = process.env.AWS_S3_PUBLIC_URL;

const s3Client = S3_BUCKET
  ? new S3Client({
      region: S3_REGION,
      credentials: process.env.AWS_ACCESS_KEY_ID
        ? { accessKeyId: process.env.AWS_ACCESS_KEY_ID!, secretAccessKey: process.env.AWS_SECRET_ACCESS_KEY! }
        : undefined,
    })
  : null;

function getExt(fileName: string, mimeType: string): string {
  const nameExt = (fileName || "").split(".").pop()?.toLowerCase() || "";
  if (nameExt && nameExt.length <= 10) return nameExt === "jpeg" ? "jpg" : nameExt;
  const mimeExt = (mimeType || "").split("/").pop()?.toLowerCase() || "";
  return mimeExt === "jpeg" ? "jpg" : mimeExt || "bin";
}

function getUploadPaths(type: string): { s3Prefix: string; localSubDir: string } {
  switch (type) {
    case "notice":
      return { s3Prefix: "uploads/notices", localSubDir: join("uploads", "notices") };
    case "notice-file":
      return { s3Prefix: "uploads/notices/files", localSubDir: join("uploads", "notices", "files") };
    default:
      return { s3Prefix: "uploads/popups", localSubDir: join("uploads", "popups") };
  }
}

export async function POST(req: NextRequest) {
  const session = await auth();
  if (!session) return NextResponse.json({ error: "로그인 필요" }, { status: 401 });
  if ((session.user as any).role !== "SUPER_ADMIN") return NextResponse.json({ error: "권한 없음" }, { status: 403 });

  const type = req.nextUrl.searchParams.get("type") || "popup";
  const imageOnly = type !== "notice-file";

  let formData: FormData;
  try {
    formData = await req.formData();
  } catch {
    return NextResponse.json({ error: "파일 전송 오류" }, { status: 400 });
  }

  const file = formData.get("file") as File | null;
  if (!file || file.size === 0) return NextResponse.json({ error: "파일이 없습니다" }, { status: 400 });

  const ext = getExt(file.name, file.type);
  if (imageOnly && !IMAGE_EXTS.has(ext)) {
    return NextResponse.json({ error: "이미지 파일만 업로드 가능합니다 (jpg/png/gif/webp)" }, { status: 400 });
  }

  const bytes = await file.arrayBuffer();
  const buffer = Buffer.from(bytes);
  const uniqueName = `${randomUUID()}.${ext}`;
  const { s3Prefix, localSubDir } = getUploadPaths(type);

  if (s3Client && S3_BUCKET) {
    const key = `${s3Prefix}/${uniqueName}`;
    const mimeMap: Record<string, string> = {
      jpg: "image/jpeg", png: "image/png", gif: "image/gif", webp: "image/webp",
      pdf: "application/pdf",
    };
    const contentType = mimeMap[ext] || file.type || "application/octet-stream";
    await s3Client.send(new PutObjectCommand({
      Bucket: S3_BUCKET,
      Key: key,
      Body: buffer,
      ContentType: contentType,
      CacheControl: "public, max-age=31536000, immutable",
    }));
    const url = S3_PUBLIC_URL
      ? `${S3_PUBLIC_URL.replace(/\/$/, "")}/${key}`
      : `https://${S3_BUCKET}.s3.${S3_REGION}.amazonaws.com/${key}`;
    return NextResponse.json({ url, fileName: file.name });
  }

  // 로컬 fallback
  const localDir = join(process.cwd(), "public", localSubDir);
  if (!existsSync(localDir)) await mkdir(localDir, { recursive: true });
  await writeFile(join(localDir, uniqueName), buffer);
  const url = `/${localSubDir.replace(/\\/g, "/")}/${uniqueName}`;
  return NextResponse.json({ url, fileName: file.name });
}
