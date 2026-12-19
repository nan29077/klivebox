import { NextRequest, NextResponse } from "next/server";
import { auth } from "@/lib/auth";
import { writeFile, mkdir } from "fs/promises";
import { join } from "path";
import { existsSync } from "fs";
import { S3Client, PutObjectCommand } from "@aws-sdk/client-s3";

// CRITICAL: Increase body size limit for file uploads
// Next.js 14 App Router default is ~4MB, we need 25MB for large images
export const runtime = "nodejs";
export const dynamic = "force-dynamic";

// Explicitly increase body parser size for this API route
export const maxDuration = 60; // seconds

// 2026-11-26: 파일 내용(앞부분 바이트)으로 종류를 판단하고, 허용한 종류만 저장한다.
//   - 누구나: 흔히 쓰는 이미지(JPG·PNG·GIF·WEBP·BMP·TIFF·ICO·HEIC·HEIF·AVIF·SVG)
//   - 최고관리자만: 동영상(MP4·MOV·WEBM)·음원(MP3·M4A·WAV·OGG·AAC)·PDF (숏폼 음악, 사이트 영상·자료)
//   예전에는 내용을 알 수 없으면 파일 이름의 확장자(html 등)를 그대로 저장했다.
const IMAGE_EXTS = ["jpg", "png", "gif", "webp", "bmp", "tiff", "ico", "heic", "heif", "avif", "svg"] as const;
const ADMIN_MEDIA_EXTS = ["mp4", "mov", "webm", "mp3", "m4a", "wav", "ogg", "aac", "pdf"] as const;
const IMAGE_MAX_BYTES = 30 * 1024 * 1024;
const MEDIA_MAX_BYTES = 200 * 1024 * 1024;
const MAX_FILES = 30;

function detectFileType(buffer: Buffer): string | null {
  if (buffer.length < 4) return null;
  const b = buffer;
  if (b[0] === 0xff && b[1] === 0xd8 && b[2] === 0xff) return "jpg";
  if (b[0] === 0x89 && b[1] === 0x50 && b[2] === 0x4e && b[3] === 0x47) return "png";
  if (b[0] === 0x47 && b[1] === 0x49 && b[2] === 0x46 && b[3] === 0x38) return "gif";
  if (b.length >= 12 && b.slice(0, 4).toString("ascii") === "RIFF") {
    const kind = b.slice(8, 12).toString("ascii");
    if (kind === "WEBP") return "webp";
    if (kind === "WAVE") return "wav";
    return null;
  }
  if (b[0] === 0x42 && b[1] === 0x4d) return "bmp";
  if ((b[0] === 0x49 && b[1] === 0x49 && b[2] === 0x2a && b[3] === 0x00) || (b[0] === 0x4d && b[1] === 0x4d && b[2] === 0x00 && b[3] === 0x2a)) return "tiff";
  if (b[0] === 0x00 && b[1] === 0x00 && b[2] === 0x01 && b[3] === 0x00) return "ico";
  if (b.length >= 12 && b.slice(4, 8).toString("ascii") === "ftyp") {
    const brand = b.slice(8, 12).toString("ascii");
    if (brand === "avif" || brand === "avis") return "avif";
    if (["heic", "heix", "hevc", "hevx", "heim", "heis"].includes(brand)) return "heic";
    if (brand === "mif1" || brand === "msf1") return "heif";
    if (brand === "M4A " || brand === "M4B ") return "m4a";
    if (brand === "qt  ") return "mov";
    return "mp4"; // isom·mp41·mp42·avc1·M4V·3gp 등
  }
  if (b[0] === 0x1a && b[1] === 0x45 && b[2] === 0xdf && b[3] === 0xa3) return "webm";
  if (b.slice(0, 3).toString("ascii") === "ID3" || (b[0] === 0xff && (b[1] & 0xe6) === 0xe2)) return "mp3";
  if (b[0] === 0xff && (b[1] & 0xf6) === 0xf0) return "aac";
  if (b.slice(0, 4).toString("ascii") === "OggS") return "ogg";
  if (b[0] === 0x25 && b[1] === 0x50 && b[2] === 0x44 && b[3] === 0x46) return "pdf";
  const head = b.slice(0, Math.min(1024, b.length)).toString("utf8").replace(/^\uFEFF/, "").trimStart().toLowerCase();
  if ((head.startsWith("<svg") || head.startsWith("<?xml") || head.startsWith("<!--")) && head.includes("<svg")) return "svg";
  return null;
}

const MIME: Record<string, string> = {
  jpg: "image/jpeg", png: "image/png", gif: "image/gif", webp: "image/webp", bmp: "image/bmp", tiff: "image/tiff",
  ico: "image/x-icon", heic: "image/heic", heif: "image/heif", avif: "image/avif", svg: "image/svg+xml",
  mp4: "video/mp4", mov: "video/quicktime", webm: "video/webm", mp3: "audio/mpeg", m4a: "audio/mp4", wav: "audio/wav",
  ogg: "audio/ogg", aac: "audio/aac", pdf: "application/pdf",
};

// S3 설정 (환경변수가 있을 때만 활성화)
const S3_BUCKET = process.env.AWS_S3_BUCKET;
const S3_REGION = process.env.AWS_S3_REGION || "ap-northeast-2";
const S3_PREFIX = process.env.AWS_S3_PREFIX || "uploads";
const S3_PUBLIC_URL = process.env.AWS_S3_PUBLIC_URL; // 예: https://d1234.cloudfront.net 또는 https://bucket.s3.region.amazonaws.com

const s3Client = S3_BUCKET
  ? new S3Client({
      region: S3_REGION,
      credentials: process.env.AWS_ACCESS_KEY_ID
        ? {
            accessKeyId: process.env.AWS_ACCESS_KEY_ID!,
            secretAccessKey: process.env.AWS_SECRET_ACCESS_KEY!,
          }
        : undefined, // EC2 인스턴스 역할(IAM Role)로도 자동 인증됨
    })
  : null;

async function uploadToS3(buffer: Buffer, uniqueName: string, mimeType: string): Promise<string> {
  const key = `${S3_PREFIX}/${uniqueName}`;
  await s3Client!.send(
    new PutObjectCommand({
      Bucket: S3_BUCKET!,
      Key: key,
      Body: buffer,
      ContentType: mimeType || "application/octet-stream",
      // SVG 는 이미지로 보일 때는 그대로, 주소를 직접 열면 내려받기로(안의 스크립트가 실행되지 않게)
      ...(mimeType === "image/svg+xml" ? { ContentDisposition: "attachment" } : {}),
      CacheControl: "public, max-age=31536000, immutable",
    })
  );
  // 커스텀 퍼블릭 URL (CloudFront 등) > S3 기본 URL
  if (S3_PUBLIC_URL) return `${S3_PUBLIC_URL.replace(/\/$/, "")}/${key}`;
  return `https://${S3_BUCKET}.s3.${S3_REGION}.amazonaws.com/${key}`;
}

export async function POST(req: NextRequest) {
  try {
    const session = await auth();
    if (!session) {
      return NextResponse.json({ error: "로그인 필요" }, { status: 401 });
    }

    let files: File[] = [];

    // Try to parse FormData with multiple strategies
    try {
      const formData = await req.formData();

      // Try "files" first, then "file" as fallback key
      files = formData.getAll("files") as File[];
      if (files.length === 0) {
        files = formData.getAll("file") as File[];
      }
      // Also try to collect any File entries in formData
      if (files.length === 0) {
        for (const [key, value] of formData.entries()) {
          if (value instanceof File && value.size > 0) {
            files.push(value);
          }
        }
      }
    } catch (parseError: any) {
      console.error("[Upload] FormData parsing FAILED:", parseError?.message || parseError);
      console.error("[Upload] This is likely a body size limit issue or malformed request");
      
      return NextResponse.json({ 
        error: "파일 전송 오류가 발생했습니다. 파일 크기를 줄이거나 한 장씩 업로드해 주세요.",
        debug: parseError?.message 
      }, { status: 400 });
    }

    // Filter out any invalid File objects (size 0 or non-File)
    files = files.filter(f => f instanceof File && f.size > 0);

    if (!files || files.length === 0) {
      return NextResponse.json({ error: "파일이 없습니다. 사진을 선택해 주세요." }, { status: 400 });
    }
    if (files.length > MAX_FILES) {
      return NextResponse.json({ error: `한 번에 ${MAX_FILES}개까지 올릴 수 있어요.` }, { status: 400 });
    }
    const isAdmin = (session.user as any)?.role === "SUPER_ADMIN";

    // S3 미설정 시 로컬 파일시스템 fallback (개발 환경용)
    const useS3 = !!s3Client;
    let uploadDir = "";
    if (!useS3) {
      uploadDir = join(process.cwd(), "public", "uploads");
      if (!existsSync(uploadDir)) {
        await mkdir(uploadDir, { recursive: true });
      }
    }

    const urls: string[] = [];
    const studio = req.nextUrl.searchParams.get("use") === "klive";
    const owner = studio ? await (await import("@/lib/klive/auth")).identify(req).catch(()=>null) : null;
    if (studio && (!owner || files.length !== 1 || files[0].size > 6*1024*1024)) {
      return NextResponse.json({error:"셀러 계정에서 6MB 이하 이미지 한 장을 올려 주세요."},{status:400});
    }
    const errors: string[] = [];
    const processedNames = new Set<string>();

    for (let i = 0; i < files.length; i++) {
      const file = files[i];

      // Skip duplicate files
      const fileKey = `${file.name}-${file.size}`;
      if (processedNames.has(fileKey)) continue;
      processedNames.add(fileKey);

      try {
        const bytes = await file.arrayBuffer();
        const buffer = Buffer.from(bytes);
        const actualSize = buffer.length;

        if (actualSize === 0) {
          errors.push(`${file.name}: 빈 파일`);
          continue;
        }

        // 파일 내용으로 종류 확인 (2026-11-26) — 허용하지 않은 종류는 저장하지 않는다
        const ext = detectFileType(buffer);
        if (studio) {
          if (!ext || !["png","webp","jpg"].includes(ext)) throw new Error("허용되지 않는 이미지");
          const size = require("next/dist/compiled/image-size")(buffer);
          if (!size.width || !size.height || size.width * size.height > 12000000 ||
            (ext==="webp" && buffer.includes(Buffer.from("ANIM"))) ||
            (ext==="png" && buffer.includes(Buffer.from("acTL")))) throw new Error("정지 이미지 크기 초과");
        }
        const isImage = !!ext && (IMAGE_EXTS as readonly string[]).includes(ext);
        const isAdminMedia = !!ext && isAdmin && (ADMIN_MEDIA_EXTS as readonly string[]).includes(ext);
        if (!ext || (!isImage && !isAdminMedia)) {
          errors.push(`${file.name}: 이미지 파일만 올릴 수 있어요 (JPG·PNG·GIF·WEBP·HEIC 등)`);
          continue;
        }
        if (actualSize > (isImage ? IMAGE_MAX_BYTES : MEDIA_MAX_BYTES)) {
          errors.push(`${file.name}: 파일이 너무 커요 (최대 ${isImage ? 30 : 200}MB)`);
          continue;
        }
        if (ext === "svg" && !useS3) {
          errors.push(`${file.name}: 이 서버에서는 SVG 파일을 올릴 수 없어요`);
          continue;
        }

        const uniqueName = `${Date.now()}-${Math.random().toString(36).substring(2, 8)}.${ext}`;

        if (useS3) {
          // ✅ S3 업로드 (영구 저장 — 배포 재시작 시 소실 없음)
          const contentType = MIME[ext] || "application/octet-stream";
          const url = await uploadToS3(buffer, uniqueName, contentType);
          urls.push(url);
        } else {
          // fallback: 로컬 파일시스템 (개발 전용)
          const filePath = join(uploadDir, uniqueName);
          await writeFile(filePath, buffer);
          urls.push(`/uploads/${uniqueName}`);
        }
        if(owner) {
          const {prisma}=await import("@/lib/prisma");
          await prisma.studioProject.create({data:{sellerId:owner.sellerId,scope:"asset-"+uniqueName,body:urls[0]}});
        }
      } catch (fileErr: any) {
        console.error(`[Upload] Error processing ${file.name}:`, fileErr?.message || fileErr);
        errors.push(`${file.name}: 처리 실패`);
      }
    }

    if (urls.length === 0) {
      return NextResponse.json(
        { error: errors[0]?.split(": ").slice(1).join(": ") || "이미지를 저장할 수 없습니다. 다시 시도해 주세요.", errors },
        { status: 400 }
      );
    }

    return NextResponse.json({ urls, errors: errors.length > 0 ? errors : undefined });
  } catch (error: any) {
    console.error("[Upload] Unexpected error:", error?.message || error);
    return NextResponse.json({ error: "업로드 실패. 다시 시도해 주세요." }, { status: 500 });
  }
}
