import { NextRequest, NextResponse } from "next/server";
import { prisma } from "@/lib/prisma";
import { mallDemo, mallErrorResponse, requireSeller } from "@/lib/mall/server";
import { MallError, sellerEffectiveRates } from "@/lib/mall/core";
import {
  createDesignCoupon,
  listCouponInvites,
  revokeDesignCoupon,
  recordCouponDelivery,
} from "@/lib/mall/coupon-studio";
import { isReadonlyPreview } from "@/lib/izbeau/readonly";
export const dynamic = "force-dynamic";
const headers = { "Cache-Control": "private, no-store" };
async function writable() {
  if (isReadonlyPreview() || (await mallDemo()))
    throw new MallError(
      "미리보기에서는 디자인만 확인할 수 있어요. 실제 쿠폰은 발급·회수하지 않아요.",
      409,
    );
}
export async function GET(req: NextRequest) {
  try {
    const { seller } = await requireSeller();
    if (await mallDemo())
      return NextResponse.json(
        {
          demo: true,
          issuerName: seller.shopName,
          discountRate: 10,
          items: [],
          page: 1,
          take: 20,
          total: 0,
          summary: { issued: 0, used: 0 },
        },
        { headers },
      );
    const [data, rates] = await Promise.all([
      listCouponInvites(prisma, {
        sellerId: seller.id,
        page: Number(req.nextUrl.searchParams.get("page")) || 1,
      }),
      sellerEffectiveRates(prisma, seller.id),
    ]);
    return NextResponse.json(
      {
        ...data,
        demo: isReadonlyPreview(),
        issuerName: seller.shopName,
        discountRate: rates.discountRate,
      },
      { headers },
    );
  } catch (e) {
    return mallErrorResponse(e);
  }
}
export async function POST(req: NextRequest) {
  try {
    const { user, seller } = await requireSeller();
    await writable();
    const result = await createDesignCoupon(
      prisma,
      { userId: user.id, sellerId: seller.id, shopName: seller.shopName },
      await req.json().catch(() => {
        throw new MallError("입력 내용을 확인해 주세요.");
      }),
    );
    return NextResponse.json(result, {
      status: result.reused ? 200 : 201,
      headers,
    });
  } catch (e) {
    return mallErrorResponse(e);
  }
}
export async function PATCH(req: NextRequest) {
  try {
    const { seller } = await requireSeller();
    await writable();
    const b = await req.json().catch(() => {
      throw new MallError("입력 내용을 확인해 주세요.");
    });
    if (!b || typeof b !== "object")
      throw new MallError("입력 내용을 확인해 주세요.");
    if (b.action)
      return NextResponse.json(
        await recordCouponDelivery(
          prisma,
          seller.id,
          String(b.id ?? ""),
          String(b.action),
        ),
        { headers },
      );
    return NextResponse.json(
      await revokeDesignCoupon(prisma, seller.id, String(b.id ?? "")),
      { headers },
    );
  } catch (e) {
    return mallErrorResponse(e);
  }
}
