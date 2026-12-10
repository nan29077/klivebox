import { NextResponse } from "next/server";
import { auth } from "@/lib/auth";
import { prisma } from "@/lib/prisma";
import { influencerApiBlock } from "@/lib/influencerApiGuard";

export const dynamic = "force-dynamic";

/**
 * PUT — 이 간편 상품을 볼 수 있는 구매자 목록을 통째로 교체한다.
 *
 * body: { isAllFans?: boolean, buyerUserIds: string[] }
 *  - isAllFans = true 로 바꾸면 지정 목록은 비운다(전체 팬 공개).
 */
export async function PUT(
  request: Request,
  { params }: { params: Promise<{ id: string }> | { id: string } },
) {
  try {
    const { id } = await Promise.resolve(params);

    const session = await auth();
    { const __inf = await influencerApiBlock(session); if (__inf) return __inf; }
    if (!session?.user?.id) {
      return NextResponse.json({ error: "로그인이 필요합니다." }, { status: 401 });
    }
    if ((session.user as any).role !== "SELLER") {
      return NextResponse.json({ error: "셀러만 이용할 수 있습니다." }, { status: 403 });
    }

    const product = await prisma.sellerQuickProduct.findUnique({
      where: { id },
      select: { id: true, sellerId: true },
    });
    if (!product) {
      return NextResponse.json({ error: "상품을 찾을 수 없습니다." }, { status: 404 });
    }
    if (product.sellerId !== session.user.id) {
      return NextResponse.json({ error: "권한이 없습니다." }, { status: 403 });
    }

    const body = await request.json().catch(() => ({}));
    const isAllFans = body?.isAllFans === true;

    // 존재하는 사용자만 남긴다 — 없는 id 가 섞이면 FK 오류로 전체가 실패한다.
    const requested: string[] = Array.isArray(body?.buyerUserIds)
      ? [...new Set(body.buyerUserIds.map((v: unknown) => String(v ?? "").trim()).filter(Boolean))].slice(0, 500) as string[]
      : [];
    const buyerIds = isAllFans
      ? []
      : requested.length
        ? (
            await prisma.user.findMany({
              where: { id: { in: requested } },
              select: { id: true },
            })
          ).map((u) => u.id)
        : [];

    if (!isAllFans && buyerIds.length === 0) {
      return NextResponse.json(
        { error: "공개할 구매자를 한 명 이상 선택하거나 전체 크루 공개로 설정해 주세요." },
        { status: 400 },
      );
    }

    // 통째 교체 — 부분 실패로 목록이 어중간하게 남지 않도록 트랜잭션으로 묶는다.
    await prisma.$transaction([
      prisma.sellerQuickProductFan.deleteMany({ where: { quickProductId: id } }),
      ...(buyerIds.length
        ? [
            prisma.sellerQuickProductFan.createMany({
              data: buyerIds.map((buyerUserId) => ({ quickProductId: id, buyerUserId })),
            }),
          ]
        : []),
      prisma.sellerQuickProduct.update({ where: { id }, data: { isAllFans } }),
    ]);

    const fans = await prisma.sellerQuickProductFan.findMany({
      where: { quickProductId: id },
      select: {
        buyerUserId: true,
        buyer: { select: { name: true, email: true, phone: true } },
      },
    });

    return NextResponse.json({
      success: true,
      isAllFans,
      fans: fans.map((f) => ({
        userId: f.buyerUserId,
        name: f.buyer?.name ?? "(탈퇴 회원)",
        email: f.buyer?.email ?? null,
        phone: f.buyer?.phone ?? null,
      })),
    });
  } catch (e: any) {
    console.error("[seller/quick-products fans PUT]", e?.message || e);
    return NextResponse.json({ error: "공개 대상 저장에 실패했습니다." }, { status: 500 });
  }
}
