import { readCampaign, CampaignInputError } from "@/lib/klivebox/campaign";
import { followProductVisibility, syncHeadOfficeProduct } from "@/lib/mall/linkedProduct";
import { editVoiceImages } from "@/lib/live/nameCardEdit";
import { NextRequest, NextResponse } from "next/server";
import { auth } from "@/lib/auth";
import { prisma } from "@/lib/prisma";
import { transactionWithRetry } from "@/lib/txRetry";
import { formatProductNameForSeller } from "@/lib/productName";
import { MallLinkError, canLinkMall, linkedMallView, parseMallLinkInput, precheckMallLink, syncLinkedMall } from "@/lib/mall/linkedProduct";
import { ProductInputError, checkProductName, nextProductStock, parseOptionGroups, parsePositivePrice, parseStock, parseVariants, syncVariantsInTx } from "@/lib/productInput";
import { partnerPendingResponse } from "@/lib/partnerSignup";

// 금액(배송비 등) 파싱: 음수/NaN은 기본값으로 보정
function toMoney(value: any, fallback = 0): number {
  const n = parseFloat(String(value));
  return isNaN(n) || n < 0 ? fallback : n;
}
// 임계금액: 비어있으면 null, 값이 있으면 음수 보정
function toMoneyOrNull(value: any): number | null {
  if (value === undefined || value === null || value === "") return null;
  const n = parseFloat(String(value));
  return isNaN(n) || n < 0 ? null : n;
}

// GET: Fetch product data for editing
export async function GET(
  req: NextRequest,
  { params }: { params: { id: string } }
) {
  try {
    const session = await auth();
    if (!session) return NextResponse.json({ error: "로그인 필요" }, { status: 401 });

    const role = session.user.role;
    if (!["SUPER_ADMIN", "BRAND_ADMIN", "SELLER", "MIDDLE_ADMIN"].includes(role)) {
      return NextResponse.json({ error: "권한 없음" }, { status: 403 });
    }

    const product = await prisma.product.findUnique({
      where: { id: params.id },
      include: {
        category: true,
        // 브랜드의 정산 계좌·사업자 정보는 보내지 않는다(2026-12-31)
        brand: { select: { id: true, brandName: true, brandLogo: true, middleAdminId: true } },
        variants: { orderBy: { sortOrder: "asc" } },
        images: { orderBy: { sortOrder: "asc" } },
        sellerProducts: {
          include: {
            seller: {
              select: { id: true, shopName: true, shopLogo: true, slug: true },
            },
          },
        },
        _count: {
          select: { reviews: true, sellerProducts: true },
        },
      },
    });

    if (!product) {
      return NextResponse.json({ error: "상품을 찾을 수 없습니다" }, { status: 404 });
    }

    // Check brand ownership
    if (role === "BRAND_ADMIN") {
      const brand = await prisma.brandProfile.findUnique({
        where: { userId: session.user!.id },
      });
      if (!brand || product.brandId !== brand.id) {
        return NextResponse.json({ error: "이 상품에 대한 권한이 없습니다" }, { status: 403 });
      }
    }

    // 파트너는 자기가 등록한 상품·소속 브랜드 상품만 (2026-12-03 — 남의 미공개 상품의 공급가·마진이 보이던 문제)
    if (role === "MIDDLE_ADMIN") {
      { const __pend = await partnerPendingResponse(session); if (__pend) return __pend; } // 승인 전 파트너 막기(K 라이브 박스)
      const mid = (session.user.middleAdminId as string | undefined) ?? null;
      const mine = !!mid && (product.middleAdminId === mid || (product.brand as any)?.middleAdminId === mid);
      if (!mine) {
        return NextResponse.json({ error: "이 상품에 대한 권한이 없습니다" }, { status: 403 });
      }
    }

    // 셀러가 볼 수 있는 상품은 다음 셋 중 하나뿐이다.
    //  1) 본인이 직접 등록한 상품
    //  2) 본인 샵에 담긴(신청한) 상품
    //  3) 상품 신청 카탈로그에 실제로 노출되는 상품 (승인 + 판매중)
    // 미승인/비활성 상품은 다른 브랜드의 미공개 정보이므로 상품 ID 를 알아도 열지 못하게 한다.
    // (카탈로그 조건은 GET /api/products/request 의 목록 조건과 동일하다 — 상품 신청 탭 "자세히"가 계속 동작한다)
    if (role === "SELLER") {
      const sellerProfile = await prisma.sellerProfile.findUnique({
        where: { userId: session.user!.id },
        select: { id: true },
      });
      const isRegistrar = !!sellerProfile && product.sellerId === sellerProfile.id;
      const inMyShop =
        !!sellerProfile && product.sellerProducts.some((sp) => sp.sellerId === sellerProfile.id);
      const inCatalog = product.saleChannel === "LIVE" && product.isApproved && product.isActive;
      if (!isRegistrar && !inMyShop && !inCatalog) {
        return NextResponse.json({ error: "이 상품에 대한 권한이 없습니다" }, { status: 403 });
      }
    }

    // Fetch categories for the form
    const categories = await prisma.category.findMany({
      where: { isActive: true },
      orderBy: [{ parentId: "asc" }, { sortOrder: "asc" }],
      select: { id: true, name: true, slug: true, parentId: true },
    });

    // 판매가 비노출: 브랜드 역할에는 판매가(basePrice)·정가(comparePrice)·파트너 마진을 응답에서 제거.
    // 브랜드는 공급가(supplyPrice)만 조회/수정한다.
    const isBrand = role === "BRAND_ADMIN";
    // 셀러 역할: 상품명 포맷 변환
    // - 파트너 상품: "(브랜드명 + 파트너이름)" → "(파트너이름)"
    // - 브랜드 직접 등록 상품: "(브랜드명 + ...)" → "(브랜드명)" / 그대로 유지
    const isSeller = role === "SELLER";

    // 셀러 노출 공급가 = 정산에 쓰는 공급가 그대로(공급가 없으면 판매가). 셀러 몫은 판매가 − 공급가로 정산된다.
    const sellerSupply = product.supplyPrice != null ? Number(product.supplyPrice) : Number(product.basePrice);

    // 본사 매입 원가와 다른 단계의 마진은 최고관리자만 본다(2026-12-31)
    const { hqCostPrice, nodeMargin, nodeMarginType, ...visible } = product;
    const hqOnly = role === "SUPER_ADMIN" ? { hqCostPrice: hqCostPrice != null ? Number(hqCostPrice) : null, nodeMargin, nodeMarginType } : {};

    return NextResponse.json({
      product: {
        ...visible,
        ...hqOnly,
        name: isSeller ? formatProductNameForSeller(product.name, product.middleAdminId) : product.name,
        basePrice: isBrand ? null : Number(product.basePrice),
        comparePrice: isBrand ? null : (product.comparePrice ? Number(product.comparePrice) : null),
        supplyPrice: isSeller
          ? sellerSupply
          : product.supplyPrice != null ? Number(product.supplyPrice) : null,
        middleAdminMargin: isBrand || isSeller ? null : (product.middleAdminMargin != null ? Number(product.middleAdminMargin) : null),
        adminMargin: isSeller ? 0 : product.adminMargin,
        shippingFee: Number(product.shippingFee),
        freeShippingThreshold: product.freeShippingThreshold ? Number(product.freeShippingThreshold) : null,
        remoteAreaFee: Number(product.remoteAreaFee),
        coupangLowestPrice: product.coupangLowestPrice != null ? Number(product.coupangLowestPrice) : null,
        naverLowestPrice: product.naverLowestPrice != null ? Number(product.naverLowestPrice) : null,
        variants: product.variants.map((v) => ({
          ...v,
          price: Number(v.price),
        })),
      },
      categories,
    });
  } catch (error) {
    console.error("Product fetch error:", error);
    return NextResponse.json({ error: "조회 실패" }, { status: 500 });
  }
}

// PUT: Update product
export async function PUT(
  req: NextRequest,
  { params }: { params: { id: string } }
) {
  try {
    const session = await auth();
    if (!session) return NextResponse.json({ error: "로그인 필요" }, { status: 401 });

    const role = session.user.role;
    if (!["SUPER_ADMIN", "BRAND_ADMIN", "SELLER"].includes(role)) {
      return NextResponse.json({ error: "권한 없음" }, { status: 403 });
    }

    const product = await prisma.product.findUnique({
      where: { id: params.id },
    });
    if (!product) {
      return NextResponse.json({ error: "상품을 찾을 수 없습니다" }, { status: 404 });
    }

    // Check brand ownership
    if (role === "BRAND_ADMIN") {
      const brand = await prisma.brandProfile.findUnique({
        where: { userId: session.user!.id },
      });
      if (!brand || product.brandId !== brand.id) {
        return NextResponse.json({ error: "이 상품에 대한 권한이 없습니다" }, { status: 403 });
      }
    }

    // Check seller ownership — 셀러는 본인이 직접 등록한 상품만 수정 가능
    if (role === "SELLER") {
      const sellerProfile = await prisma.sellerProfile.findUnique({
        where: { userId: session.user!.id },
      });
      if (!sellerProfile || product.sellerId !== sellerProfile.id) {
        return NextResponse.json({ error: "본인이 등록한 상품만 수정할 수 있습니다" }, { status: 403 });
      }
    }

    const body = await req.json();
    const {
      name, description, basePrice, comparePrice, supplyPrice, categoryId,
      thumbnail, detailContent, variants, images, badges, isActive,
      shippingFee, freeShipping, freeShippingThreshold, remoteAreaFee, stock, stockBase,
      optionGroups, coupangLowestPrice, naverLowestPrice, requireSellerApproval,
    } = body;

    // 판매가 비노출: 브랜드는 판매가(basePrice)·정가를 입력/수정할 수 없다.
    // 브랜드 요청에 basePrice가 와도 무시하고 기존 판매가를 보존한다.
    const isBrand = role === "BRAND_ADMIN";

    if (!name) {
      return NextResponse.json({ error: "상품명은 필수입니다" }, { status: 400 });
    }
    if (!isBrand && (basePrice === undefined || basePrice === null || basePrice === "")) {
      return NextResponse.json({ error: "상품명과 가격은 필수입니다" }, { status: 400 });
    }

    // 입력 확인 (2026-12-03) — 등록과 같은 규칙
    let cleanName: string;
    let parsedBasePrice: number | undefined;
    let variantInputs: ReturnType<typeof parseVariants> | null = null;
    let stockInput: number | undefined;
    let stockBaseInput: number | null = null;
    let optionGroupsValue: string | null | undefined;
    try {
      cleanName = checkProductName(name);
      if (!isBrand) parsedBasePrice = parsePositivePrice(basePrice, "판매가");
      const priceForVariants = parsedBasePrice ?? Number(product.basePrice);
      if (Array.isArray(variants)) variantInputs = parseVariants(variants, priceForVariants);
      if (stock !== undefined) stockInput = parseStock(stock, "재고");
      if (stockBase !== undefined && stockBase !== null && String(stockBase).trim() !== "") {
        try { stockBaseInput = parseStock(stockBase); } catch { stockBaseInput = null; }
      }
      optionGroupsValue = parseOptionGroups(optionGroups);
    } catch (e) {
      if (e instanceof ProductInputError) return NextResponse.json({ error: e.message }, { status: 400 });
      throw e;
    }

    // 폐쇄몰에도 올리기(2026-12-03) — 최고관리자·(K 라이브 박스) 브랜드만. 셀러 직접 등록 상품은 해당 없음
    let mallInput: ReturnType<typeof parseMallLinkInput>;
    try {
      mallInput = canLinkMall(role) && !product.sellerId ? parseMallLinkInput(body.mall) : undefined;
      await precheckMallLink(cleanName, mallInput, params.id);
    } catch (e) {
      if (e instanceof MallLinkError) return NextResponse.json({ error: e.message }, { status: 400 });
      throw e;
    }

    // 상품 기본 정보 업데이트
    const campaign = role === "SUPER_ADMIN" && body.saleChannel !== undefined
      ? readCampaign(body.saleChannel, body.groupLimit, body.groupEndsAt, body.groupStartsAt === undefined ? product.groupStartsAt : body.groupStartsAt)
      : undefined;
    if (campaign?.saleChannel === "GROUP" && (product.sellerId || product.middleAdminId)) return NextResponse.json({error:"공동구매 채널은 본사 상품으로 설정해 주세요."},{status:400});
    const updateData: any = {
      ...campaign,
      name: cleanName,
      description: description || null,
      detailContent: detailContent || null,
      categoryId: categoryId || null,
      thumbnail: thumbnail || null,
      isActive: isActive !== undefined ? !!isActive : undefined,
      shippingFee: shippingFee !== undefined ? toMoney(shippingFee, 0) : undefined,
      freeShipping: freeShipping !== undefined ? !!freeShipping : undefined,
      freeShippingThreshold: freeShippingThreshold !== undefined ? toMoneyOrNull(freeShippingThreshold) : undefined,
      remoteAreaFee: remoteAreaFee !== undefined ? toMoney(remoteAreaFee, 0) : undefined,
    };

    // 브랜드는 판매가 수정 불가, 공급가만 수정
    if (!isBrand && parsedBasePrice !== undefined) {
      updateData.basePrice = parsedBasePrice;
      if (comparePrice !== undefined) {
        const parsedComparePrice = comparePrice ? parseFloat(String(comparePrice)) : null;
        // 가격 역전 방지 — 정가는 판매가 위에 취소선으로 붙는 비교가라 더 낮을 수 없다.
        if (parsedComparePrice != null && (!Number.isFinite(parsedComparePrice) || parsedComparePrice < parsedBasePrice)) {
          return NextResponse.json(
            { error: "정가는 판매가보다 낮을 수 없습니다" },
            { status: 400 }
          );
        }
        updateData.comparePrice = parsedComparePrice;
      }
    }
    // 셀러 응답의 supplyPrice는 마진이 합산된 노출용 값이므로, 셀러 요청의 공급가는 저장하지 않는다.
    if (supplyPrice !== undefined && role !== "SELLER") {
      updateData.supplyPrice = toMoneyOrNull(supplyPrice);
      // 브랜드가 공급가만 수정하는 경우: 파트너가 아직 가격을 설정하지 않은 상품
      // (마진 미설정 + 판매가가 등록 시 복사된 기존 공급가 그대로)은 복사된 판매가도
      // 새 공급가로 함께 갱신한다 — 판매가<공급가 역전이 생기는 것을 방지.
      if (
        isBrand &&
        updateData.supplyPrice != null &&
        product.middleAdminMargin == null &&
        product.supplyPrice != null &&
        Number(product.basePrice) === Number(product.supplyPrice)
      ) {
        updateData.basePrice = updateData.supplyPrice;
      }
    }
    // 2026-12-08 공급가가 판매가보다 크면 저장하지 않는다(공급가 제공 상품)
    if (product.priceModel !== "COMMISSION") {
      const finalSupply =
        updateData.supplyPrice !== undefined
          ? updateData.supplyPrice
          : product.supplyPrice != null ? Number(product.supplyPrice) : null;
      const finalBase = updateData.basePrice !== undefined ? Number(updateData.basePrice) : Number(product.basePrice);
      if (finalSupply != null && Number(finalSupply) > finalBase) {
        return NextResponse.json(
          {
            error: isBrand
              ? `공급가(${Number(finalSupply).toLocaleString()}원)가 지금 판매가보다 커서 저장할 수 없어요. 판매가를 먼저 올려 달라고 요청해 주세요.`
              : `공급가(${Number(finalSupply).toLocaleString()}원)가 판매가(${finalBase.toLocaleString()}원)보다 클 수 없어요. 금액을 다시 확인해 주세요.`,
          },
          { status: 400 }
        );
      }
    }
    if (badges !== undefined) {
      updateData.badges = badges && Array.isArray(badges) && badges.length > 0 ? JSON.stringify(badges) : null;
    }
    if (optionGroupsValue !== undefined) {
      updateData.optionGroups = optionGroupsValue;
    }
    // 셀러 판매 승인 받기(2026-12-03) — 브랜드·관리자만
    if (role !== "SELLER" && requireSellerApproval !== undefined) {
      updateData.requireSellerApproval = Boolean(requireSellerApproval);
    }
    // 외부 최저가: 브랜드·관리자만 수정 가능 (셀러는 무시)
    if (role !== "SELLER") {
      if (coupangLowestPrice !== undefined) {
        updateData.coupangLowestPrice = toMoneyOrNull(coupangLowestPrice);
      }
      if (naverLowestPrice !== undefined) {
        updateData.naverLowestPrice = toMoneyOrNull(naverLowestPrice);
      }
    }

    // undefined 값 제거 (기존값 유지)
    Object.keys(updateData).forEach(k => { if (updateData[k] === undefined) delete updateData[k]; });

    // 저장 (2026-12-03)
    //  · 옵션: 지우고 다시 만들지 않고 있는 옵션을 고쳐 쓴다 — 지난 주문의 옵션 연결·재고 복원이 그대로 맞는다
    //  · 재고: 수정 화면을 연 뒤 팔린 수량을 덮어쓰지 않게 '바뀐 만큼만' 반영한다(stockBase 가 올 때)
    const updated = await transactionWithRetry(prisma, async (tx) => {
      // 저장하는 순간에 들어온 주문이 재고에서 빠지지 않게 상품·옵션 줄을 잠그고 읽는다(2026-12-31)
      await tx.$queryRaw`SELECT id FROM products WHERE id = ${params.id} FOR UPDATE`;
      if (variantInputs !== null) await tx.$queryRaw`SELECT id FROM product_variants WHERE productId = ${params.id} FOR UPDATE`;
      if (variantInputs !== null) {
        const sum = await syncVariantsInTx(tx, params.id, variantInputs);
        if (sum !== null) updateData.totalStock = sum;
        else if (stockInput !== undefined) {
          const cur = await tx.product.findUnique({ where: { id: params.id }, select: { totalStock: true } });
          updateData.totalStock = nextProductStock(cur?.totalStock ?? 0, stockInput, stockBaseInput);
        }
      } else if (stockInput !== undefined) {
        const cur = await tx.product.findUnique({ where: { id: params.id }, select: { totalStock: true } });
        updateData.totalStock = nextProductStock(cur?.totalStock ?? 0, stockInput, stockBaseInput);
      }
      let photos: string[] | null = Array.isArray(images) ? images.filter(Boolean) : null;
      if (product.isVoiceRegistered) photos = await editVoiceImages(tx, product, updateData, photos);
      const u = await tx.product.update({ where: { id: params.id, ...(campaign ? { groupReserved: { lte: campaign.groupLimit ?? 0 } } : {}) }, data: updateData });
      // images 업데이트: 제공된 경우 재생성
      if (photos) {
        await tx.productImage.deleteMany({ where: { productId: params.id } });
        if (photos.length > 0) {
          await tx.productImage.createMany({
            data: photos.map((url: string, i: number) => ({
              productId: params.id,
              url,
              alt: `${cleanName} 이미지 ${i + 1}`,
              sortOrder: i,
            })),
          });
        }
      }
      if (session.user?.role === "SUPER_ADMIN") await syncHeadOfficeProduct(tx, u.id);
      return u;
    });

    // 연결된 폐쇄몰 상품 맞추기(이름·사진·설명·옵션, 폐쇄몰 칸이 오면 가격·진열까지) — 실패해도 상품 수정은 그대로
    let mallError: string | null = null;
    try {
      await syncLinkedMall(params.id, mallInput, session.user!.id);
    } catch (e) {
      mallError = e instanceof MallLinkError ? e.message : "폐쇄몰 상품을 맞추지 못했어요. 다시 저장해 주세요.";
      console.error("[products:put] 폐쇄몰 연결 실패", (e as Error)?.message || e);
    }

    return NextResponse.json({ success: true, product: { ...updated, basePrice: Number(updated.basePrice) }, ...(mallError ? { mallError } : {}) });
  } catch (e) {
    if (e instanceof CampaignInputError || (e as {code?:string})?.code === "P2025") return NextResponse.json({error: e instanceof CampaignInputError ? e.message : "이미 주문된 수량을 포함하는 한도로 설정해 주세요."},{status:409});
    console.error(e);
    return NextResponse.json({ error: "수정 실패" }, { status: 500 });
  }
}

export async function DELETE(req: Request, { params }: { params: { id: string } }) {
  // 2026-12-03: 최고관리자만 (예전에는 브랜드 계정이 남의 상품까지 지울 수 있었다)
  //  주문 내역이 있는 상품은 지우지 않고 판매 중지한다 — 상품 관리(api/products/manage) 삭제와 같은 규칙
  const session = await auth();
  if (!session) return NextResponse.json({ error: "인증 필요" }, { status: 401 });
  if (session.user.role !== "SUPER_ADMIN") {
    return NextResponse.json({ error: "권한 없음" }, { status: 403 });
  }
  const productId = String(params.id || "");
  const target = await prisma.product.findUnique({ where: { id: productId }, select: { id: true } });
  if (!target) return NextResponse.json({ error: "상품을 찾을 수 없습니다" }, { status: 404 });
  const orderedCount = await prisma.orderItem.count({ where: { productId } });
  if (orderedCount > 0) {
    await prisma.$transaction([
      prisma.product.update({ where: { id: productId }, data: { isActive: false } }),
      prisma.sellerShopProduct.updateMany({ where: { productId }, data: { isActive: false } }),
    ]);
    await followProductVisibility(productId, false);
    return NextResponse.json({ success: true, softDeleted: true });
  }
  try {
  await prisma.$transaction([
    prisma.shoppingTag.deleteMany({ where: { productId } }),
    prisma.cartItem.deleteMany({ where: { productId } }),
    prisma.wishlist.deleteMany({ where: { productId } }),
    prisma.productImage.deleteMany({ where: { productId } }),
    prisma.productVariant.deleteMany({ where: { productId } }),
    prisma.sellerShopProduct.deleteMany({ where: { productId } }),
    prisma.review.deleteMany({ where: { productId } }),
    prisma.product.delete({ where: { id: productId } }),
  ]);
  await followProductVisibility(productId, false);
  } catch (e) {
    console.error("[products:delete]", (e as Error)?.message || e);
    return NextResponse.json({ error: "패키지 등 다른 곳에서 쓰고 있는 상품이라 삭제할 수 없어요. 판매 중지해 주세요." }, { status: 409 });
  }
  return NextResponse.json({ success: true });
}
