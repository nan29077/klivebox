import { readCampaign, CampaignInputError } from "@/lib/klivebox/campaign";
import { syncHeadOfficeProduct } from "@/lib/mall/linkedProduct";
import { createHash } from "node:crypto";
import { NextRequest, NextResponse } from "next/server";
import { roomAuth } from "@/lib/live/hostRoom";
import { auth } from "@/lib/auth";
import { prisma } from "@/lib/prisma";
import { influencerApiBlock } from "@/lib/influencerApiGuard";
import { MallLinkError, canLinkMall, parseMallLinkInput, precheckMallLink, syncLinkedMall } from "@/lib/mall/linkedProduct";
import { ProductInputError, checkProductName, parseCommissionRate, parseOptionGroups, parsePositivePrice, parseStock, parseVariants } from "@/lib/productInput";
import { partnerPendingResponse } from "@/lib/partnerSignup";
import { checkLivePrice } from "@/lib/live/price";
import { lockLiveProducts } from "@/lib/live/productLock";
import { rememberFeatured } from "@/lib/live/productHistory";
import { notifyLiveProducts } from "@/lib/live/productEvents";
import { sellerShippingDefaults } from "@/lib/live/liveOnlyProduct";
import { liveShippingData, parseLiveShipping } from "@/lib/live/liveShipping";

// 금액(배송비 등) 파싱: 음수/NaN은 기본값으로 보정
function toMoney(value: any, fallback = 0): number {
  const n = parseFloat(String(value));
  return isNaN(n) || n < 0 ? fallback : n;
}
// 임계금액: 비어있으면 null(무료배송 임계 미설정), 값이 있으면 음수 보정
function toMoneyOrNull(value: any): number | null {
  if (value === undefined || value === null || value === "") return null;
  const n = parseFloat(String(value));
  return isNaN(n) || n < 0 ? null : n;
}

// GET: Get categories for product registration form, or admin product list
export async function GET(req: NextRequest) {
  try {
    const session = await auth();
    { const __inf = await influencerApiBlock(session); if (__inf) return __inf; }
    if (!session) return NextResponse.json({ error: "로그인 필요" }, { status: 401 });

    const role = session.user.role;
    if (role !== "SUPER_ADMIN" && role !== "BRAND_ADMIN" && role !== "SELLER" && role !== "MIDDLE_ADMIN") {
      return NextResponse.json({ error: "권한 없음" }, { status: 403 });
    }

    const { searchParams } = new URL(req.url);
    const mode = searchParams.get("mode");

    // Admin/Brand product management mode - return all products with flags
    if (mode === "admin-manage") {
      if (role !== "SUPER_ADMIN" && role !== "BRAND_ADMIN") {
        return NextResponse.json({ error: "권한 없음" }, { status: 403 });
      }

      const where: any = { isActive: true };
      if (role === "BRAND_ADMIN") {
        const brand = await prisma.brandProfile.findUnique({ where: { userId: session.user!.id } });
        if (brand) where.brandId = brand.id;
      }

      const products = await prisma.product.findMany({
        where,
        include: {
          brand: { select: { brandName: true } },
          category: { select: { name: true } },
        },
        orderBy: { createdAt: "desc" },
        take: 200,
      });

      // 판매가 비노출: 브랜드 역할에는 판매가(basePrice)를 내려보내지 않고 공급가만 제공
      const isBrandList = role === "BRAND_ADMIN";

      return NextResponse.json({
        products: products.map(p => ({
          id: p.id,
          name: p.name,
          thumbnail: p.thumbnail,
          basePrice: isBrandList ? null : Number(p.basePrice),
          supplyPrice: p.supplyPrice != null ? Number(p.supplyPrice) : null,
          brandName: p.brand?.brandName || null,
          categoryName: p.category?.name || null,
          allowLiveCommerce: (p as any).allowLiveCommerce ?? false,
        })),
      });
    }

    // Default: return categories
    const categories = await prisma.category.findMany({
      where: { isActive: true },
      orderBy: [{ parentId: "asc" }, { sortOrder: "asc" }],
      select: { id: true, name: true, slug: true, parentId: true },
    });

    return NextResponse.json({ categories });
  } catch (error) {
    return NextResponse.json({ error: "조회 실패" }, { status: 500 });
  }
}

// POST: Register a new product (Admin/Brand/Seller)
export async function POST(req: NextRequest) {
  try {
    // 방송 중 빠른 등록은 파트너·에이전시 채널 방송실에서도 쓴다(2026-12-24)
    const session = await roomAuth();
    { const __inf = await influencerApiBlock(session); if (__inf) return __inf; }
    if (!session) {
      return NextResponse.json({ error: "로그인이 필요합니다" }, { status: 401 });
    }

    const role = session.user.role;
    { const __pend = await partnerPendingResponse(session); if (__pend) return __pend; } // 승인 전 파트너 막기(K 라이브 박스)
    if (role !== "SUPER_ADMIN" && role !== "BRAND_ADMIN" && role !== "SELLER" && role !== "MIDDLE_ADMIN") {
      return NextResponse.json({ error: "권한이 없습니다" }, { status: 403 });
    }

    const body = await req.json();
    const campaign = role === "SUPER_ADMIN" ? readCampaign(body.saleChannel, body.groupLimit, body.groupEndsAt, body.groupStartsAt) : undefined;
    if (campaign?.groupEndsAt && campaign.groupEndsAt <= new Date()) return NextResponse.json({error:"마감은 현재 시간 이후로 설정해 주세요."},{status:400});
    const {
      name, description, basePrice, comparePrice, categoryId,
      brandId, thumbnail, detailContent, variants, images,
      badges,
      shippingFee, freeShipping, freeShippingThreshold, remoteAreaFee,
      supplyPrice, middleAdminMargin, stock,
      priceModel, sellerCommissionRate,
      optionGroups, coupangLowestPrice, naverLowestPrice, requireSellerApproval,
    } = body;

    if (!name || basePrice === undefined || basePrice === null || basePrice === "") {
      return NextResponse.json({ error: "상품명과 가격은 필수입니다" }, { status: 400 });
    }

    // 입력 확인 (2026-12-03) — 0원·음수 가격, 글자·음수 재고, 너무 긴 이름은 저장 전에 안내로 막는다
    let cleanName: string;
    let parsedBasePrice: number;
    let variantInputs: ReturnType<typeof parseVariants>;
    let singleStock: number;
    let optionGroupsValue: string | null | undefined;
    try {
      cleanName = checkProductName(name);
      parsedBasePrice = parsePositivePrice(basePrice, "판매가");
      variantInputs = parseVariants(variants, parsedBasePrice);
      singleStock = parseStock((stock == null || stock === "") && campaign?.groupLimit ? campaign.groupLimit : stock, "재고");
      optionGroupsValue = parseOptionGroups(optionGroups);
    } catch (e) {
      if (e instanceof ProductInputError) return NextResponse.json({ error: e.message }, { status: 400 });
      throw e;
    }

    // 폐쇄몰에도 올리기(2026-12-03) — 최고관리자·(K 라이브 박스) 브랜드만. 칸을 먼저 확인해 문제가 있으면 상품도 저장하지 않는다
    let mallInput: ReturnType<typeof parseMallLinkInput>;
    try {
      mallInput = canLinkMall(role) ? parseMallLinkInput(body.mall) : undefined;
      await precheckMallLink(cleanName, mallInput, null);
    } catch (e) {
      if (e instanceof MallLinkError) return NextResponse.json({ error: e.message }, { status: 400 });
      throw e;
    }

    // 가격 역전 방지 — 정가(comparePrice)는 판매가 위에 취소선으로 붙는 비교가이므로
    // 판매가보다 낮으면 구매자 화면에 "할인인데 더 비싼" 표시가 된다.
    if (comparePrice !== undefined && comparePrice !== null && comparePrice !== "") {
      const parsedComparePrice = parseFloat(String(comparePrice));
      if (isNaN(parsedComparePrice) || parsedComparePrice < 0) {
        return NextResponse.json({ error: "유효한 정가를 입력해주세요" }, { status: 400 });
      }
      if (parsedComparePrice < parsedBasePrice) {
        return NextResponse.json(
          { error: "정가는 판매가보다 낮을 수 없습니다" },
          { status: 400 }
        );
      }
    }


    const slug = cleanName.toLowerCase().replace(/[^a-z0-9가-힣]/g, "-").replace(/-+/g, "-") + "-" + Date.now().toString(36);

    // Resolve brand ID
    // 2026-12-03: 셀러 직접 등록 상품은 브랜드를 붙이지 않는다(남의 브랜드 이름으로 등록되던 문제).
    //             파트너는 자기 소속 브랜드만 지정할 수 있다.
    let actualBrandId = role === "SELLER" ? null : (brandId || null);
    if (role === "MIDDLE_ADMIN" && actualBrandId) {
      const b = await prisma.brandProfile.findUnique({ where: { id: String(actualBrandId) }, select: { middleAdminId: true } });
      if (!b || b.middleAdminId !== (session.user.middleAdminId ?? null)) {
        return NextResponse.json({ error: "소속 브랜드만 고를 수 있어요" }, { status: 403 });
      }
    }
    // 브랜드 계정은 보낸 값과 상관없이 항상 자기 브랜드로 등록한다(2026-12-31)
    if (role === "BRAND_ADMIN") {
      const brandProfile = await prisma.brandProfile.findUnique({
        where: { userId: session.user!.id },
      });
      if (!brandProfile) {
        return NextResponse.json({ error: "브랜드 프로필이 없습니다" }, { status: 400 });
      }
      actualBrandId = brandProfile.id;
    }

    // 공급가 / 파트너 마진 (브랜드/관리자 전용, 셀러는 미지원)
    // 정책 자동계산은 폐지 — 마진은 파트너가 상품관리에서 직접 입력한다.
    // 브랜드 등록 시에는 마진을 입력하지 않으며(null), 관리자만 등록 시 직접 입력 가능.
    const parsedSupplyPrice = toMoneyOrNull(supplyPrice);
    // 2026-12-08 공급가가 판매가보다 크면 등록하지 않는다(수수료 제공 상품은 공급가를 쓰지 않음)
    if (priceModel !== "COMMISSION" && parsedSupplyPrice != null && parsedSupplyPrice > parsedBasePrice) {
      return NextResponse.json(
        { error: `공급가(${parsedSupplyPrice.toLocaleString()}원)가 판매가(${parsedBasePrice.toLocaleString()}원)보다 클 수 없어요. 금액을 다시 확인해 주세요.` },
        { status: 400 }
      );
    }
    let resolvedMiddleAdminMargin: number | null = null;
    if (role === "SUPER_ADMIN" || role === "MIDDLE_ADMIN") {
      resolvedMiddleAdminMargin = toMoneyOrNull(middleAdminMargin);
    }

    // 제공 방식: SUPPLY(공급가 제공) / COMMISSION(수수료 제공). 셀러 직접 등록은 항상 SUPPLY.
    const resolvedPriceModel: "SUPPLY" | "COMMISSION" =
      role !== "SELLER" && priceModel === "COMMISSION" ? "COMMISSION" : "SUPPLY";
    // 수수료 제공 시: 셀러 수수료율(%)과 수수료 금액(판매가 × 수수료율)을 저장
    let resolvedCommissionRate: number | null = null;
    let resolvedSellerCommissionAmount: number | null = null;
    if (resolvedPriceModel === "COMMISSION") {
      resolvedCommissionRate = parseCommissionRate(sellerCommissionRate);
      resolvedSellerCommissionAmount = Math.round(parsedBasePrice * resolvedCommissionRate / 100);
    }

    // 정산 귀속: 브랜드가 파트너 소속이면 상품도 해당 파트너에 귀속시킨다.
    let productMiddleAdminId: string | null = null;
    if (actualBrandId) {
      const brandForMid = await prisma.brandProfile.findUnique({
        where: { id: actualBrandId },
        select: { middleAdminId: true },
      });
      productMiddleAdminId = brandForMid?.middleAdminId ?? null;
    }
    // 파트너가 직접 등록한 상품(브랜드 없음)은 본인 파트너 프로필에 귀속시킨다.
    if (role === "MIDDLE_ADMIN") {
      const midId = session.user.middleAdminId as string | undefined;
      if (!midId) {
        return NextResponse.json({ error: "파트너 프로필이 없습니다" }, { status: 400 });
      }
      productMiddleAdminId = midId;
    }

    // For sellers, get their seller profile
    let sellerProfile = null;
    if (role === "SELLER") {
      sellerProfile = await prisma.sellerProfile.findUnique({
        where: { userId: session.user!.id },
      });
      if (!sellerProfile) {
        return NextResponse.json({ error: "라이브 셀러 프로필이 없습니다" }, { status: 400 });
      }
    }

    if (campaign?.saleChannel === "GROUP" && productMiddleAdminId) return NextResponse.json({ error: "공동구매 채널은 본사 상품으로 등록해 주세요." }, { status: 400 });
    // 재고: 옵션(variant)이 있으면 옵션 재고 합계, 없으면 단일 상품 재고
    const totalStock = variantInputs.length > 0
      ? variantInputs.reduce((acc, v) => acc + v.stock, 0)
      : singleStock;

    // 공개(셀러 노출) 정책:
    // - 브랜드 등록 상품: 비공개(isApproved=false) → 파트너가 판매가·마진 설정 후 공개 결정
    // - 파트너 등록 상품: 비공개(isApproved=false) → 최고관리자 승인 후 셀러에게 노출
    // - 관리자/셀러 등록 상품: 자동 공개
    const isApproved = role !== "BRAND_ADMIN" && role !== "MIDDLE_ADMIN";

    // 방송에서 바로 등록하는 셀러 본인 상품만 해당한다. 새 라이브 작성 중에는 아직 방송 ID가 없다.
    const target = body.liveTarget;
    let livePrice: number | null = null;
    if (target != null) {
      if (!sellerProfile) {
        return NextResponse.json({ error: "방송하는 셀러만 상품을 바로 등록할 수 있어요." }, { status: 403 });
      }
      if (typeof target.liveId !== "string" || !target.liveId || typeof target.feature !== "boolean" || totalStock < 1) {
        return NextResponse.json({ error: "방송 정보와 재고를 확인해 주세요." }, { status: 400 });
      }
      if (target.livePrice != null) {
        const checked = checkLivePrice({
          livePrice: target.livePrice, basePrice: parsedBasePrice,
          variantPrices: variantInputs.map(v => v.price), basis: { model: "SELLER_OWN" },
        });
        if (!checked.ok) return NextResponse.json({ error: checked.reason }, { status: 400 });
        livePrice = checked.price;
      }
    }

    const requestId = body.quickRequestId;
    if (requestId != null && (!sellerProfile || typeof requestId !== "string" || !/^[a-zA-Z0-9_-]{16,64}$/.test(requestId))) {
      return NextResponse.json({ error: "빠른 등록 요청 번호를 확인해 주세요." }, { status: 400 });
    }
    // 방송 빠른 등록만 배송 조건을 엄격히 확인한다. 구버전에서 배송 조건을 아예 보내지 않으면 셀러 기본값을 쓴다.
    let quickShipping: ReturnType<typeof liveShippingData> | undefined;
    if (requestId && sellerProfile) {
      const input = shippingFee === undefined && freeShipping === undefined && freeShippingThreshold == null
        ? await sellerShippingDefaults(sellerProfile.id)
        : { shippingFee: shippingFee === undefined && freeShipping === true ? 0 : shippingFee, freeShippingThreshold };
      quickShipping = liveShippingData(parseLiveShipping(input));
      if (freeShipping !== undefined && freeShipping !== quickShipping.freeShipping) {
        throw new ProductInputError("무료배송 여부와 배송비가 맞지 않아요. 배송 조건을 확인해 주세요.");
      }
    }
    const payloadHash = requestId ? createHash("sha256").update(JSON.stringify(body)).digest("hex") : "";
    // Create product
    const product = await prisma.$transaction(async tx => {
      if (requestId && sellerProfile) {
        // 방송을 아직 만들지 않은 경우에도 동시 재전송을 직렬화한다.
        const sellerId = sellerProfile.id;
        await tx.$queryRaw`SELECT id FROM seller_profiles WHERE id = ${sellerId} FOR UPDATE`;
        const prior = await tx.quickLiveRegistration.findUnique({
          where: { sellerId_requestId: { sellerId, requestId } }, include: { product: true },
        });
        if (prior) {
          if (prior.payloadHash !== payloadHash) return NextResponse.json({ error: "이미 저장된 요청이에요. 등록 상품을 확인해 주세요." }, { status: 409 });
          return NextResponse.json({ success: true, product: prior.product, replayed: true });
        }
      }
      if (target && sellerProfile) {
        const status = await lockLiveProducts(tx, target.liveId, sellerProfile.id);
        if (!status) return NextResponse.json({ error: "본인 방송에만 상품을 추가할 수 있어요." }, { status: 403 });
        if (status !== "LIVE" && (status !== "SCHEDULED" || target.feature)) {
          return NextResponse.json({ error: "방송 상태가 바뀌었어요. 방송을 다시 확인해 주세요." }, { status: 409 });
        }
      }
      const created = await tx.product.create({
        data: {
          ...campaign,
          name: cleanName,
          slug,
          description: description || null,
          detailContent: detailContent || null,
          basePrice: parsedBasePrice,
          comparePrice: comparePrice ? parseFloat(String(comparePrice)) : null,
          supplyPrice: resolvedPriceModel === "COMMISSION" ? null : parsedSupplyPrice,
          middleAdminMargin: resolvedPriceModel === "COMMISSION" ? null : resolvedMiddleAdminMargin,
          // 제공 방식 (공급가 제공 / 수수료 제공)
          priceModel: resolvedPriceModel,
          commissionRate: resolvedCommissionRate,
          sellerCommissionAmount: resolvedSellerCommissionAmount,
          totalStock,
          categoryId: categoryId || null,
          brandId: actualBrandId,
          // 브랜드가 파트너 소속이면 상품 정산도 해당 파트너에 귀속
          middleAdminId: productMiddleAdminId,
          // 셀러 직접 등록 상품은 등록 셀러를 기록 → 다른 셀러의 '상품 신청' 목록에서 제외됨
          sellerId: role === "SELLER" && sellerProfile ? sellerProfile.id : null,
          // 방송에서 빠르게 등록한 상품은 방송 중과 종료 후 24시간에만 판다(2026-12-24 구영 님 결정)
          isLiveOnly: Boolean(sellerProfile && (requestId || target)),
          thumbnail: thumbnail || (images && images.length > 0 ? images[0] : null),
          isActive: true,
          isApproved,
          // 셀러 판매 승인 받기(2026-12-03) — 셀러 직접 등록 상품은 해당 없음
          requireSellerApproval: role !== "SELLER" ? Boolean(requireSellerApproval) : false,
          badges: badges && Array.isArray(badges) && badges.length > 0 ? JSON.stringify(badges) : null,
          ...(optionGroupsValue ? { optionGroups: optionGroupsValue } as any : {}),
          ...(quickShipping ?? {
            shippingFee: toMoney(shippingFee, 0),
            freeShipping: !!freeShipping,
            freeShippingThreshold: toMoneyOrNull(freeShippingThreshold),
          }),
          remoteAreaFee: toMoney(remoteAreaFee, 0),
          // 외부 최저가 (브랜드·관리자만 입력, 셀러는 null)
          coupangLowestPrice: role !== "SELLER" ? toMoneyOrNull(coupangLowestPrice) : null,
          naverLowestPrice: role !== "SELLER" ? toMoneyOrNull(naverLowestPrice) : null,
          ...(variantInputs.length > 0 ? {
            variants: {
              create: variantInputs.map((v, i) => ({
                name: v.name,
                price: v.price,
                stock: v.stock,
                sortOrder: i,
              })),
            },
          } : {}),
          ...(images && Array.isArray(images) && images.length > 0 ? {
            images: {
              create: images.filter(Boolean).map((url: string, i: number) => ({
                url,
                alt: `${cleanName} 이미지 ${i + 1}`,
                sortOrder: i,
              })),
            },
          } : {}),
        },
      });
      if (role === "SUPER_ADMIN") await syncHeadOfficeProduct(tx, created.id);
      // 셀러 상품·샵 등록·방송 연결을 함께 저장해야 실패 후 다시 눌러도 상품만 중복으로 남지 않는다.
      if (sellerProfile) {
        if (requestId) await tx.quickLiveRegistration.create({
          data: { sellerId: sellerProfile.id, requestId, payloadHash, productId: created.id },
        });
        await tx.sellerShopProduct.create({
          data: { sellerId: sellerProfile.id, productId: created.id, isActive: true, isApproved: true },
        });
        if (target) {
          const liveStreamId = target.liveId;
          const { _max } = await tx.liveStreamProduct.aggregate({ where: { liveStreamId }, _max: { sortOrder: true } });
          if (target.feature) {
            await rememberFeatured(tx, liveStreamId);
            await tx.liveStreamProduct.updateMany({ where: { liveStreamId, isActive: true }, data: { isActive: false } });
          }
          await tx.liveStreamProduct.create({
            data: {
              liveStreamId, productId: created.id, sortOrder: (_max.sortOrder ?? -1) + 1,
              livePrice, isVisible: true, isActive: target.feature,
            },
          });
        }
      }
      return created;
    });
    if (product instanceof NextResponse) return product;
    if (target) notifyLiveProducts(target.liveId);

    // 폐쇄몰 상품 만들기 — 실패해도 상품 등록은 그대로 두고 알려 준다
    let mallError: string | null = null;
    if (mallInput?.enabled) {
      try {
        await syncLinkedMall(product.id, mallInput, session.user!.id);
      } catch (e) {
        mallError = e instanceof MallLinkError ? e.message : "폐쇄몰에 올리지 못했어요. 상품 수정에서 다시 시도해 주세요.";
        console.error("[products/register] 폐쇄몰 연결 실패", (e as Error)?.message || e);
      }
    }

    return NextResponse.json({ success: true, product, ...(mallError ? { mallError } : {}) });
  } catch (e: any) {
    if (e instanceof ProductInputError) return NextResponse.json({ error: e.message }, { status: 400 });
    if (e instanceof CampaignInputError) return NextResponse.json({error:e.message},{status:400});
    // 원인 파악을 위한 상세 로깅 (Prisma 코드/메시지 포함)
    console.error("[products/register] 상품 등록 실패:", {
      code: e?.code,
      message: e?.message,
      meta: e?.meta,
    });
    // 내부 오류 내용은 서버 기록에만 남기고 화면에는 보내지 않는다(2026-12-03)
    return NextResponse.json(
      { error: "상품 등록에 실패했어요. 입력값을 확인하고 잠시 뒤 다시 시도해 주세요." },
      { status: 500 }
    );
  }
}
