import { NextRequest, NextResponse } from "next/server";
import { entryCookie, publicStore, shopPath } from "@/lib/klivebox/group";
import { groupSessionBuyer } from "@/lib/klivebox/groupAuth";
import { prisma } from "@/lib/prisma";

export const dynamic = "force-dynamic";
export async function GET(req: NextRequest, { params }: { params: { slug: string; code: string } }) {
  const store = await publicStore(params.slug);
  const valid = !!store && params.code.toUpperCase() === store.coupon;
  const destination = shopPath(params.slug) + (valid ? "?via=invite" : "?error=coupon");
  const res = new NextResponse(null, { status: 303, headers: { Location: destination } });
  res.headers.set("Cache-Control", "private, no-store");
  res.headers.set("Referrer-Policy", "no-referrer");
  if (valid) {
    res.cookies.set({ ...entryCookie(params.slug), value: store.coupon });
    const userId=groupSessionBuyer(store.sellerId);
    if (userId) await prisma.groupMember.updateMany({
      where:{sellerId:store.sellerId,userId,blocked:false,couponUsedAt:null},data:{couponUsedAt:new Date()}
    });
  }
  return res;
}
