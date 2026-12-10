// 원본 영상 올리기 준비 — 브라우저가 S3 로 바로 올릴 1회용 주소를 준다(개발 환경은 이 서버에 저장)
import { NextRequest, NextResponse } from "next/server";
import { integrationMessage } from "@/lib/integrations";
import { prisma } from "@/lib/prisma";
import { presignS3Put } from "@/lib/shortform/aws";
import { SF_BUCKET, SF_PREFIX, sfPublicUrl, uploadMode } from "@/lib/shortform/config";
import { shortformDemo, shortformErrorResponse, ShortformError } from "@/lib/shortform/server";
import { readOnlyGuard, studioOwner } from "@/lib/shortform/studio";
import { SHORTFORM_LIMITS } from "@/lib/shortform/types";
import { jobToken } from "@/lib/shortform/worker";

export const dynamic = "force-dynamic";
const TYPES: Record<string, string> = { "video/mp4": "mp4", "video/quicktime": "mov", "video/webm": "webm", "video/x-m4v": "m4v" };

export async function POST(req: NextRequest) {
  try {
    const owner = await studioOwner(req);
    readOnlyGuard(await shortformDemo());
    const b = await req.json().catch(() => ({}));
    const size = Number(b?.size);
    const type = String(b?.contentType ?? "").toLowerCase();
    const ext = TYPES[type];
    if (!ext) throw new ShortformError("mp4, mov, webm 영상만 올릴 수 있어요.");
    if (!Number.isFinite(size) || size <= 0) throw new ShortformError("영상 파일을 확인해 주세요.");
    if (size > SHORTFORM_LIMITS.maxUploadBytes) throw new ShortformError("영상은 1GB까지 올릴 수 있어요.");
    const mode = uploadMode();
    if (mode === "none") throw new ShortformError(integrationMessage("shortform", "seller"), 503);
    const title = String(b?.fileName ?? "올린 영상").replace(/\.[a-z0-9]+$/i, "").trim().slice(0, 60) || "올린 영상";
    const media = await prisma.shortFormMedia.create({ data: { sellerId: owner.sellerId, title, url: "", sizeBytes: Math.round(size), status: "UPLOADING" } });
    const key = `${SF_PREFIX()}/media/${owner.sellerId ?? "mall"}/${media.id}.${ext}`;
    if (mode === "s3") {
      const uploadUrl = await presignS3Put(SF_BUCKET(), key, type, 3600);
      await prisma.shortFormMedia.update({ where: { id: media.id }, data: { storageKey: key, url: sfPublicUrl(key) } });
      return NextResponse.json({ mediaId: media.id, uploadUrl, method: "PUT", headers: { "Content-Type": type } });
    }
    // 개발 전용: 이 서버의 public/uploads 에 저장
    const rel = `/uploads/shortform/media/${media.id}.${ext}`;
    await prisma.shortFormMedia.update({ where: { id: media.id }, data: { storageKey: rel, url: rel } });
    return NextResponse.json({
      mediaId: media.id,
      uploadUrl: `/api/shortform/upload-local?media=${media.id}&token=${jobToken("media:" + media.id)}`,
      method: "PUT",
      headers: { "Content-Type": type },
    });
  } catch (e) {
    return shortformErrorResponse(e);
  }
}
