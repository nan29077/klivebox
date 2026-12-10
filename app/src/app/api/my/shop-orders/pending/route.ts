import { NextResponse } from "next/server";
import { auth } from "@/lib/auth";
import { prisma } from "@/lib/prisma";

export const dynamic = "force-dynamic";

/**
 * GET: 구매자가 '지금 할 일이 있는' 주문서 건수.
 *
 * 셀러가 금액을 확정했는데 아직 입금·결제하지 않은 건을 센다.
 * 하단 메뉴에 숫자를 띄워, 금액이 정해진 걸 못 보고 지나치지 않게 한다.
 *
 * 자주 불리는 값이라 건수만 센다(목록은 내려주지 않는다).
 */
export async function GET(request: Request) {
  try {
    const session = await auth();
    if (!session?.user?.id) return NextResponse.json({ count: 0 });

    // 셀러샵 안에서는 그 샵 주문서만 센다 (셀러샵 하단 메뉴 배지용)
    const slug = (new URL(request.url).searchParams.get("slug") || "").trim();
    const seller = slug
      ? await prisma.sellerProfile.findUnique({ where: { slug }, select: { id: true } })
      : null;
    if (slug && !seller) return NextResponse.json({ count: 0 });

    // SQL 에서 NULL <> 'X' 는 참이 아니라 NULL 이다.
    // 그냥 NOT 을 쓰면 값이 비어 있는 행(대부분의 주문서)이 통째로 빠진다.
    // 그래서 "값이 없거나 그 값이 아니다" 를 항목마다 풀어 쓴다.
    const count = await prisma.socialOrder.count({
      where: {
        buyerUserId: session.user.id as string,
        ...(seller ? { sellerId: seller.id } : {}),
        // 금액이 정해진 건만 — 아직 안 정해졌으면 구매자가 할 일이 없다
        amount: { gt: 0 },
        AND: [
          // 아직 돈이 안 들어간 건
          { OR: [{ paymentStatus: null }, { NOT: { paymentStatus: "PAID" } }] },
          { OR: [{ status: null }, { NOT: { status: "CONFIRMED" } }] },
          // 취소된 건 제외
          { OR: [{ cancelStatus: null }, { NOT: { cancelStatus: "COMPLETED" } }] },
        ],
      },
    });

    return NextResponse.json({ count });
  } catch {
    // 배지는 부가 정보다 — 실패해도 화면이 깨지면 안 된다
    return NextResponse.json({ count: 0 });
  }
}
