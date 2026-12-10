import { NextResponse } from "next/server";
import { auth } from "@/lib/auth";
import { prisma } from "@/lib/prisma";
import { PRODUCT_INPUT_MODE_VALUES, normalizeProductInputMode } from "@/lib/quickProduct";
import { SHOP_SALES_MODE_VALUES, normalizeShopSalesMode } from "@/lib/shopSalesMode";

export const dynamic = "force-dynamic";

async function requireAdmin() {
  const session = await auth();
  if (!session?.user?.id) {
    return { error: NextResponse.json({ error: "로그인이 필요합니다." }, { status: 401 }) };
  }
  if ((session.user as any).role !== "SUPER_ADMIN") {
    return { error: NextResponse.json({ error: "관리자만 접근할 수 있습니다." }, { status: 403 }) };
  }
  return { ok: true as const };
}

/**
 * GET — 셀러별 주문서 상품 입력 방식 목록 (?q= 검색)
 * 관리자 주문서 관리 화면의 "셀러별 상품 입력 방식" 패널에서 쓴다.
 */
export async function GET(request: Request) {
  try {
    const { error } = await requireAdmin();
    if (error) return error;

    const q = (new URL(request.url).searchParams.get("q") || "").trim();

    // MySQL 기본 collation 이 대소문자를 구분하지 않으므로 mode:"insensitive" 는 쓰지 않는다.
    const where = q
      ? {
          OR: [
            { shopName: { contains: q } },
            { slug: { contains: q } },
            { user: { name: { contains: q } } },
            { user: { email: { contains: q } } },
          ],
        }
      : undefined;

    // 한 번에 내려주는 수를 제한하되, 검색은 서버에서 처리한다.
    // 그래야 셀러가 늘어나도 목록에 안 잡힌 셀러를 검색으로 찾아 바꿀 수 있다.
    const LIMIT = 300;
    const total = await prisma.sellerProfile.count({ where });

    const sellers = await prisma.sellerProfile.findMany({
      where,
      select: {
        id: true,
        userId: true,
        shopName: true,
        slug: true,
        productInputMode: true,
        user: { select: { name: true, email: true } },
        _count: { select: { quickProducts: true } },
      },
      orderBy: { shopName: "asc" },
      take: LIMIT,
    });

    // 셀러샵 판매 방식 — 칸이 아직 없는 DB 에서도 목록은 떠야 하므로 따로 읽고, 실패하면 모두 "둘 다".
    const salesModeById = new Map<string, string>();
    try {
      const modeRows = (await prisma.sellerProfile.findMany({
        where: { id: { in: sellers.map((s) => s.id) } },
        select: { id: true, shopSalesMode: true } as any,
      })) as unknown as { id: string; shopSalesMode: string | null }[];
      for (const r of modeRows) salesModeById.set(r.id, r.shopSalesMode ?? "");
    } catch (e: any) {
      console.warn("[admin/seller-mode GET] 판매 방식 조회 실패 — '둘 다'로 표시", e?.message || e);
    }

    return NextResponse.json({
      total,
      // 잘렸으면 화면에서 "검색해 주세요" 안내를 띄운다 (조용히 감추지 않는다)
      truncated: total > sellers.length,
      sellers: sellers.map((s) => ({
        sellerId: s.id,
        userId: s.userId,
        shopName: s.shopName,
        slug: s.slug,
        sellerName: s.user?.name ?? "-",
        email: s.user?.email ?? null,
        mode: normalizeProductInputMode(s.productInputMode),
        salesMode: normalizeShopSalesMode(salesModeById.get(s.id)),
        quickProductCount: s._count.quickProducts,
      })),
    });
  } catch (e: any) {
    // 운영 장애 추적용 — Prisma 클라이언트가 스키마보다 낡으면
    // "Unknown field productInputMode" 류의 Validation 오류가 여기서 잡힌다.
    console.error("[admin/seller-mode GET]", e?.name, e?.code ?? "", e?.message || e);
    return NextResponse.json({ error: "셀러 목록 조회에 실패했습니다." }, { status: 500 });
  }
}

/**
 * PATCH — 특정 셀러의 상품 입력 방식 변경.
 * body: { sellerId: SellerProfile.id, productInputMode: "NONE" | "TEXT" | "QUICK" }
 */
export async function PATCH(request: Request) {
  try {
    const { error } = await requireAdmin();
    if (error) return error;

    const body = await request.json().catch(() => ({}));
    const sellerId = String(body?.sellerId ?? "").trim();
    const raw = String(body?.productInputMode ?? "").toUpperCase();

    if (!sellerId) {
      return NextResponse.json({ error: "셀러를 선택해 주세요." }, { status: 400 });
    }

    // 셀러샵 판매 방식 변경 — body: { sellerId, shopSalesMode: "ORDER_FORM" | "PRODUCTS" | "BOTH" }
    if (body?.shopSalesMode !== undefined) {
      const salesRaw = String(body.shopSalesMode ?? "").trim().toUpperCase();
      if (!SHOP_SALES_MODE_VALUES.includes(salesRaw)) {
        return NextResponse.json({ error: "알 수 없는 판매 방식입니다." }, { status: 400 });
      }
      const target = await prisma.sellerProfile.findUnique({ where: { id: sellerId }, select: { id: true } });
      if (!target) {
        return NextResponse.json({ error: "셀러 정보를 찾을 수 없습니다." }, { status: 404 });
      }
      await prisma.sellerProfile.update({
        where: { id: target.id },
        data: { shopSalesMode: salesRaw } as any,
      });
      return NextResponse.json({ success: true, sellerId: target.id, salesMode: normalizeShopSalesMode(salesRaw) });
    }
    if (!PRODUCT_INPUT_MODE_VALUES.includes(raw)) {
      return NextResponse.json({ error: "알 수 없는 입력 방식입니다." }, { status: 400 });
    }

    const seller = await prisma.sellerProfile.findUnique({
      where: { id: sellerId },
      select: { id: true },
    });
    if (!seller) {
      return NextResponse.json({ error: "셀러 정보를 찾을 수 없습니다." }, { status: 404 });
    }

    const updated = await prisma.sellerProfile.update({
      where: { id: seller.id },
      data: { productInputMode: raw },
      select: { id: true, productInputMode: true },
    });

    return NextResponse.json({
      success: true,
      sellerId: updated.id,
      mode: normalizeProductInputMode(updated.productInputMode),
    });
  } catch (e: any) {
    console.error("[admin/seller-mode PATCH]", e?.name, e?.code ?? "", e?.message || e);
    return NextResponse.json({ error: "설정 변경에 실패했습니다." }, { status: 500 });
  }
}
