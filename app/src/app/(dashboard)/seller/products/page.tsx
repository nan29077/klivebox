import { redirect } from "next/navigation";
import { PARTNER_PRIVATE } from "@/lib/partnerProducts";
import { displayAccountName } from "@/lib/accountDisplay";
import { auth } from "@/lib/auth";
import { prisma } from "@/lib/prisma";
import { generalTabEnabled } from "@/lib/shopGeneralProducts";
import { formatProductNameForSeller } from "@/lib/productName";
import ProductRegisterForm from "@/components/shared/ProductRegisterForm";
import PackageRegisterForm from "@/components/shared/PackageRegisterForm";
import SellerProductTabs from "@/components/shared/SellerProductTabs";
import CartDiscountSettings from "@/components/seller/CartDiscountSettings";
import LiveOnlyProductManager from "@/components/seller/live/LiveOnlyProductManager";
import ShopExposeManager from "@/components/shared/ShopExposeManager";
import ProductTypeGuideButton from "@/components/seller/ProductTypeGuide";
import { PageHeader } from "@/components/ui/PageHeader";

export const dynamic = "force-dynamic";

export default async function SellerProductsPage() {
  const session = await auth();
  if (session?.user?.role !== "SELLER") redirect("/");

  const seller = await prisma.sellerProfile.findUnique({
    where: { userId: session!.user!.id },
    include: {
      shopExposure: { select: { isEnabled: true, productIds: true } },
      shopProducts: {
        where: { product: { saleChannel: "LIVE" } },
        include: {
          product: {
            include: {
              category: true,
              brand: true,
              _count: { select: { reviews: true } },
            },
          },
        },
        orderBy: { displayOrder: "asc" },
      },
    },
  });

  if (!seller) redirect("/");

  const productTabOn = generalTabEnabled(seller);
  const existingProductIds = seller.shopProducts.map((sp) => sp.productId);

  // 상품 신청 목록은 GET /api/products/request 에서 서버 페이지네이션으로 가져온다.
  // (여기서 전체 목록을 미리 내려주면 상품 수가 늘어날수록 초기 payload만 커지고,
  //  클라이언트 슬라이싱 방식이라 내려준 개수를 넘는 페이지로 이동할 수 없었다)
  // 탭 카운트 표시용: 상품신청 가능 전체 수 + 간편 상품(DirectProduct) 수
  // 2026-11-26 K 라이브 박스: '상품 신청'은 일반(K 라이브 박스) 상품만, '파트너 상품'은 내 소속 파트너 상품만 센다
  const partner = PARTNER_PRIVATE && seller.middleAdminId
    ? await prisma.middleAdminProfile.findUnique({ where: { id: seller.middleAdminId }, select: { id: true, name: true, isActive: true } })
    : null;
  const [availableProductsCount, directProductCount, partnerProductsCount] = await Promise.all([
    prisma.product.count({
      where: {
        isActive: true,
        isApproved: true,
        sellerId: null,
        id: { notIn: existingProductIds },
        saleChannel:"LIVE",
        ...(PARTNER_PRIVATE ? { middleAdminId: null } : {}),
      },
    }),
    prisma.directProduct.count({ where: { sellerId: seller.id } }),
    partner
      ? prisma.product.count({ where: { saleChannel:"LIVE", isActive: true, isApproved: true, sellerId: null, middleAdminId: partner.id, id: { notIn: existingProductIds } } })
      : Promise.resolve(0),
  ]);

  // 상품신청 브랜드별 필터용 — 등록된 전체 브랜드 목록
  const allBrands = await prisma.brandProfile.findMany({
    select: { id: true, brandName: true },
    orderBy: { brandName: "asc" },
  });

  // 셀러 화면: 상품명 포맷 변환 (lib/productName)
  const formatProductName = formatProductNameForSeller;

  // Serialize data for client component
  const tabData: any = {
    currentUserId: session!.user!.id,
    // 셀러 본인이 직접 등록한 상품(Product.sellerId === seller.id) 판별용
    currentSellerId: seller.id,
    shopProducts: seller.shopProducts.map((sp) => ({
      id: sp.id,
      isActive: sp.isActive,
      isApproved: sp.isApproved,
      rejectionReason: sp.rejectionReason || null,
      // 셀러 수수료율: 수수료 제공(COMMISSION) 상품에만 값이 있다.
      // 공급가 제공(SUPPLY) 상품은 수수료 개념이 없으므로 undefined 로 두어 화면에서 숨긴다.
      commissionRate:
        sp.product.priceModel === "COMMISSION" && sp.product.commissionRate != null
          ? Number(sp.product.commissionRate)
          : undefined,
      // 셀러가 신청 시 입력한 판매가 (공급가 제공 상품). 화면에서 기본가보다 우선 표시.
      sellerPrice: sp.sellerPrice != null ? Number(sp.sellerPrice) : null,
      product: {
        id: sp.product.id,
        name: formatProductName(sp.product.name, sp.product.middleAdminId),
        thumbnail: sp.product.thumbnail,
        basePrice: Number(sp.product.basePrice),
        comparePrice: sp.product.comparePrice != null ? Number(sp.product.comparePrice) : null,
        // 상세 모달의 짧은 설명용 — 태그를 걷어내고 300자까지만 보낸다(페이지 용량 절약)
        description: sp.product.description
          ? sp.product.description.replace(/<[^>]+>/g, " ").replace(/\s+/g, " ").trim().slice(0, 300) || null
          : null,
        totalStock: sp.product.totalStock,
        isLiveOnly: sp.product.isLiveOnly,
        isActive: sp.product.isActive,
        // 셀러 본인 등록 상품이면 등록 셀러 id, 브랜드/관리자 상품이면 null
        sellerId: sp.product.sellerId,
        brand: sp.product.brand ? { brandName: sp.product.brand.brandName } : null,
        category: sp.product.category ? { name: sp.product.category.name } : null,
        reviewCount: sp.product._count.reviews,
      },
    })),
    brands: allBrands.map((b) => ({ id: b.id, brandName: b.brandName })),
    availableProductsCount,
    directProductCount,
    partnerName: partner && partner.isActive !== false ? displayAccountName(partner.name) : null,
    partnerProductsCount,
  };

  return (
    <div className="animate-fade-in">
      <PageHeader
        title="상품 관리"
        description="판매할 상품을 등록하고 관리해요"
        actions={
          <>
            <PackageRegisterForm mode="seller" />
            <ProductRegisterForm brands={[]} mode="seller" />
          </>
        }
      />

      {/* 상품 종류가 여러 가지라 헷갈리지 않도록 — 어디서 등록하면 어디에 보이는지 */}
      <div className="mb-4 flex flex-wrap items-center justify-between gap-2 rounded-xl border border-gray-100 bg-white px-4 py-3">
        <p className="text-[12.5px] text-gray-600">
          어디서 등록한 상품이 구매자에게 어디에 보이는지 헷갈리시나요?
        </p>
        <ProductTypeGuideButton />
      </div>

      <ShopExposeManager
        key={String(productTabOn)}
        initialDirectExpose={productTabOn}
        initialNumbering={seller.shopNumbering}
        products={seller.shopProducts
          .filter((sp) => sp.isActive && sp.isApproved && sp.product.isActive && !sp.product.isLiveOnly)
          .map((sp) => ({
            id: sp.id,
            name: formatProductName(sp.product.name, sp.product.middleAdminId),
            thumbnail: sp.product.thumbnail,
            shopNumber: sp.shopNumber,
          }))}
      />

      {/* 장바구니 할인 설정 */}
      <CartDiscountSettings />

      {/* 방송에서 만든 상품은 판매 시간이 따로 있어 아래 목록과 나눠 보여 준다 */}
      {seller.shopProducts.some((sp) => sp.product.isLiveOnly) && <LiveOnlyProductManager editable />}

      <SellerProductTabs data={tabData} />
    </div>
  );
}
