import { NextRequest, NextResponse } from "next/server";
import { prisma } from "@/lib/prisma";
import { mallErrorResponse, requireSuperAdmin } from "@/lib/mall/server";
import {
  couponUsageOrders,
  listCodePerformance,
  listCouponInvites,
} from "@/lib/mall/coupon-studio";
export const dynamic = "force-dynamic";
export async function GET(req: NextRequest) {
  try {
    await requireSuperAdmin();
    const s = req.nextUrl.searchParams,
      opts = {
        page: Number(s.get("page")) || 1,
        q: s.get("q") ?? "",
        status: s.get("status") ?? "",
      };
    if (s.get("inviteId") || s.get("codeId"))
      return NextResponse.json(
        await couponUsageOrders(prisma, {
          inviteId: s.get("inviteId") || undefined,
          codeId: s.get("codeId") || undefined,
          page: opts.page,
        }),
        { headers: { "Cache-Control": "private, no-store" } },
      );
    const data =
      s.get("view") === "codes"
        ? await listCodePerformance(prisma, opts)
        : await listCouponInvites(prisma, opts);
    return NextResponse.json(data, {
      headers: { "Cache-Control": "private, no-store" },
    });
  } catch (e) {
    return mallErrorResponse(e);
  }
}
