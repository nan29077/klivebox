import { NextResponse } from "next/server";
import { auth } from "@/lib/auth";
import { prisma } from "@/lib/prisma";
import { cleanFreeShippingThreshold } from "@/lib/quickProductShipping";
import { influencerApiBlock } from "@/lib/influencerApiGuard";

export const dynamic = "force-dynamic";

/**
 * 셀러의 배송 설정.
 *
 * 지금은 조건부 무료배송 기준액 하나뿐이다.
 * 상품별 배송비는 간편상품 쪽에서 관리하고, 여기서는 "얼마 이상이면 무료" 만 정한다.
 */

async function requireSeller() {
  const session = await auth();
  if (await influencerApiBlock(session)) return { error: NextResponse.json({ error: "셀러 승인 후 이용할 수 있어요." }, { status: 403 }) };
  if (!session?.user?.id) {
    return { error: NextResponse.json({ error: "로그인이 필요합니다." }, { status: 401 }) };
  }
  if ((session.user as any).role !== "SELLER") {
    return { error: NextResponse.json({ error: "셀러만 이용할 수 있습니다." }, { status: 403 }) };
  }
  const profile = await prisma.sellerProfile.findUnique({
    where: { userId: session.user.id as string },
    select: { id: true, freeShippingThreshold: true },
  });
  if (!profile) {
    return { error: NextResponse.json({ error: "셀러 정보를 찾을 수 없습니다." }, { status: 404 }) };
  }
  return { profile };
}

export async function GET() {
  try {
    const { profile, error } = await requireSeller();
    if (error) return error;
    return NextResponse.json({
      freeShippingThreshold: profile!.freeShippingThreshold ?? null,
    });
  } catch (e: any) {
    console.error("[seller/shipping-settings GET]", e?.message || e);
    return NextResponse.json({ error: "설정을 불러오지 못했습니다." }, { status: 500 });
  }
}

/**
 * body: { freeShippingThreshold: number | null }
 *
 * 빈 값·0 을 보내면 조건부 무료를 끈다.
 * 0 을 그대로 저장하면 "0원 이상이면 무료" 가 되어 전부 공짜가 되므로,
 * cleanFreeShippingThreshold 가 0 이하를 null 로 바꿔 준다.
 */
export async function PATCH(request: Request) {
  try {
    const { profile, error } = await requireSeller();
    if (error) return error;

    const body = await request.json().catch(() => ({}));
    if (!("freeShippingThreshold" in (body ?? {}))) {
      return NextResponse.json({ error: "변경할 내용이 없습니다." }, { status: 400 });
    }

    const raw = body.freeShippingThreshold;
    const value = cleanFreeShippingThreshold(raw);
    // 끄려는 의도(빈 값·0·null)가 아닌데 값이 걸러졌다면 잘못 입력한 것이다.
    const wantsOff = raw === null || raw === undefined || raw === "" || Number(raw) === 0;
    if (value === null && !wantsOff) {
      return NextResponse.json(
        { error: "무료배송 기준 금액을 올바르게 입력해 주세요." },
        { status: 400 },
      );
    }

    const updated = await prisma.sellerProfile.update({
      where: { id: profile!.id },
      data: { freeShippingThreshold: value },
      select: { freeShippingThreshold: true },
    });

    return NextResponse.json({
      success: true,
      freeShippingThreshold: updated.freeShippingThreshold ?? null,
    });
  } catch (e: any) {
    console.error("[seller/shipping-settings PATCH]", e?.message || e);
    return NextResponse.json({ error: "설정을 저장하지 못했습니다." }, { status: 500 });
  }
}
