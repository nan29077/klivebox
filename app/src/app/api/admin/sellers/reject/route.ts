import { NextResponse } from "next/server";
import { auth } from "@/lib/auth";
import { prisma } from "@/lib/prisma";

export async function POST(request: Request) {
  const session = await auth();
  if (session?.user?.role !== "SUPER_ADMIN") {
    return NextResponse.json({ error: "권한이 없습니다." }, { status: 403 });
  }

  const { sellerId } = await request.json();
  if (!sellerId) {
    return NextResponse.json({ error: "라이브 셀러 ID가 필요합니다." }, { status: 400 });
  }

  const result = await prisma.$transaction(async (tx) => {
    await tx.$queryRaw`SELECT id FROM users WHERE id = (SELECT userId FROM seller_profiles WHERE id = ${sellerId}) FOR UPDATE`;
    await tx.$queryRaw`SELECT id FROM seller_profiles WHERE id = ${sellerId} FOR UPDATE`;
    const seller = await tx.sellerProfile.findUnique({
      where: { id: sellerId },
      select: {
        userId: true, isApproved: true, user: { select: { role: true, _count: { select: { orders: true, addresses: true } } } },
        _count: { select: { shopProducts: true, orders: true } },
      },
    });
    if (!seller) return { error: "라이브 셀러를 찾을 수 없습니다.", status: 404 };
    if (seller.isApproved || seller._count.shopProducts || seller._count.orders)
      return { error: "승인되었거나 활동 이력이 있는 셀러입니다.", status: 409 };
    if (!["BUYER", "SELLER"].includes(seller.user.role))
      return { error: "회원 역할을 확인해 주세요.", status: 409 };

    if (seller.user.role === "SELLER" && (seller.user._count.orders || seller.user._count.addresses ||
        await tx.mallMember.findUnique({ where: { userId: seller.userId }, select: { userId: true } }) ||
        await tx.socialOrder.findFirst({ where: { buyerUserId: seller.userId }, select: { id: true } })))
      return { error: "구매 활동이 있는 계정입니다. 회원 관리에서 확인해 주세요.", status: 409 };
    await tx.mallSellerTag.deleteMany({ where: { userId: seller.userId } });
    if (seller.user.role === "BUYER") {
      await tx.sellerProfile.delete({ where: { id: sellerId } });
    } else {
      await tx.sellerdaAgencySellerReg.deleteMany({ where: { userId: seller.userId } });
      await tx.user.delete({ where: { id: seller.userId } });
    }
    return null;
  });
  if (result) return NextResponse.json({ error: result.error }, { status: result.status });
  return NextResponse.json({ success: true });
}
