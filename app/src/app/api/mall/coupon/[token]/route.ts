import { NextResponse } from "next/server";
import { prisma } from "@/lib/prisma";
import { getPublicCoupon } from "@/lib/mall/coupon-studio";
export const dynamic = "force-dynamic";
export async function GET(
  _req: Request,
  { params }: { params: { token: string } },
) {
  const headers = {
    "Cache-Control": "private, no-store",
    "X-Robots-Tag": "noindex, nofollow",
    "Referrer-Policy": "no-referrer",
  };
  try {
    const coupon = await getPublicCoupon(prisma, params.token);
    if (!coupon)
      return NextResponse.json(
        { error: "쿠폰을 찾을 수 없어요. 발급자에게 확인해 주세요." },
        { status: 404, headers },
      );
    return NextResponse.json(coupon, { headers });
  } catch {
    return NextResponse.json(
      { error: "쿠폰을 불러오지 못했어요. 잠시 뒤 다시 확인해 주세요." },
      { status: 503, headers },
    );
  }
}
