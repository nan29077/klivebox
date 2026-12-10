import { NextRequest, NextResponse } from "next/server";
import { PARTNER_PRIVATE, sellerCanUseProduct } from "@/lib/partnerProducts";
import { auth } from "@/lib/auth";
import { prisma } from "@/lib/prisma";
import { resolveApprover } from "@/lib/productApprover";
import { createNotification, notifyAdmins } from "@/lib/notifications";
import { formatProductNameForSeller } from "@/lib/productName";
import { influencerApiBlock } from "@/lib/influencerApiGuard";

export const dynamic = "force-dynamic";

// 상품 신청 목록 페이지당 기본/최대 개수
const DEFAULT_PAGE_SIZE = 20;
const MAX_PAGE_SIZE = 100;

// GET: 셀러가 신청할 수 있는 상품 목록 (서버 페이지네이션 + 검색/브랜드/제공방식 필터)
//
// 쿼리 파라미터
//   page       1-based 페이지 번호 (기본 1)
//   pageSize   페이지당 개수 (기본 20, 최대 100)
//   search     상품명 또는 브랜드명 부분 검색
//   brandId    브랜드 필터
//   priceModel ALL | SUPPLY | COMMISSION
export async function GET(req: NextRequest) {
  try {
    const session = await auth();
    if (!session || session.user.role !== "SELLER") {
      return NextResponse.json({ error: "라이브 셀러만 접근 가능합니다" }, { status: 403 });
    }
    { const __inf = await influencerApiBlock(session); if (__inf) return __inf; }

    const seller = await prisma.sellerProfile.findUnique({
      where: { userId: session.user!.id },
      select: { id: true, middleAdminId: true },
    });
    if (!seller) {
      return NextResponse.json({ error: "라이브 셀러 프로필을 찾을 수 없습니다" }, { status: 404 });
    }

    const { searchParams } = new URL(req.url);
    const pageParam = Number.parseInt(searchParams.get("page") || "1", 10);
    const sizeParam = Number.parseInt(searchParams.get("pageSize") || String(DEFAULT_PAGE_SIZE), 10);
    const requestedPage = Number.isFinite(pageParam) && pageParam > 0 ? pageParam : 1;
    const pageSize = Number.isFinite(sizeParam)
      ? Math.min(MAX_PAGE_SIZE, Math.max(1, sizeParam))
      : DEFAULT_PAGE_SIZE;
    const search = (searchParams.get("search") || "").trim();
    const brandId = (searchParams.get("brandId") || "").trim();
    const priceModel = searchParams.get("priceModel");
    // 2026-11-26 K 라이브 박스: source=partner → 내 소속 파트너 상품만, 그 외 → K 라이브 박스(일반) 상품만(파트너 상품 제외)
    const source = searchParams.get("source") === "partner" ? "partner" : "general";

    // 이미 샵에 담겨 있거나 신청한 상품은 목록에서 제외
    const owned = await prisma.sellerShopProduct.findMany({
      where: { sellerId: seller.id },
      select: { productId: true },
    });
    const excludeIds = owned.map((o) => o.productId);

    // 신청 대상: 관리자/브랜드가 등록(sellerId=null)하고 승인된 활성 상품만.
    // 다른 셀러가 직접 등록한 상품(sellerId != null)은 제외한다. (POST 검증과 동일 기준)
    const where: any = {
      saleChannel: "LIVE",
      isActive: true,
      isApproved: true,
      sellerId: null,
      ...(PARTNER_PRIVATE
        ? source === "partner"
          ? { middleAdminId: seller.middleAdminId ?? "__none__" }
          : { middleAdminId: null }
        : {}),
      ...(excludeIds.length > 0 ? { id: { notIn: excludeIds } } : {}),
      ...(brandId ? { brandId } : {}),
      ...(priceModel === "SUPPLY" || priceModel === "COMMISSION" ? { priceModel } : {}),
      // MySQL 기본 collation이 대소문자를 무시하므로 mode 지정 없이 contains 사용
      ...(search
        ? {
            OR: [
              { name: { contains: search } },
              { brand: { brandName: { contains: search } } },
            ],
          }
        : {}),
    };

    const total = await prisma.product.count({ where });
    const totalPages = Math.max(1, Math.ceil(total / pageSize));
    // 필터 변경 등으로 범위를 벗어난 페이지를 요청하면 마지막 페이지로 보정
    const page = Math.min(requestedPage, totalPages);

    const rows = await prisma.product.findMany({
      where,
      include: {
        brand: { select: { brandName: true } },
        category: { select: { name: true } },
      },
      orderBy: { createdAt: "desc" },
      skip: (page - 1) * pageSize,
      take: pageSize,
    });

    const products = rows.map((p) => {
      // 셀러에게 노출할 공급가 = 공급가 + 파트너 마진. 판매가(basePrice)는 관리자가 확정하며
      // 셀러 마진 = 판매가 − 이 공급가. (공급가 미설정이면 판매가로 폴백)
      const supply = p.supplyPrice != null ? Number(p.supplyPrice) : Number(p.basePrice);
      const margin = p.middleAdminMargin != null ? Number(p.middleAdminMargin) : 0;
      return {
        id: p.id,
        name: formatProductNameForSeller(p.name, p.middleAdminId),
        thumbnail: p.thumbnail,
        basePrice: Number(p.basePrice),
        supplyPrice: supply + margin,
        // 제공 방식: SUPPLY(공급가 제공) / COMMISSION(수수료 제공)
        priceModel: p.priceModel === "COMMISSION" ? "COMMISSION" : "SUPPLY",
        commissionRate: p.commissionRate != null ? Number(p.commissionRate) : null,
        brandId: p.brandId,
        brandName: p.brand?.brandName || null,
        categoryName: p.category?.name || null,
        coupangLowestPrice: p.coupangLowestPrice != null ? Number(p.coupangLowestPrice) : null,
        naverLowestPrice: p.naverLowestPrice != null ? Number(p.naverLowestPrice) : null,
        // 켜져 있으면 담을 때 상품 주인 승인이 필요(2026-12-03). 꺼져 있으면 담는 즉시 판매
        requireSellerApproval: Boolean((p as any).requireSellerApproval),
      };
    });

    return NextResponse.json({ products, total, page, pageSize, totalPages });
  } catch (error) {
    console.error("Available request products error:", error);
    return NextResponse.json({ error: "조회 실패" }, { status: 500 });
  }
}

// POST: Seller requests to add a product to their shop (requires admin approval)
export async function POST(req: NextRequest) {
  try {
    const session = await auth();
    if (!session || session.user.role !== "SELLER") {
      return NextResponse.json({ error: "라이브 셀러만 접근 가능합니다" }, { status: 403 });
    }
    { const __inf = await influencerApiBlock(session); if (__inf) return __inf; }

    const { productId } = await req.json();
    if (!productId) {
      return NextResponse.json({ error: "상품 ID가 필요합니다" }, { status: 400 });
    }

    const seller = await prisma.sellerProfile.findUnique({
      where: { userId: session.user!.id },
    });
    if (!seller) {
      return NextResponse.json({ error: "라이브 셀러 프로필을 찾을 수 없습니다" }, { status: 404 });
    }

    // 신청 가능한 상품인지 검증: 관리자/브랜드 등록(sellerId=null) + 승인 + 활성 상품만.
    // 다른 셀러가 직접 등록한 상품(sellerId != null)은 신청 불가.
    const product = await prisma.product.findUnique({
      where: { id: productId },
      select: {
        saleChannel: true,
        isActive: true,
        isApproved: true,
        sellerId: true,
        brandId: true,
        middleAdminId: true,
        priceModel: true,
        name: true,
        requireSellerApproval: true,
        brand: { select: { middleAdminId: true, userId: true } },
        middleAdmin: { select: { userId: true } },
      },
    });
    if (!product || product.saleChannel !== "LIVE" || !product.isActive || !product.isApproved || product.sellerId !== null) {
      return NextResponse.json({ error: "신청할 수 없는 상품입니다" }, { status: 400 });
    }
    // 2026-11-26 K 라이브 박스: 파트너 상품은 그 파트너 소속 셀러만 신청할 수 있다
    if (!sellerCanUseProduct(product, seller.middleAdminId)) {
      return NextResponse.json({ error: "소속 파트너의 상품만 신청할 수 있어요." }, { status: 403 });
    }

    // 판매가는 상품을 등록한 관리자가 확정한다(basePrice). 셀러는 판매가를 입력하지 않으며
    // 요청에 sellerPrice가 와도 무시한다.

    // 승인 주체 판단 (공급 계정 기준)
    const { approverType, approverId } = resolveApprover({
      productMiddleAdminId: product.middleAdminId,
      productBrandId: product.brandId,
      brandMiddleAdminId: product.brand?.middleAdminId ?? null,
    });

    // Check if already added
    const existing = await prisma.sellerShopProduct.findUnique({
      where: {
        sellerId_productId: {
          sellerId: seller.id,
          productId,
        },
      },
    });
    // 2026-12-03: 기본은 담는 즉시 판매(상품 주인 승인 없음). 상품 주인이 '셀러 판매 승인 받기'를 켠 상품만 승인 대기
    const needApproval = Boolean(product.requireSellerApproval);
    // 상품 주인에게 알림 — 바로 판매가 시작됐는지, 승인을 기다리는지 (실패해도 담기는 그대로)
    const notifyOwner = async (needApproval: boolean) => {
    try {
      const ownerTitle = needApproval ? "셀러 판매 신청" : "셀러가 상품을 담았어요";
      const ownerMsg = needApproval
        ? `${seller.shopName} 셀러가 「${product.name}」 판매를 신청했어요. 승인하면 판매할 수 있어요.`
        : `${seller.shopName} 셀러가 「${product.name}」을(를) 담아 판매를 시작했어요.`;
      if (approverType === "SUPER_ADMIN") {
        await notifyAdmins({ title: ownerTitle, message: ownerMsg, type: "system", linkUrl: "/admin/products" });
      } else if (approverType === "BRAND_ADMIN" && product.brand?.userId) {
        await createNotification({ userId: product.brand.userId, title: ownerTitle, message: ownerMsg, type: "system", linkUrl: "/brand/products" });
      } else if (approverType === "MIDDLE_ADMIN") {
        const mid = approverId ? await prisma.middleAdminProfile.findUnique({ where: { id: approverId }, select: { userId: true } }) : null;
        if (mid?.userId) await createNotification({ userId: mid.userId, title: ownerTitle, message: ownerMsg, type: "system", linkUrl: "/middle/products" });
      }
    } catch (e) {
      console.error("[products/request] 알림 실패", (e as Error)?.message || e);
    }

    };

    if (existing) {
      // 이전에 반려(또는 상품 주인이 판매 중지)된 신청이면 다시 신청 — 이때는 항상 상품 주인 승인을 거친다
      if (existing.rejectionReason) {
        const reapplied = await prisma.sellerShopProduct.update({
          where: { id: existing.id },
          data: {
            isApproved: false,
            isActive: false,
            rejectionReason: null,
            sellerPrice: null,
            approverType,
            approverId,
          },
        });
        await notifyOwner(true);
        return NextResponse.json({ success: true, shopProduct: reapplied });
      }
      return NextResponse.json({ error: "이미 신청한 상품입니다." }, { status: 409 });
    }

    const shopProduct = await prisma.sellerShopProduct.create({
      data: {
        sellerId: seller.id,
        productId,
        isApproved: !needApproval,
        isActive: !needApproval,
        sellerPrice: null,
        approverType,
        approverId,
      },
    });

    await notifyOwner(needApproval);

    return NextResponse.json({ success: true, shopProduct, autoApproved: !needApproval });
  } catch (e) {
    console.error(e);
    return NextResponse.json({ error: "서버 오류" }, { status: 500 });
  }
}
