import { auth } from "@/lib/auth";
import { prisma } from "@/lib/prisma";
import { redirect } from "next/navigation";
import { cookies, headers } from "next/headers";
import { cache } from "react";

export function shopPath(slug: string) { return "/group/" + encodeURIComponent(slug); }
export const groupCookie = "klb-group-entry";
export function entryCookie(slug: string) {
  return { name: groupCookie, path: shopPath(slug), httpOnly: true, sameSite: "lax" as const, secure: headers().get("x-forwarded-proto") === "https" || process.env.AUTH_URL?.startsWith("https://") === true };
}
export function buyerCoupon(invited: boolean) { return invited ? cookies().get(groupCookie)?.value || "" : ""; }
export const publicStore = cache((slug: string) => prisma.groupStore.findFirst({
  where: { seller: { slug, isApproved: true, user: { isActive: true } } },
  include: { seller: { select: { slug: true, shopName: true, shopDescription: true, shopThemeColor: true, shopLogo: true, csHours:true, user: { select: { id: true, avatar: true, gender: true } } } } }
}));
export async function myGroupStore() {
  const session = await auth();
  if (!session?.user) redirect("/auth/login?for=business");
  const store = await prisma.groupStore.findFirst({
    where: { seller: { userId: session.user.id, isApproved: true, user: { isActive: true } } },
    include: { seller: { include: { user: { select: { id: true, avatar: true, gender: true } } } } }
  });
  if (!store || session.user.role !== "GROUP_SELLER") redirect("/");
  return store;
}
