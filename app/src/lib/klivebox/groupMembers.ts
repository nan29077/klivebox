import { prisma } from "@/lib/prisma";
import { groupSessionBuyer } from "./groupAuth";
import { buyerCoupon } from "./group";

export async function groupViewer(store: { sellerId: string; coupon: string }, invited = false) {
  const id=groupSessionBuyer(store.sellerId);
  if (!id) return null;
  const member=await prisma.groupMember.findUnique({where:{sellerId_userId:{sellerId:store.sellerId,userId:id}},
    include:{user:{select:{id:true,name:true,isActive:true,role:true}}}});
  if (!member?.user.isActive || member.user.role!=="BUYER") return null;
  // 한 번 셀러 쿠폰·초대 링크로 들어온 회원은 다음 방문에도 공동구매가를 받는다(2026-12-17 구영 님 결정).
  return {user:member.user,member,coupon:buyerCoupon(invited)===store.coupon || Boolean(member.couponUsedAt && !member.blocked)};
}

export async function joinGroupStore(sellerId: string, userId: string, coupon: boolean) {
  const now = new Date();
  const key = { sellerId, userId };
  // 중복 방문과 OAuth 재시도에서도 같은 몰 회원 기록을 쓴다.
  await prisma.groupMember.createMany({ data: { ...key, couponUsedAt: coupon ? now : undefined }, skipDuplicates: true });
  await prisma.groupMember.updateMany({ where: { ...key, blocked: false }, data: { lastVisitAt: now } });
  if (coupon) await prisma.groupMember.updateMany({ where: { ...key, blocked: false, couponUsedAt: null }, data: { couponUsedAt: now } });
  return prisma.groupMember.findUniqueOrThrow({ where: { sellerId_userId: key } });
}
