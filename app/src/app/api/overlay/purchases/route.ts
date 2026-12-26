import { NextResponse } from "next/server";
import { prisma } from "@/lib/prisma";
import { OVERLAY_TOKEN_LENGTH } from "@/lib/gameSecrets";
import { getOverlayPurchases, purchaseDesign, overlaySince } from "@/lib/purchaseOverlay";

export const dynamic = "force-dynamic";

/**
 * GET /api/overlay/purchases?k=셀러전용열쇠 — OBS 구매 알림·구매 리스트 오버레이가 1~2초마다 부른다.
 *
 * OBS 브라우저 소스는 로그인 세션이 없으므로 주소의 열쇠로만 셀러를 찾는다.
 * 열쇠가 틀리면 어떤 셀러인지도 알려주지 않고 404 로 끝낸다.
 */
export async function GET(request: Request) {
  const k = new URL(request.url).searchParams.get("k") ?? "";
  if (k.length !== OVERLAY_TOKEN_LENGTH) {
    return NextResponse.json({ error: "오버레이 주소가 올바르지 않습니다." }, { status: 404 });
  }

  try {
    const seller = await prisma.sellerProfile.findUnique({
      where: { purchaseOverlayToken: k },
      select: { id: true, purchaseOverlayResetAt: true, purchaseOverlaySound: true },
    });
    if (!seller) {
      return NextResponse.json({ error: "오버레이 주소가 올바르지 않습니다." }, { status: 404 });
    }

    const since = overlaySince(seller.purchaseOverlayResetAt);
    const [purchases, {stickerId,motion,speed,shape}] = await Promise.all([getOverlayPurchases(seller.id, since), purchaseDesign(seller.id)]);

    return NextResponse.json(
      {
        sound: seller.purchaseOverlaySound,
        stickerId, motion, speed, shape,
        // 리스트를 비운 시각 — 바뀌면 오버레이가 화면의 리스트를 새로 그린다
        resetAt: since.toISOString(),
        purchases,
      },
      { headers: { "Cache-Control": "no-store" } },
    );
  } catch (e: any) {
    console.error("[overlay/purchases GET]", e?.message || e);
    return NextResponse.json({ error: "구매 내역을 불러오지 못했습니다." }, { status: 500 });
  }
}
