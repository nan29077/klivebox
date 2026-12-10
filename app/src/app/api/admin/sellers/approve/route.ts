import { forgetAccountState } from "@/lib/sessionGuard";
import { NextResponse } from "next/server";
import { auth } from "@/lib/auth";
import { prisma } from "@/lib/prisma";
import { isDefaultProfileAvatar, randomSellerAvatar } from "@/lib/defaults";
import { markSellerApproved } from "@/lib/sellerApproval";

export async function POST(request: Request) {
  const session = await auth();
  if (session?.user?.role !== "SUPER_ADMIN") {
    return NextResponse.json({ error: "권한이 없습니다." }, { status: 403 });
  }

  const { sellerId } = await request.json();
  if (!sellerId) {
    return NextResponse.json({ error: "라이브 셀러 ID가 필요합니다." }, { status: 400 });
  }

  const seller = await prisma.$transaction(async (tx) => {
    await tx.$queryRaw`SELECT id FROM users WHERE id = (SELECT userId FROM seller_profiles WHERE id = ${sellerId}) FOR UPDATE`;
    await tx.$queryRaw`SELECT id FROM seller_profiles WHERE id = ${sellerId} FOR UPDATE`;
    const profile = await tx.sellerProfile.findUnique({
      where: { id: sellerId },
      select: { id: true, userId: true, middleAdminId: true, user: { select: { role: true, isActive: true, avatar: true, image: true } } },
    });
    if (!profile || !profile.user.isActive || !["BUYER", "SELLER"].includes(profile.user.role)) return null;
    const user = profile.user;
    const assignAvatar = user.role === "BUYER" && !user.image && (!user.avatar || isDefaultProfileAvatar(user.avatar));
    await tx.user.update({ where: { id: profile.userId }, data: { role: "SELLER", managedByMiddleAdminId: profile.middleAdminId, ...(assignAvatar ? { avatar: randomSellerAvatar() } : {}) } });
    return tx.sellerProfile.update({ where: { id: sellerId }, data: { isApproved: true }, select: { id: true, userId: true } });
  });
  if (!seller) return NextResponse.json({ error: "승인할 수 있는 입점 신청을 찾지 못했습니다." }, { status: 409 });
  forgetAccountState(seller.userId);
  await markSellerApproved({ id: seller.id });

  return NextResponse.json({ success: true, seller });
}
