import { NextResponse } from "next/server";
import { auth } from "@/lib/auth";
import { prisma } from "@/lib/prisma";
import { PRODUCT_INPUT_MODE_VALUES, normalizeProductInputMode } from "@/lib/quickProduct";
import { influencerApiBlock } from "@/lib/influencerApiGuard";

export const dynamic = "force-dynamic";

/**
 * PATCH — 로그인한 셀러 본인의 주문서 상품등록방식(NONE/TEXT/QUICK) 변경.
 *
 * 셀러가 세 가지 방식을 직접 고른다. 관리자(/api/admin/seller-mode)에서도 동일하게 변경할 수 있다.
 */
export async function PATCH(request: Request) {
  try {
    const session = await auth();
    { const __inf = await influencerApiBlock(session); if (__inf) return __inf; }
    if (!session?.user?.id) {
      return NextResponse.json({ error: "로그인이 필요합니다." }, { status: 401 });
    }
    if ((session.user as any).role !== "SELLER") {
      return NextResponse.json({ error: "셀러만 이용할 수 있습니다." }, { status: 403 });
    }

    const body = await request.json().catch(() => ({}));
    const raw = String(body?.productInputMode ?? "").toUpperCase();
    if (!PRODUCT_INPUT_MODE_VALUES.includes(raw)) {
      return NextResponse.json({ error: "알 수 없는 입력 방식입니다." }, { status: 400 });
    }
    const seller = await prisma.sellerProfile.findUnique({
      where: { userId: session.user.id as string },
      select: { id: true },
    });
    if (!seller) {
      return NextResponse.json({ error: "셀러 정보를 찾을 수 없습니다." }, { status: 404 });
    }

    const updated = await prisma.sellerProfile.update({
      where: { id: seller.id },
      data: { productInputMode: raw },
      select: { productInputMode: true },
    });

    return NextResponse.json({
      success: true,
      mode: normalizeProductInputMode(updated.productInputMode),
    });
  } catch (e: any) {
    // 운영 장애 추적용 — Prisma 클라이언트가 스키마보다 낡으면
    // "Unknown field productInputMode" 류의 Validation 오류가 여기서 잡힌다.
    console.error("[seller/quick-products mode PATCH]", e?.name, e?.code ?? "", e?.message || e);
    return NextResponse.json({ error: "설정 변경에 실패했습니다." }, { status: 500 });
  }
}
