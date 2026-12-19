import { reopenProfile } from "@/lib/sellerReviews";
import { writeAdminNotifications } from "@/lib/notifications";
import { withSellerSlug } from "@/lib/sellerSlug";
import { NextResponse } from "next/server";
import { auth } from "@/lib/auth";
import { prisma } from "@/lib/prisma";
import { PARTNER_ENABLED } from "@/lib/accountLabels";
import { setSellerTag } from "@/lib/agency";

export const dynamic = "force-dynamic";

// 구매자가 "셀러로 입점 신청" — 현재 계정에 승인 대기(SellerProfile.isApproved=false) 셀러 신청을 생성.
// 셀러 가입 승인 메뉴에서 승인하면 기존 구매자 계정을 셀러로 전환한다.
export async function POST() {
  const session = await auth();
  if (!session?.user?.id) {
    return NextResponse.json(
      { error: "로그인이 필요합니다." },
      { status: 401 },
    );
  }
  const role = session.user.role;
  if (role !== "BUYER") {
    return NextResponse.json(
      { error: "시청자 회원만 라이브 셀러 입점 신청이 가능합니다." },
      { status: 400 },
    );
  }

  const user = await prisma.user.findUnique({
    where: { id: session.user.id },
    select: {
      id: true,
      name: true,
      email: true,
    },
  });
  if (!user)
    return NextResponse.json(
      { error: "계정을 찾을 수 없습니다." },
      { status: 404 },
    );

  const applied = await withSellerSlug(user.email || "seller", (slug) =>
    prisma.$transaction(async (tx) => {
      await tx.$queryRaw`SELECT id FROM users WHERE id = ${user.id} FOR UPDATE`;
      const current = await tx.user.findUnique({
        where: { id: user.id },
        select: {
          isActive: true,
          role: true,
          sellerProfile: { select: { id: true, isApproved: true } },
        },
      });
      if (!current?.isActive || current.role !== "BUYER") return false;
      if (await tx.kliveboxAgencyAccount.count({ where: { userId: user.id } }))
        return false;
      if (
        await tx.accountApplication.count({
          where: { userId: user.id, status: "PENDING" },
        })
      )
        return false;
      if (current.sellerProfile) {
        const hold = await tx.sellerReview.findUnique({
          where: { heldSellerId: current.sellerProfile.id },
        });
        if (!hold || current.sellerProfile.isApproved)
          return { alreadyApplied: true, approved: current.sellerProfile.isApproved };
        await reopenProfile(tx, user.id, current.sellerProfile.id, hold.id);
        return true;
      }
      await tx.sellerProfile.create({
        data: {
          userId: user.id,
          slug,
          shopName: `${user.name}의 샵`,
          isApproved: false,
        },
      });
      if (PARTNER_ENABLED)
        await setSellerTag(tx, user.id, {
          occupation: "라이브 커머스 셀러",
          agencyId: null,
        });
      await writeAdminNotifications(tx, {
        type: "system",
        title: "셀러 입점 신청",
        message: "구매자가 라이브 셀러 입점을 신청했습니다.",
        linkUrl: "/admin/seller-approvals",
      });
      return true;
    }),
  );
  if (typeof applied === "object")
    return NextResponse.json(
      {
        ...applied,
        error: applied.approved
          ? "이미 승인된 라이브 셀러입니다."
          : "이미 입점 신청이 접수되어 승인을 기다리고 있습니다.",
      },
      { status: 409 },
    );
  if (!applied)
    return NextResponse.json(
      { error: "회원 상태 또는 기존 입점 신청을 확인해 주세요." },
      { status: 409 },
    );

  return NextResponse.json({
    success: true,
    message:
      "라이브 셀러 입점 신청이 접수되었습니다. 관리자 승인 후 라이브 셀러 기능을 이용할 수 있습니다.",
  });
}
