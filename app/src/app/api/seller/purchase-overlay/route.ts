import {motionKey,watchKey,photoKey,shapeKey,alertShapes,validMotion} from "@/lib/stickerMotion";
import {allowedPhoto} from "@/lib/purchaseOverlay";
import {invalidateHotCache} from "@/lib/hotCache";
import { isSecondaryRoom, syncChannelOf } from "@/lib/liveChannel";
import { NextRequest, NextResponse } from "next/server";
import { roomAuth as auth } from "@/lib/live/hostRoom";
import { prisma } from "@/lib/prisma";
import { newOverlayToken } from "@/lib/gameSecrets";
import { findPurchaseSticker, purchaseStickerKey } from "@/lib/purchaseOverlayDesign";
import { getOverlayPurchases, purchaseDesign, overlaySince } from "@/lib/purchaseOverlay";
import { writePreviewSellerDesign } from "@/lib/hq/seller-preview-design";
import { isReadonlyPreview } from "@/lib/hq/readonly";
import { influencerApiBlock } from "@/lib/influencerApiGuard";

export const dynamic = "force-dynamic";

async function requireSellerProfile() {
  const session = await auth();
  if (await influencerApiBlock(session)) return { error: NextResponse.json({ error: "셀러 승인 후 이용할 수 있어요." }, { status: 403 }) };
  if (!session) return { error: NextResponse.json({ error: "로그인이 필요합니다." }, { status: 401 }) };
  if (session.user.role !== "SELLER") {
    return { error: NextResponse.json({ error: "권한이 없습니다." }, { status: 403 }) };
  }
  const seller = await prisma.sellerProfile.findUnique({
    where: { userId: session.user!.id },
    select: { id: true, purchaseOverlayToken: true, purchaseOverlayResetAt: true, purchaseOverlaySound: true },
  });
  if (!seller) return { error: NextResponse.json({ error: "셀러 프로필이 없습니다." }, { status: 404 }) };
  return { seller };
}

type Seller = NonNullable<Awaited<ReturnType<typeof requireSellerProfile>>["seller"]>;

async function respond(seller: Seller) {
  const since = overlaySince(seller.purchaseOverlayResetAt);
  const [purchases, design] = await Promise.all([getOverlayPurchases(seller.id, since), purchaseDesign(seller.id)]);
  return NextResponse.json({
    token: seller.purchaseOverlayToken,
    sound: seller.purchaseOverlaySound,
    ...design,
    sellerId:seller.id,
    shared:await isSecondaryRoom(seller.id),
    preview: isReadonlyPreview(),
    resetAt: seller.purchaseOverlayResetAt?.toISOString() ?? null,
    since: since.toISOString(),
    // 설정 화면에서 지금 리스트에 몇 건이 보이는지 확인하는 용도
    purchases,
  });
}

/** GET — 오버레이 설정 조회. 열쇠가 없으면 이때 발급한다. */
export async function GET() {
  try {
    const { seller, error } = await requireSellerProfile();
    if (error) return error;
    if (!seller.purchaseOverlayToken && !isReadonlyPreview()) {
      const updated = await prisma.sellerProfile.update({
        where: { id: seller.id },
        data: { purchaseOverlayToken: newOverlayToken() },
        select: { id: true, purchaseOverlayToken: true, purchaseOverlayResetAt: true, purchaseOverlaySound: true },
      });
      return await respond(updated);
    }
    return await respond(seller);
  } catch (e: any) {
    console.error("[seller/purchase-overlay GET]", e?.message || e);
    return NextResponse.json({ error: "오버레이 설정을 불러오지 못했습니다." }, { status: 500 });
  }
}

/**
 * POST — { action: "reset" }      리스트 비우기 (지금부터 새 방송)
 *        { action: "regenerate" } 열쇠 재발급 (기존 OBS 주소는 더 이상 동작하지 않는다)
 *        { action: "sound", sound } 효과음 켜기/끄기
 *        { action: "sticker", stickerId, motion, speed, shape } 감사 알림 디자인 저장
 */
export async function POST(request: NextRequest) {
  try {
    const { seller, error } = await requireSellerProfile();
    if (error) return error;

    const body = await request.json().catch(() => ({}));
    // 2026-12-08 2차: 스티커·소리는 채널 스튜디오(방송실 1)에서만 바꾼다. 초기화·주소 새로 받기는 방송실마다 가능
    if ((body?.action === "sticker" || body?.action === "sound" || body?.action === "viewer") && (await isSecondaryRoom(seller.id))) {
      return NextResponse.json({ error: "구매 알림 스티커와 소리는 채널 스튜디오(방송실 1)에서 설정해요." }, { status: 403 });
    }
    if (body?.action === "sticker") {
      const stickerId = body.stickerId;
      if (stickerId !== "" && (!findPurchaseSticker(stickerId) || (stickerId.startsWith("photo:")&&!allowedPhoto(stickerId)))) {
        return NextResponse.json({ error: "등록된 스티커를 선택해 주세요." }, { status: 400 });
      }

      if (isReadonlyPreview()) {
        await writePreviewSellerDesign("purchase-sticker", seller.id, stickerId);
      } else {
        const entries: [string,string][]=[[purchaseStickerKey(seller.id),stickerId]];
        if (allowedPhoto(stickerId)) entries.push([photoKey(seller.id),stickerId]);
        if(body.motion!==undefined || body.speed!==undefined){
          if(!validMotion(body))return NextResponse.json({error:"움직임과 속도를 확인해 주세요."},{status:400});
          entries.push([motionKey(seller.id),JSON.stringify({motion:body.motion,speed:body.speed})]);
        }
        if (body.shape !== undefined) {
          if (!alertShapes.some(([id]) => id === body.shape)) return NextResponse.json({ error: "알림 모양을 다시 선택해 주세요." }, { status: 400 });
          entries.push([shapeKey(seller.id), body.shape]);
        }
        await prisma.$transaction(entries.map(([key,value])=>prisma.setting.upsert({where:{key},create:{key,value},update:{value}})));
        invalidateHotCache("live-purchases:");
        await syncChannelOf(seller.id);
      }
      return await respond(seller);
    }

    if (isReadonlyPreview()) {
      return NextResponse.json({ error: "미리보기에서는 구매 알림 스티커만 저장할 수 있어요." }, { status: 409 });
    }

    if(body?.action==="viewer" && typeof body.viewer==="boolean"){
      const key=watchKey(seller.id),value=String(body.viewer);
      await prisma.setting.upsert({where:{key},create:{key,value},update:{value}});
      invalidateHotCache("live-purchases:");
      return respond(seller);
    }
    const data: { purchaseOverlayResetAt?: Date; purchaseOverlayToken?: string; purchaseOverlaySound?: boolean } = {};
    if (body?.action === "reset") data.purchaseOverlayResetAt = new Date();
    else if (body?.action === "regenerate") data.purchaseOverlayToken = newOverlayToken();
    else if (body?.action === "sound" && typeof body.sound === "boolean") data.purchaseOverlaySound = body.sound;
    else return NextResponse.json({ error: "알 수 없는 요청입니다." }, { status: 400 });

    const updated = await prisma.sellerProfile.update({
      where: { id: seller.id },
      data,
      select: { id: true, purchaseOverlayToken: true, purchaseOverlayResetAt: true, purchaseOverlaySound: true },
    });
    if (data.purchaseOverlaySound !== undefined) await syncChannelOf(seller.id);
    return await respond(updated);
  } catch (e: any) {
    console.error("[seller/purchase-overlay POST]", e?.message || e);
    return NextResponse.json({ error: "오버레이 설정을 저장하지 못했습니다." }, { status: 500 });
  }
}
