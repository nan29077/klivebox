// /uploads/* 파일 보내기 (2026-12-07 점검 보완)
//
// 사진 저장소(AWS S3)가 없는 서버는 업로드 파일을 public/uploads 에 저장한다(api/upload 등).
// 그런데 실서버(next start)는 서버를 켤 때 public 폴더 목록을 한 번만 읽어서,
// 켜진 뒤에 올라온 파일은 다음 재시작 전까지 404 가 났다.
// public 에 원래 있던 파일은 Next 가 먼저 보내고, 그 밖의 파일만 여기로 와서 디스크에서 바로 읽어 보낸다.
import { NextResponse } from "next/server";
import { readFile, stat } from "fs/promises";
import { join, normalize, sep, extname } from "path";

export const dynamic = "force-dynamic";

const ROOT = join(process.cwd(), "public", "uploads");

const TYPES: Record<string, string> = {
  ".jpg": "image/jpeg",
  ".jpeg": "image/jpeg",
  ".png": "image/png",
  ".gif": "image/gif",
  ".webp": "image/webp",
  ".avif": "image/avif",
  ".bmp": "image/bmp",
  ".ico": "image/x-icon",
  ".heic": "image/heic",
  ".heif": "image/heif",
  ".mp4": "video/mp4",
  ".mov": "video/quicktime",
  ".webm": "video/webm",
  ".m4v": "video/x-m4v",
  ".mp3": "audio/mpeg",
  ".m4a": "audio/mp4",
  ".wav": "audio/wav",
  ".pdf": "application/pdf",
  ".txt": "text/plain; charset=utf-8",
  ".csv": "text/csv; charset=utf-8",
  ".xlsx": "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet",
  ".xls": "application/vnd.ms-excel",
  ".zip": "application/zip",
  ".hwp": "application/x-hwp",
  ".docx": "application/vnd.openxmlformats-officedocument.wordprocessingml.document",
  ".pptx": "application/vnd.openxmlformats-officedocument.presentationml.presentation",
};

const notFound = () => new NextResponse("Not Found", { status: 404 });

export async function GET(_req: Request, { params }: { params: { path?: string[] } }) {
  const parts = (params.path ?? []).map((p) => {
    try {
      return decodeURIComponent(p);
    } catch {
      return "";
    }
  });
  if (!parts.length || parts.some((p) => !p || p === "." || p === ".." || p.includes("/") || p.includes("\\") || p.includes("\0"))) return notFound();
  const file = normalize(join(ROOT, ...parts));
  if (!file.startsWith(ROOT + sep)) return notFound();
  const type = TYPES[extname(file).toLowerCase()];
  if (!type) return notFound(); // 알 수 없는 형식(svg·html 등)은 보내지 않는다
  try {
    const st = await stat(file);
    if (!st.isFile()) return notFound();
    const body = await readFile(file);
    return new NextResponse(new Uint8Array(body), {
      headers: {
        "Content-Type": type,
        "Content-Length": String(body.length),
        "Cache-Control": "public, max-age=31536000, immutable",
        "X-Content-Type-Options": "nosniff",
        "Content-Disposition": type.startsWith("image/") || type.startsWith("video/") || type.startsWith("audio/") ? "inline" : "attachment",
      },
    });
  } catch {
    return notFound();
  }
}
