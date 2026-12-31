import { NextResponse } from "next/server";
import { auth } from "@/lib/auth";
import { prisma } from "@/lib/prisma";
import { partnerPendingResponse } from "@/lib/partnerSignup";

// 파트너 권한 + 본인 middleAdminId 확인 헬퍼
async function requireMiddleAdmin() {
  const session = await auth();
  const role = session?.user?.role;
  const middleAdminId = session?.user?.middleAdminId as string | undefined;
  if (role !== "MIDDLE_ADMIN" || !middleAdminId) {
    return { error: NextResponse.json({ error: "권한이 없습니다." }, { status: 403 }) };
  }
  return { middleAdminId };
}

// 금액 파싱: 비어있으면 null, 음수/NaN도 null 처리
function toMoneyOrNull(value: any): number | null {
  if (value === undefined || value === null || value === "") return null;
  const n = parseFloat(String(value));
  return isNaN(n) || n < 0 ? null : n;
}

// GET: 본인 소속 브랜드 상품 + 파트너가 직접 등록한 상품 목록 (가격 설정/공개 관리용)
export async function GET() {
  const guard = await requireMiddleAdmin();
  if ("error" in guard) return guard.error;

  const products = await prisma.product.findMany({
    where: {
      isActive: true,
      OR: [
        { brand: { middleAdminId: guard.middleAdminId } },
        // 파트너가 직접 등록한 상품(브랜드 없음) — 상품 관리 화면(page.tsx)과 같은 기준 (2026-11-27)
        { middleAdminId: guard.middleAdminId, brandId: null, sellerId: null },
      ],
    },
    include: {
      brand: { select: { brandName: true } },
      category: { select: { name: true } },
    },
    orderBy: { createdAt: "desc" },
    take: 3000, // 상품이 300개를 넘으면 오래된 상품을 찾거나 고칠 수 없었다
  });

  return NextResponse.json({
    products: products.map((p) => ({
      id: p.id,
      name: p.name,
      thumbnail: p.thumbnail,
      brandName: p.brand?.brandName || null,
      categoryName: p.category?.name || null,
      supplyPrice: p.supplyPrice != null ? Number(p.supplyPrice) : null,
      basePrice: Number(p.basePrice),
      middleAdminMargin: p.middleAdminMargin != null ? Number(p.middleAdminMargin) : null,
      isApproved: p.isApproved, // 셀러 공개 여부
      createdAt: p.createdAt,
    })),
  });
}

// POST: 상품 가격(판매가/마진) 설정
// body: { productId, basePrice?, middleAdminMargin?, confirmReapproval? }
// 참고: isApproved(셀러 공개 여부)를 true 로 바꾸는 것은 최고관리자만 가능
// 파트너가 직접 등록한 상품(2026-11-27):
//  - 판매가·마진을 바꿀 수 있다. 승인된 상품의 가격을 바꾸면 다시 '최고관리자 승인 대기'가 된다(isApproved=false).
//  - 승인 대기 동안에는 주문이 막히므로(lib/productAccess) 판매 중 셀러·예정 라이브가 있으면 confirmReapproval=true 로 한 번 더 확인받는다.
//  - 지금 방송 중인 라이브에 올라간 상품은 방송이 끝날 때까지 가격을 바꿀 수 없다.
export async function POST(request: Request) {
  const guard = await requireMiddleAdmin();
  if ("error" in guard) return guard.error;
  { const __pend = await partnerPendingResponse({ user: { role: "MIDDLE_ADMIN", middleAdminId: guard.middleAdminId } }); if (__pend) return __pend; } // 승인 전 파트너 막기(K 라이브 박스)

  try {
    const body = await request.json();
    const { productId, basePrice, middleAdminMargin } = body;

    if (!productId) {
      return NextResponse.json({ error: "productId는 필수입니다." }, { status: 400 });
    }

    // 본인 소속 브랜드의 상품이거나, 본인이 직접 등록한 상품(브랜드·셀러 없음)인지 확인
    const product = await prisma.product.findUnique({
      where: { id: String(productId) },
      include: { brand: { select: { middleAdminId: true } } },
    });
    const isOwn = !!product && !product.brandId && !product.sellerId && product.middleAdminId === guard.middleAdminId;
    if (!product || (!isOwn && product.brand?.middleAdminId !== guard.middleAdminId)) {
      return NextResponse.json({ error: "이 상품에 대한 권한이 없습니다." }, { status: 403 });
    }

    const data: any = {};

    // 판매가 설정
    const parsedBasePrice = toMoneyOrNull(basePrice);
    if (basePrice !== undefined) {
      if (parsedBasePrice === null) {
        return NextResponse.json({ error: "유효한 판매가를 입력해주세요." }, { status: 400 });
      }
      data.basePrice = parsedBasePrice;
    }

    // 마진 설정 (직접 입력) — 음수는 조용히 null 처리하지 않고 명시적으로 거부
    if (middleAdminMargin !== undefined && middleAdminMargin !== null && middleAdminMargin !== "") {
      const m = parseFloat(String(middleAdminMargin));
      if (isNaN(m) || m < 0) {
        return NextResponse.json({ error: "마진은 0 이상의 숫자여야 합니다." }, { status: 400 });
      }
    }
    if (middleAdminMargin !== undefined) {
      data.middleAdminMargin = toMoneyOrNull(middleAdminMargin);
    }

    if (Object.keys(data).length === 0) {
      return NextResponse.json({ error: "변경할 내용이 없습니다." }, { status: 400 });
    }

    // 저장 후 최종 상태 기준 검증 — 판매가<공급가 역전, 판매가≠공급가+마진 불일치 차단
    // (구버전 화면·직접 호출 등 어떤 경로로 와도 어긋난 가격이 저장되지 않도록 서버에서 막는다)
    const supply = product.supplyPrice != null ? Number(product.supplyPrice) : null;
    if (supply != null) {
      const finalBase = data.basePrice !== undefined ? data.basePrice : Number(product.basePrice);
      const finalMargin =
        data.middleAdminMargin !== undefined
          ? data.middleAdminMargin
          : product.middleAdminMargin != null
            ? Number(product.middleAdminMargin)
            : null;
      if (finalBase < supply) {
        return NextResponse.json(
          { error: `판매가(${finalBase.toLocaleString()}원)는 공급가(${supply.toLocaleString()}원)보다 낮을 수 없습니다.` },
          { status: 400 }
        );
      }
      if (finalMargin != null && finalBase !== supply + finalMargin) {
        return NextResponse.json(
          {
            error: `판매가와 마진이 맞지 않습니다. 공급가 ${supply.toLocaleString()}원 + 마진 ${finalMargin.toLocaleString()}원 = ${(supply + finalMargin).toLocaleString()}원이어야 합니다.`,
          },
          { status: 400 }
        );
      }
    }

    // 파트너 직접 등록 상품: 승인된 상품의 가격이 바뀌면 다시 최고관리자 승인을 받는다
    let reapproval = false;
    if (isOwn && product.isApproved) {
      const curBase = Number(product.basePrice);
      const curMargin = product.middleAdminMargin != null ? Number(product.middleAdminMargin) : null;
      const priceChanged =
        (data.basePrice !== undefined && data.basePrice !== curBase) ||
        (data.middleAdminMargin !== undefined && data.middleAdminMargin !== curMargin);
      if (priceChanged) {
        const onAir = await prisma.liveStreamProduct.count({
          where: { productId: product.id, liveStream: { status: "LIVE" } },
        });
        if (onAir > 0) {
          return NextResponse.json(
            { error: "지금 방송 중인 라이브에 올라간 상품이라 가격을 바꿀 수 없어요. 방송이 끝난 뒤 바꿔 주세요." },
            { status: 409 }
          );
        }
        const [sellingCount, scheduledLives] = await Promise.all([
          prisma.sellerShopProduct.count({ where: { productId: product.id, isApproved: true } }),
          prisma.liveStreamProduct.count({ where: { productId: product.id, liveStream: { status: "SCHEDULED" } } }),
        ]);
        if ((sellingCount > 0 || scheduledLives > 0) && body.confirmReapproval !== true) {
          return NextResponse.json(
            {
              needConfirm: true,
              sellingCount,
              scheduledLives,
              error: "가격을 바꾸면 다시 최고관리자 승인을 받아야 해요.",
            },
            { status: 409 }
          );
        }
        data.isApproved = false;
        reapproval = true;
      }
    }

    const updated = await prisma.product.update({
      where: { id: product.id },
      data,
      select: { id: true, basePrice: true, middleAdminMargin: true, isApproved: true },
    });

    return NextResponse.json({
      success: true,
      reapproval,
      product: {
        id: updated.id,
        basePrice: Number(updated.basePrice),
        middleAdminMargin: updated.middleAdminMargin != null ? Number(updated.middleAdminMargin) : null,
        isApproved: updated.isApproved,
      },
    });
  } catch (error) {
    console.error("Middle product update error:", error);
    return NextResponse.json({ error: "상품 업데이트에 실패했습니다." }, { status: 500 });
  }
}
