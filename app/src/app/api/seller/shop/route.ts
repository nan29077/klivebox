import { NextRequest, NextResponse } from "next/server";
import { roomAuth, studioAuth as auth } from "@/lib/live/hostRoom";
import { prisma } from "@/lib/prisma";
import { normalizeShopImage, sellerShopMarginKey } from "@/lib/shopAppearance";
import { writePreviewSellerDesign } from "@/lib/hq/seller-preview-design";
import { isReadonlyPreview } from "@/lib/hq/readonly";
import { getSellerShopMargin } from "@/lib/shopAppearanceSettings";
import { influencerApiBlock } from "@/lib/influencerApiGuard";
import { parseSocialLinks, parseWebLink, webLinkError } from "@/lib/webLink";
import { transactionWithRetry } from "@/lib/txRetry";
import { endManualLiveTx, lockManualLive } from "@/lib/live/manualLive";
import { mergeManualProducts } from "@/lib/live/manualProducts";

export async function GET() {
  const session = await roomAuth();
  { const __inf = await influencerApiBlock(session); if (__inf) return __inf; }
  if (!session || session.user?.role !== "SELLER") {
    return NextResponse.json({ error: "Unauthorized" }, { status: 401 });
  }
  const seller = await prisma.sellerProfile.findUnique({
    where: { userId: session.user!.id },
    select: {
      id: true, shopLogo: true, shopBanner: true,
      shopName: true, category: true, mood: true, shopDescription: true,
      instagramUrl: true, youtubeUrl: true, tiktokUrl: true, facebookUrl: true, twitterUrl: true, youtubeChannelId: true,
      isManualLive: true,
    },
  });
  if (!seller) return NextResponse.json({ error: "Seller not found" }, { status: 404 });
  const { id, ...profile } = seller;
  const shopMargin = await getSellerShopMargin(id);
  return NextResponse.json({ seller: { ...profile, shopMargin } });
}

export async function PUT(req: NextRequest) {
  try {
    const session = await auth();
    { const __inf = await influencerApiBlock(session); if (__inf) return __inf; }
    if (!session || session.user?.role !== "SELLER") {
      return NextResponse.json({ error: "Unauthorized" }, { status: 401 });
    }

    const body = await req.json();
    if (!body || typeof body !== "object" || Array.isArray(body)) {
      return NextResponse.json({ error: "샵 설정을 확인해 주세요." }, { status: 400 });
    }
    const { category, mood, shopDescription, youtubeChannelId, shopLogo } = body;
    const shopName = typeof body.shopName === "string" ? body.shopName.trim() : undefined;
    if (body.shopName !== undefined && (!shopName || shopName.length > 100)) {
      return NextResponse.json({ error: "샵 이름은 1~100자로 입력해 주세요." }, { status: 400 });
    }
    const social = parseSocialLinks(body);
    if (social.error) return NextResponse.json({ error: social.error }, { status: 400 });
    const shopBanner = normalizeShopImage(body.shopBanner, 191);
    const shopMargin = normalizeShopImage(body.shopMargin);
    if (body.shopBanner !== undefined && shopBanner === undefined) {
      return NextResponse.json({ error: "배너 이미지 주소가 올바르지 않거나 너무 깁니다. 파일을 직접 올려 주세요." }, { status: 400 });
    }
    if (body.shopMargin !== undefined && shopMargin === undefined) {
      return NextResponse.json({ error: "여백 이미지 주소가 올바르지 않습니다." }, { status: 400 });
    }

    const seller = await prisma.sellerProfile.findUnique({
      where: { userId: session.user!.id },
    });

    if (!seller) {
      return NextResponse.json({ error: "Seller not found" }, { status: 404 });
    }

    if (isReadonlyPreview()) {
      if (shopMargin === undefined || Object.keys(body).some((key) => key !== "shopMargin")) {
        return NextResponse.json({ error: "미리보기에서는 PC 여백 이미지만 저장할 수 있어요." }, { status: 409 });
      }
      await writePreviewSellerDesign("shop-margin", seller.id, shopMargin ?? "");
      return NextResponse.json({ success: true, preview: true });
    }

    const updated = await prisma.$transaction(async (tx) => {
      const profile = await tx.sellerProfile.update({
        where: { id: seller.id },
        data: {
          ...(shopName !== undefined && { shopName }),
          ...(category !== undefined && { category }),
          ...(mood !== undefined && { mood }),
          ...(shopDescription !== undefined && { shopDescription }),
          ...social.data,
          ...(youtubeChannelId !== undefined && { youtubeChannelId: youtubeChannelId || null }),
          ...(shopLogo !== undefined && { shopLogo: shopLogo || null }),
          ...(shopBanner !== undefined && { shopBanner }),
        },
      });
      const key = sellerShopMarginKey(seller.id);
      if (shopMargin === null) {
        await tx.setting.deleteMany({ where: { key } });
      } else if (shopMargin !== undefined) {
        await tx.setting.upsert({ where: { key }, create: { key, value: shopMargin }, update: { value: shopMargin } });
      }
      return profile;
    });

    return NextResponse.json({ success: true, seller: updated });
  } catch (error: any) {
    console.error("Shop update error:", error);
    return NextResponse.json({ error: "샵 설정을 저장하지 못했어요. 입력한 내용을 확인해 주세요." }, { status: 500 });
  }
}

// PATCH: 라이브 중 수동 표시 + 외부 라이브 연동 링크 저장
const ALLOWED_PLATFORMS = ["instagram", "youtube", "tiktok", "facebook"];

export async function PATCH(req: NextRequest) {
  try {
    const session = await auth();
    { const __inf = await influencerApiBlock(session); if (__inf) return __inf; }
    if (!session || session.user?.role !== "SELLER") {
      return NextResponse.json({ error: "Unauthorized" }, { status: 401 });
    }

    const seller = await prisma.sellerProfile.findUnique({
      where: { userId: session.user!.id },
    });
    if (!seller) {
      return NextResponse.json({ error: "Seller not found" }, { status: 404 });
    }

    const body = await req.json();
    const { isManualLive, livePlatform, liveLink, manualLiveProductIds } = body;

    const data: { isManualLive?: boolean; livePlatform?: string | null; liveLink?: string | null; manualLiveProductIds?: string | null } = {};
    if (typeof isManualLive === "boolean") data.isManualLive = isManualLive;
    // 2026-12-08 K 라이브 박스: 소속 파트너·에이전시가 개인 방송을 꺼 두었으면 '방송 중' 표시도 켤 수 없다
    if (isManualLive === true) {
      const { personalLiveBlock } = await import("@/lib/liveChannel");
      const block = await personalLiveBlock(seller.id);
      if (block) return NextResponse.json({ error: block }, { status: 403 });
    }
    if (livePlatform !== undefined) {
      const p = typeof livePlatform === "string" ? livePlatform.toLowerCase().trim() : "";
      data.livePlatform = ALLOWED_PLATFORMS.includes(p) ? p : null;
    }
    if (liveLink !== undefined) {
      const link = parseWebLink(liveLink);
      if (link === undefined) return NextResponse.json({ error: webLinkError("라이브") }, { status: 400 });
      data.liveLink = link;
    }
    if (manualLiveProductIds !== undefined) {
      if (Array.isArray(manualLiveProductIds)) {
        data.manualLiveProductIds = JSON.stringify(manualLiveProductIds.filter((id: any) => typeof id === "string"));
      } else if (manualLiveProductIds === null) {
        data.manualLiveProductIds = null;
      }
    }

    if (Object.keys(data).length === 0) {
      return NextResponse.json({ error: "변경할 내용이 없습니다." }, { status: 400 });
    }

    // AI 비서가 방송 중에 상품을 넣는 것과 겹쳐도 목록이 사라지지 않게 셀러 행을 잠그고 저장한다(2026-12-24)
    const updated = await transactionWithRetry(prisma, async (tx) => {
      const cur = await lockManualLive(tx, seller.id);
      const next = { ...data };
      if (typeof next.manualLiveProductIds === "string" || next.manualLiveProductIds === null) {
        next.manualLiveProductIds = await mergeManualProducts(tx, cur?.ids ?? [], JSON.parse(next.manualLiveProductIds || "[]"));
      }
      if (next.isManualLive !== false) return tx.sellerProfile.update({ where: { id: seller.id }, data: next });
      if (next.manualLiveProductIds !== undefined) {
        await tx.sellerProfile.update({ where: { id: seller.id }, data: { manualLiveProductIds: next.manualLiveProductIds } });
        delete next.manualLiveProductIds;
      }
      await endManualLiveTx(tx, seller.id);
      return tx.sellerProfile.update({ where: { id: seller.id }, data: next });
    });

    return NextResponse.json({ success: true, seller: updated });
  } catch (error: any) {
    console.error("Shop PATCH error:", error);
    return NextResponse.json({ error: "저장하지 못했어요. 잠시 뒤 다시 시도해 주세요." }, { status: 500 });
  }
}
