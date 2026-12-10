"use server";

import { redirect } from "next/navigation";
import { cookies } from "next/headers";
import { entryCookie, shopPath } from "@/lib/klivebox/group";
import { prisma } from "@/lib/prisma";
import { groupSessionBuyer } from "@/lib/klivebox/groupAuth";

export async function redeemCoupon(form: FormData) {
  const slug = String(form.get("slug") || "").slice(0, 150);
  const code = String(form.get("code") || "").trim().toUpperCase();
  const store = /^[A-F0-9]{18}$/.test(code) ? await prisma.groupStore.findFirst({
    where: { coupon: code, seller: { ...(slug ? { slug } : {}), isApproved: true, user: { isActive: true } } },
    select: { sellerId: true, seller: { select: { slug: true } } }
  }) : null;
  if (!store) redirect((slug ? shopPath(slug) : "/group") + "?error=coupon");
  cookies().set({ ...entryCookie(store.seller.slug), value: code });
  const userId=groupSessionBuyer(store.sellerId);
  if (userId) await prisma.groupMember.updateMany({
    where: { sellerId:store.sellerId, userId, blocked:false, couponUsedAt:null }, data: {couponUsedAt:new Date()}
  });
  redirect(shopPath(store.seller.slug) + "?via=invite");
}
