import { NextResponse } from "next/server";
import { auth } from "@/lib/auth";
import { prisma } from "@/lib/prisma";
import { cleanPayMethods, parseEnabledPayMethods } from "@/lib/payMethods";
import { isAronReady } from "@/lib/aron";

export const dynamic = "force-dynamic";

/**
 * 셀러가 구매자 결제창에 노출할 결제수단.
 * 해외결제(알리·유니온)는 저장은 되지만, 아론 설정이 끝나기 전엔 결제창에 나오지 않는다 — lib/payMethods.ts
 */

async function requireSeller() {
  const session = await auth();
  if (!session?.user?.id) {
    return { error: NextResponse.json({ error: "로그인이 필요합니다." }, { status: 401 }) };
  }
  if ((session.user as any).role !== "SELLER") {
    return { error: NextResponse.json({ error: "셀러만 이용할 수 있습니다." }, { status: 403 }) };
  }
  const profile = await prisma.sellerProfile.findUnique({
    where: { userId: session.user.id as string },
    select: { id: true, enabledPayMethods: true },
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
      enabledPayMethods: parseEnabledPayMethods(profile!.enabledPayMethods),
      // false 면 화면에서 해외결제를 '준비중'으로 보여준다 (키·SID·환율 미설정)
      foreignReady: await isAronReady(),
    });
  } catch (e: any) {
    console.error("[seller/payment-methods GET]", e?.message || e);
    return NextResponse.json({ error: "설정을 불러오지 못했습니다." }, { status: 500 });
  }
}

/** body: { enabledPayMethods: string[] } — 사용 가능한 결제수단이 최소 1개 있어야 한다. */
export async function PATCH(request: Request) {
  try {
    const { profile, error } = await requireSeller();
    if (error) return error;

    const body = await request.json().catch(() => ({}));
    const cleaned = cleanPayMethods(body?.enabledPayMethods);
    if (cleaned.length === 0) {
      return NextResponse.json(
        { error: "결제수단을 하나 이상 선택해 주세요." },
        { status: 400 },
      );
    }

    await prisma.sellerProfile.update({
      where: { id: profile!.id },
      data: { enabledPayMethods: JSON.stringify(cleaned) },
    });

    return NextResponse.json({ success: true, enabledPayMethods: cleaned });
  } catch (e: any) {
    console.error("[seller/payment-methods PATCH]", e?.message || e);
    return NextResponse.json({ error: "설정을 저장하지 못했습니다." }, { status: 500 });
  }
}
