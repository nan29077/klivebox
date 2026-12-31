import { syncChannelOf } from "@/lib/liveChannel";
import { NextRequest, NextResponse } from "next/server";
import { studioAuth as auth } from "@/lib/live/hostRoom";
import { prisma } from "@/lib/prisma";
import { readPreviewSellerDesign, writePreviewSellerDesign } from "@/lib/hq/seller-preview-design";
import { isReadonlyPreview } from "@/lib/hq/readonly";
import { influencerApiBlock } from "@/lib/influencerApiGuard";
import { webHref, webLinkError } from "@/lib/webLink";

import { getLiveMarginDesign, parseLiveSiteSettings, serializeLiveSiteSettings, type LiveSiteSettings } from "@/lib/liveSiteSettings";

export async function GET() {
  const session = await auth();
  { const __inf = await influencerApiBlock(session); if (__inf) return __inf; }
  if (!session || (session.user as any)?.role !== "SELLER") {
    return NextResponse.json({ error: "Unauthorized" }, { status: 401 });
  }

  const seller = await prisma.sellerProfile.findUnique({
    where: { userId: session.user!.id },
    select: { id: true, liveSiteSettings: true },
  });
  if (!seller) return NextResponse.json({ error: "셀러 프로필 없음" }, { status: 404 });

  const stored = await readPreviewSellerDesign("live-site", seller.id) ?? seller.liveSiteSettings;
  return NextResponse.json({ settings: parseLiveSiteSettings(stored) });
}

export async function POST(req: NextRequest) {
  const session = await auth();
  { const __inf = await influencerApiBlock(session); if (__inf) return __inf; }
  if (!session || (session.user as any)?.role !== "SELLER") {
    return NextResponse.json({ error: "Unauthorized" }, { status: 401 });
  }

  const seller = await prisma.sellerProfile.findUnique({
    where: { userId: session.user!.id },
    select: { id: true, liveSiteSettings: true },
  });
  if (!seller) return NextResponse.json({ error: "셀러 프로필 없음" }, { status: 404 });

  const body = await req.json().catch(() => null);
  if (!body || typeof body !== "object" || Array.isArray(body)) return NextResponse.json({ error: "잘못된 요청" }, { status: 400 });

  const preview = isReadonlyPreview();
  const stored = await readPreviewSellerDesign("live-site", seller.id) ?? seller.liveSiteSettings;
  const current = parseLiveSiteSettings(stored);
  const marginDesign = body.marginDesign;
  if (marginDesign !== undefined && marginDesign !== "" && !getLiveMarginDesign(marginDesign)) {
    return NextResponse.json({ error: "등록된 여백 디자인을 선택해 주세요." }, { status: 400 });
  }
  if (typeof body.previewImageLink === "string" && body.previewImageLink.trim() && !webHref(body.previewImageLink, true)) {
    return NextResponse.json({ error: webLinkError("미리보기 이미지 링크") }, { status: 400 });
  }
  const updated: LiveSiteSettings = {
    marginDesign: marginDesign ?? current.marginDesign,
    siteTitle: typeof body.siteTitle === "string" ? body.siteTitle.trim() : current.siteTitle,
    liveIntro: typeof body.liveIntro === "string" ? body.liveIntro : current.liveIntro,
    previewImage: typeof body.previewImage === "string" ? body.previewImage.trim() : current.previewImage,
    previewImageLink: typeof body.previewImageLink === "string" ? (webHref(body.previewImageLink, true) ?? "") : current.previewImageLink,
    previewBgColor: typeof body.previewBgColor === "string" ? body.previewBgColor.trim() : current.previewBgColor,
    themeColor: typeof body.themeColor === "string" ? body.themeColor.trim() : current.themeColor,
    buttonColor: typeof body.buttonColor === "string" ? body.buttonColor.trim() : current.buttonColor,
  };

  if (![updated.themeColor, updated.buttonColor].every(color => /^#[0-9a-f]{6}$/i.test(color))) {
    return NextResponse.json({ error: "강조 색상과 버튼 색상을 #0050C8 형식으로 입력해 주세요." }, { status: 400 });
  }
  const value = serializeLiveSiteSettings(stored, updated);
  if (Buffer.byteLength(value, "utf8") > 65_535) {
    return NextResponse.json({ error: "라이브 사이트 설정이 너무 깁니다. 소개글과 주소를 줄여 주세요." }, { status: 400 });
  }

  try {
    if (preview) await writePreviewSellerDesign("live-site", seller.id, value);
    else {
      await prisma.sellerProfile.update({ where: { id: seller.id }, data: { liveSiteSettings: value } });
      await syncChannelOf(seller.id); // 채널 스튜디오 → 다른 방송실(2026-12-08 2차)
    }
    return NextResponse.json({ success: true, settings: updated, preview });
  } catch (error) {
    console.error("[seller/live-site-settings POST] 저장 실패:", error instanceof Error ? error.name : "UnknownError");
    return NextResponse.json({ error: preview ? "미리보기 설정 파일에 저장하지 못했습니다." : "라이브 사이트 설정을 저장하지 못했습니다." }, { status: 500 });
  }
}
