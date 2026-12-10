import type { Prisma } from "@/generated/prisma";

export const withdrawnEmail = (id: string) => `withdrawn.${id}@deleted.klivebox.example`;

// 예전에 탈퇴한 구매회원의 미승인 신청도 목록과 통계에서 함께 제외한다.
export const withdrawnSellerApplication: Prisma.SellerProfileWhereInput = {
  isApproved: false,
  user: { role: "BUYER", isActive: false, email: { startsWith: "withdrawn.", endsWith: "@deleted.klivebox.example" } },
};

export async function releaseBuyerMembership(tx: Prisma.TransactionClient, userId: string) {
  await tx.sellerSubscription.deleteMany({ where: { userId } });
  await tx.mallMember.updateMany({
    where: { userId },
    data: { phone: null, phoneSource: null, entryType: "NONE", captainSellerId: null, sellerCodeId: null, inviterUserId: null, benefitRevokedAt: new Date() },
  });
}

/** 과거에 탈퇴하면서 번호가 남은 계정인지 확인한다. 이용 정지나 휴면 계정의 번호는 보호한다. */
export async function mallPhoneOwner(db: Prisma.TransactionClient, phone: string, userId: string) {
  const member = await db.mallMember.findUnique({ where: { phone }, select: { userId: true } });
  if (!member || member.userId === userId) return null;
  const owner = await db.user.findUnique({ where: { id: member.userId }, select: { email: true, isActive: true } });
  return { userId: member.userId, withdrawn: owner?.isActive === false && owner.email === withdrawnEmail(member.userId) };
}
