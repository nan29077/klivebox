import { escapeHtml, sanitizeHtml } from "@/lib/sanitizeHtml";
import { isNameCardPath } from "@/lib/live/nameCardShared";
import RefundPolicyBlock from "@/components/shared/RefundPolicyBlock";
import BackLink from "@/components/shared/BackLink";
import { Icon } from '@/components/shared/Icon';
import { notFound } from "next/navigation";
import Link from "next/link";
import { prisma } from "@/lib/prisma";
import { formatPrice } from "@/lib/utils";
import { ChevronRight, Clock3, Package, Radio, Store, Truck } from "lucide-react";
import ShareButton from "@/components/shared/ShareButton";
import SafeImage from "@/components/shared/SafeImage";
import ProductBuySection, {ChoicePrice,ChoiceStock} from "@/components/shared/ProductBuySection";
import { liveUnitPrice } from "@/lib/live/priceServer";
import { cartSessions, outsideLiveWindow } from "@/lib/cartLive";
import { LIVE_PRICE_GRACE_MINUTES } from "@/lib/live/price";
import ProductImageGallery from "@/components/shared/ProductImageGallery";
import ProductDetailTabs from "@/components/shared/ProductDetailTabs";
import { auth } from "@/lib/auth";
import { availableProductStock, orderProductProblem } from "@/lib/productAccess";
import { getHqSettings } from "@/lib/hq/settings";
import { catalogPrice, viewerOf } from "@/lib/hq/pricing";
import CatalogActionBar from "@/components/hq/CatalogActionBar";
import MarketPriceLine from "@/components/mall/MarketPriceLine";
import { productMarketMap } from "@/lib/mall/marketPrice";

export const dynamic = "force-dynamic";

const PRODUCT_PREVIEW_ROLES = ["SUPER_ADMIN", "BRAND_ADMIN", "MIDDLE_ADMIN", "NODE", "SELLER"];

export default async function ProductDetailPage({
  params,
  searchParams,
}: {
  params: Promise<{ id: string }> | { id: string };
  searchParams?: Promise<{ [key: string]: string | string[] | undefined }> | { [key: string]: string | string[] | undefined };
}) {
  const session = await auth();
  // 브랜드 계정: 자신이 등록한 공급가(supplyPrice)만 표시, 파트너 마진 포함 가격 비노출
  const isBrandAdmin = session?.user?.role === "BRAND_ADMIN";
  // Next.js 14.2+ 에서 params는 Promise일 수 있음
  const resolvedParams = await Promise.resolve(params);
  const resolvedSearchParams = searchParams ? await Promise.resolve(searchParams) : {};
  // 셀러샵에서 진입한 경우(?ref=셀러slug) 뒤로가기를 해당 셀러샵 메인으로 연결
  const refSlug = typeof resolvedSearchParams.ref === "string" ? resolvedSearchParams.ref : null;
  const backHref = refSlug ? `/shop/${refSlug}` : "/";
  // 라이브 시청화면(?from=live)에서 진입한 경우에만 뒤로가기 버튼 숨김
  const fromLive = resolvedSearchParams.from === "live";
  // 라이브 팝업(iframe, ?embedded=true) 또는 라이브 진입 시 상단 헤더 전체 숨김
  const embedded = resolvedSearchParams.embedded === "true";
  const hideChrome = fromLive || embedded;
  // 라이브에서 진입 시 URL에 셀러ID 포함 → 셀러샵 미등록 상품도 구매 가능하도록 폴백
  const sellerIdFromUrl = typeof resolvedSearchParams.sellerId === "string" ? resolvedSearchParams.sellerId : null;
  // 방송 화면에서 진입 시 URL에 방송 ID 포함(?live=) → 방송 중이면 방송 특가를 보여 주고 결제까지 같은 값으로 이어간다
  const liveIdFromUrl = typeof resolvedSearchParams.live === "string" ? resolvedSearchParams.live : null;
  // 방송 화면(PC 구매창)에서 고른 수량(?qty=) — 결제 화면까지 그대로 이어간다(없으면 1개)
  const qtyFromUrl = Math.min(99, Math.max(1, parseInt(typeof resolvedSearchParams.qty === "string" ? resolvedSearchParams.qty : "1", 10) || 1));
  const id = resolvedParams.id;
  // id가 유효한지 먼저 확인
  if (!id || typeof id !== "string" || id.length < 1) {
    notFound();
  }

  let product;
  try {
    product = await prisma.product.findUnique({
      where: { id },
      include: {
        brand: true,
        category: true,
        variants: { where: { isActive: true }, orderBy: { sortOrder: "asc" } },
        images: { orderBy: { sortOrder: "asc" } },
        reviews: {
          where: { isVisible: true, isHidden: false },
          include: { user: { select: { name: true, avatar: true } } },
          orderBy: { createdAt: "desc" },
          take: 50, // 화면에는 최근 50개, 개수·평점은 아래에서 전체 리뷰로 계산
        },
        sellerProducts: {
          where: { isActive: true },
          include: { seller: { select: { id: true, shopName: true, shopLogo: true, slug: true, category: true } } },
          take: 30, // 승인된 판매 셀러만 골라 5곳까지 쓴다(아래)
        },
      },
    });
  } catch (e: any) {
    console.error("Product fetch error:", e?.message || e);
    // Prisma 오류 (잘못된 ID 형식 등)는 notFound로 처리
    notFound();
  }

  if (!product) notFound();

  // 방송 전용 상품(2026-12-24)은 브랜드 상품 화면이 아니라 언제나 구매 화면으로 연다
  const catalogView = !refSlug && !fromLive && !embedded && !sellerIdFromUrl && !product.isLiveOnly;

  // 2026-11-26 저녁: 판매 승인 전 브랜드 상품은 구매자·비로그인 화면에서 열지 않는다(관리자·브랜드·파트너·총판·셀러는 확인용으로 열 수 있음)
  if (!product.isApproved && !product.sellerId && !PRODUCT_PREVIEW_ROLES.includes(String(session?.user?.role ?? ""))) notFound();
  // 판매 셀러 = 승인된 내 샵 상품(또는 셀러 본인 등록 상품)만 — 서버 주문 확인과 같은 기준
  {
    const ownerSellerId = product.sellerId;
    product.sellerProducts = product.sellerProducts.filter((sp) => sp.isApproved || sp.sellerId === ownerSellerId).slice(0, 5);
  }

  // Safely convert all Decimal values to numbers to prevent serialization errors
  const basePrice = Number(product.basePrice) || 0;
  const comparePrice = product.comparePrice ? Number(product.comparePrice) : null;

  // 배송 정보
  const shippingFee = Number(product.shippingFee) || 0;
  const isFreeShipping = product.freeShipping || shippingFee === 0;
  const freeShippingThreshold = product.freeShippingThreshold ? Number(product.freeShippingThreshold) : null;
  const remoteAreaFee = Number(product.remoteAreaFee) || 0;
  const shippingLabel = isFreeShipping
    ? "무료배송"
    : freeShippingThreshold
      ? `배송비 ${formatPrice(shippingFee)} · ${formatPrice(freeShippingThreshold)} 이상 무료배송`
      : `배송비 ${formatPrice(shippingFee)}`;

  const allImages = product.images.length > 0
    ? product.images.map((img) => img.url)
    : product.thumbnail
      ? [product.thumbnail]
      : [];

  const reviewStats = await prisma.review.aggregate({
    where: { productId: product.id, isVisible: true, isHidden: false }, _avg: { rating: true }, _count: true,
  });
  const avgRating = reviewStats._avg.rating ?? 0, reviewCount = reviewStats._count;

  // 라이브에서 진입 시 sellerIdFromUrl을 최우선 적용 (셀러 미등록 상품도 구매 가능하도록)
  // 방송 전용 상품은 만든 셀러만 판다
  const defaultSellerId = (product.isLiveOnly ? product.sellerId : null)
    || sellerIdFromUrl
    || product.sellerProducts[0]?.sellerId
    || null;
  // 방송 상품은 주문 시와 똑같이 판매 중지·판매 가능 시간 등을 확인한다.
  const checkSale = product.isLiveOnly || fromLive || embedded || !!liveIdFromUrl;
  // 예정 방송·끝난 지 24시간이 지난 방송에서 열어도 일반 상품은 평소 가격으로 판다(2026-12-30)
  const outside = liveIdFromUrl && defaultSellerId ? await outsideLiveWindow(liveIdFromUrl, defaultSellerId, [product.id]) : null;
  const liveId = outside ? null : liveIdFromUrl;
  const sessionInfo = liveId && defaultSellerId ? (await cartSessions([{
    id:product.id, sellerId:defaultSellerId, productId:product.id, liveStreamId:liveId,
  }])).get(product.id) : null;
  const saleClosed = !!sessionInfo?.closed || !product.isActive || (checkSale && (
    defaultSellerId ? (await orderProductProblem(defaultSellerId, product)) !== null : product.isLiveOnly
  ));
  const stock = availableProductStock(product);

  // Serialize variant data
  const variants = product.variants.map(v => ({
    id: v.id,
    name: v.name,
    price: Number(v.price) || 0,
    stock: v.stock,
  }));

  // 다차원 옵션 그룹 파싱
  let optionGroups: { groupName: string; options: string[] }[] = [];
  try {
    const raw = (product as any).optionGroups;
    if (raw) optionGroups = JSON.parse(raw);
  } catch {};

  // Serialize seller products
  const sellerProducts = product.sellerProducts.map(sp => ({
    id: sp.id,
    sellerId: sp.sellerId,
    sellerPrice: sp.sellerPrice != null ? Number(sp.sellerPrice) : null,
    seller: {
      shopName: sp.seller.shopName,
      shopLogo: sp.seller.shopLogo,
      slug: sp.seller.slug,
      category: sp.seller.category,
    },
  }));

  // 브랜드 계정: 파트너 마진이 반영된 basePrice 대신 자신이 등록한 supplyPrice를 표시
  const displayPrice = isBrandAdmin
    ? (product.supplyPrice != null ? Number(product.supplyPrice) : 0)
    : basePrice; // 판매가는 관리자가 확정한 basePrice (주문 결제가와 동일)
  // 브랜드 계정에는 정가(comparePrice) 및 할인율 표시 안 함
  const effectiveComparePrice = isBrandAdmin ? null : comparePrice;
  const discountPercent = effectiveComparePrice && effectiveComparePrice > displayPrice
    ? Math.round((1 - displayPrice / effectiveComparePrice) * 100)
    : 0;

  // 브랜드 상품 화면: 보는 사람에 따라 가격과 버튼을 다르게 (공급가는 셀러·최고관리자에게만 계산해 넘긴다)
  const viewer = viewerOf(session?.user?.role);
  const catalogConfig = catalogView ? (await getHqSettings()).config.catalog : null;
  const catalog = catalogConfig ? catalogPrice(product, viewer, catalogConfig.priceMode) : null;
  // 쿠팡·네이버 최저가 (2026-11-24) — 상품가 기준. 브랜드 계정(공급가 화면)에는 보여 주지 않는다
  const myPrice = catalog ? (catalog.kind === "public" ? catalog.listPrice ?? 0 : catalog.salePrice) : displayPrice;
  // 방송 특가(2026-12-02) — 방송에서 들어온 경우만, 방송 중일 때만. 결제 화면·주문 API 와 같은 함수라 "보이는 가격 = 결제 가격".
  // 조건이 맞지 않으면 null(평소 가격 그대로). 브랜드 계정(공급가 화면)에는 적용하지 않는다.
  // 2026-12-17: 방송 화면의 구매 창(from=live·끼워 넣은 창)은 결제 화면과 같이 방송 종료 후 24시간까지 특가를 보여 준다
  //  (예전에는 창에는 정가, 결제 화면에는 특가가 보여 금액이 달랐다)
  const livePricePhase = liveIdFromUrl || fromLive || embedded ? "order" as const : "display" as const;
  const liveDeal = liveId && defaultSellerId && !isBrandAdmin
    ? await liveUnitPrice({ sellerId: defaultSellerId, productId: product.id, unitPrice: basePrice, liveStreamId: liveId, phase: livePricePhase })
    : null;
  // 끝난 방송의 유예 특가면 언제까지인지 알려 준다
  const liveDealUntil = liveDeal && livePricePhase === "order"
    ? await prisma.liveStream.findUnique({ where: { id: liveDeal.liveStreamId }, select: { status: true, endedAt: true } })
        .then(l => (l?.status === "ENDED" && l.endedAt ? new Date(l.endedAt.getTime() + LIVE_PRICE_GRACE_MINUTES * 60_000) : null))
        .catch(() => null)
    : null;
  const market = isBrandAdmin
    ? null
    : (await productMarketMap([{ id: product.id, price: basePrice, coupangLowestPrice: product.coupangLowestPrice, naverLowestPrice: product.naverLowestPrice }]).catch(() => new Map())).get(product.id) ?? null;
  let inMyShop = false;
  if (catalogView && session?.user?.role === "SELLER" && session.user.id) {
    inMyShop = await prisma.sellerShopProduct
      .findFirst({ where: { productId: product.id, seller: { userId: session.user.id } }, select: { id: true } })
      .then(Boolean)
      .catch(() => false);
  }

  // Build reviews HTML for tabs component
  const reviewsHtml = product.reviews.map(r => `
    <div class="pb-3 border-b border-gray-100 last:border-0 mb-3">
      <div class="flex items-center gap-2 mb-1.5">
        <div class="flex gap-0.5">
          ${Array.from({ length: 5 }).map((_, i) =>
            `<svg width="10" height="10" viewBox="0 0 24 24" fill="${i < r.rating ? 'black' : 'none'}" stroke="${i < r.rating ? 'black' : '#e5e7eb'}" stroke-width="2"><polygon points="12 2 15.09 8.26 22 9.27 17 14.14 18.18 21.02 12 17.77 5.82 21.02 7 14.14 2 9.27 8.91 8.26 12 2"/></svg>`
          ).join('')}
        </div>
        <span class="text-[11px] text-gray-500 font-medium">${escapeHtml(r.user.name || '익명')}</span>
        <span class="text-[10px] text-gray-300">${new Date(r.createdAt).toLocaleDateString('ko-KR')}</span>
      </div>
      <p class="text-sm text-gray-700 leading-relaxed">${escapeHtml(r.content)}</p>
    </div>
  `).join('') + (reviewCount > product.reviews.length
    ? `<p class="py-2 text-center text-[12px] text-gray-500">최근 리뷰 ${product.reviews.length}개를 보여 드려요.</p>` : "");

  const header = !hideChrome && (
    <div className="sticky top-0 z-30 bg-white/95 backdrop-blur-sm border-b border-gray-100">
      <div className="flex items-center justify-between px-3 h-14">
        <BackLink fallback={backHref} className="-ml-1 p-1.5 text-gray-900 hover:opacity-60 transition-opacity" aria-label="뒤로 가기">
          <Icon name="ArrowRight" size={28} strokeWidth={1.5} className="rotate-180" />
        </BackLink>
        {product.isVoiceRegistered && <span className="text-[15px] font-bold text-slate-900">상품 상세</span>}
        <ShareButton title={product.name} />
      </div>
    </div>
  );

  const priceClass = product.isVoiceRegistered
    ? "text-[clamp(22px,6.6vw,30px)] font-extrabold leading-tight tracking-tight text-brand-700"
    : "text-xl font-bold text-gray-900";
  const priceBlock = catalog ? (
    <div className="px-4 pb-4">
      {catalog.kind === "public" ? (
        <div>
          <p className="text-[11px] text-gray-400">정상 판매가</p>
          <p className="text-xl font-bold text-gray-900 min-h-[28px]">
            {catalog.listPrice !== null ? formatPrice(catalog.listPrice) : ""}
          </p>
          {catalogConfig?.guestNotice && (
            <p className="mt-2 text-[12px] text-gray-500">{catalogConfig.guestNotice}</p>
          )}
        </div>
      ) : (
        <dl className="grid grid-cols-3 gap-2 text-center">
          <div className="rounded-xl bg-gray-50 px-2 py-2.5">
            <dt className="text-[11px] text-gray-400">정상 판매가</dt>
            <dd className="text-[14px] font-semibold text-gray-500 line-through decoration-gray-300">
              {catalog.listPrice !== null ? formatPrice(catalog.listPrice) : "-"}
            </dd>
          </div>
          <div className="rounded-xl bg-brand-50 px-2 py-2.5">
            <dt className="text-[11px] text-brand-700">라이브 판매가</dt>
            <dd className="text-[15px] font-bold text-gray-900">{formatPrice(catalog.salePrice)}</dd>
          </div>
          <div className="rounded-xl bg-gray-900 px-2 py-2.5">
            <dt className="text-[11px] text-gray-300">{catalog.supply.type === "supply" ? "공급가" : "수수료"}</dt>
            <dd className="text-[15px] font-bold text-white">
              {catalog.supply.type === "supply"
                ? formatPrice(catalog.supply.amount)
                : catalog.supply.rate !== null
                  ? `${catalog.supply.rate}%`
                  : formatPrice(catalog.supply.amount ?? 0)}
            </dd>
          </div>
        </dl>
      )}
      <MarketPriceLine variant="detail" market={market} price={myPrice || undefined} />
    </div>
  ) : (
    <div className={product.isVoiceRegistered ? "mt-1.5" : "px-4 pb-4"}>
      {liveDeal ? (
        <div>
          <div className="flex items-baseline gap-2 flex-wrap">
            <span className="text-xl font-bold text-red-500">{Math.round((1 - liveDeal.price / liveDeal.listPrice) * 100)}%</span>
            <span className={priceClass}>{formatPrice(liveDeal.price)}</span>
            <span className="text-sm text-gray-400 line-through">{formatPrice(liveDeal.listPrice)}</span>
            <span className="text-[10px] bg-rose-50 text-rose-600 px-1.5 py-0.5 rounded-full font-bold">방송 특가</span>
          </div>
          <p className="mt-1 text-[11px] text-gray-500">
            {liveDealUntil
              ? `방송은 끝났지만 ${liveDealUntil.toLocaleTimeString("ko-KR", { timeZone: "Asia/Seoul", hour: "numeric", minute: "2-digit" })}까지 이 가격으로 살 수 있어요. `
              : `방송 종료 후 24시간까지 이 가격으로 살 수 있어요.`}
          </p>
        </div>
      ) : (
        <div className={product.isVoiceRegistered ? "flex flex-wrap items-baseline gap-x-2" : "flex items-baseline gap-2"}>
          {discountPercent > 0 && (
            <span className="text-xl font-bold text-red-500">{discountPercent}%</span>
          )}
          <span className={priceClass}>
            {isBrandAdmin ? `공급가 ${formatPrice(displayPrice)}` : formatPrice(displayPrice)}
          </span>
          {discountPercent > 0 && effectiveComparePrice && (
            <span className="text-sm text-gray-400 line-through">
              {formatPrice(effectiveComparePrice)}
            </span>
          )}
        </div>
      )}
      {outside?.priceEnded && !saleClosed && (
        <p className="mt-1 text-xs text-gray-600" data-testid="live-price-ended">방송 특가 기간이 끝나 평소 가격으로 판매해요.</p>
      )}
      <MarketPriceLine variant="detail" market={market} price={myPrice || undefined} />
    </div>
  );

  const liveSheet = fromLive && embedded && !!liveIdFromUrl;
  const withPurchase = (detailBody: React.ReactNode, intro?:React.ReactNode) => catalogView ? (
    <>
      {intro}
      {detailBody}
      <CatalogActionBar
        productId={product.id}
        productName={product.name}
        role={session?.user?.role ?? null}
        inMyShop={inMyShop}
      />
    </>
  ) : (
    <ProductBuySection
      liveSheet={liveSheet}
      intro={intro}
      productId={product.id}
      basePrice={displayPrice}
      variants={variants}
      optionGroups={optionGroups}
      defaultSellerId={defaultSellerId}
      fromLive={fromLive}
      liveStreamId={liveId}
      sessionInfo={sessionInfo}
      livePrice={liveDeal?.price ?? null}
      quantity={qtyFromUrl}
      productName={product.name}
      saleClosed={saleClosed}
      stock={stock}
      isVoice={product.isVoiceRegistered}
    >
      {detailBody}
    </ProductBuySection>
  );

  if (product.isVoiceRegistered) {
    // 셀러가 사진을 추가했다면 자동 생성 카드보다 먼저 보여 준다.
    const photos = allImages.filter((url) => !isNameCardPath(url));
    const card = allImages.find(isNameCardPath);
    const seller = sellerProducts.find((sp) => sp.sellerId === defaultSellerId)?.seller
      ?? (product.sellerId && product.sellerId === defaultSellerId
        ? await prisma.sellerProfile.findUnique({
            where: { id: product.sellerId },
            select: { shopName: true, shopLogo: true, slug: true },
          })
        : null);
    // 일반 상품의 탭에서 불러오는 배송·교환 규정은 입력된 것만 표시한다.
    const policies = await prisma.setting.findMany({
      where: { key: { in: ["shippingPolicy", "refundPolicy"] } },
      select: { key: true, value: true },
    });
    const shippingPolicy = policies.find((p) => p.key === "shippingPolicy")?.value.trim();
    const refundPolicy = policies.find((p) => p.key === "refundPolicy")?.value.trim();
    const sellerInfo = seller && (
      <>
        {seller.shopLogo && (
          <SafeImage src={seller.shopLogo} alt="" width={28} height={28} className="h-7 w-7 shrink-0 rounded-full object-cover" />
        )}
        <span>{seller.shopName}</span>
      </>
    );

    const intro = (
        <div className="voice-summary bg-white px-4 py-5 sm:px-6 sm:py-6">
          <div className="voice-heading flex items-center gap-4 sm:gap-6">
            {!photos.length && card && (
              <div className="voice-art grid w-[39%] max-w-[212px] shrink-0 place-items-center">
                <SafeImage
                  src={card}
                  alt={`${product.name} 상품 카드`}
                  width={800}
                  height={800}
                  className="aspect-square h-auto w-full rounded-2xl object-contain ring-1 ring-inset ring-black/5"
                />
              </div>
            )}
            <div className="voice-title min-w-0 grow">
              {product.isLiveOnly && (
                <span className="mb-2 inline-flex items-center gap-1 rounded-md bg-brand-50 px-2 py-1 text-xs font-bold text-brand-700">
                  <Radio size={15} aria-hidden="true" /> 방송 상품
                </span>
              )}
              <h1 className="break-keep !text-[clamp(18px,5.2vw,24px)] !font-bold !leading-snug tracking-tight">
                {product.name}
              </h1>
              {!catalog && <ChoicePrice>{priceBlock}</ChoicePrice>}
            </div>
          </div>
          {catalog && <div className="mt-4">{priceBlock}</div>}

          {product.isLiveOnly && (
            <div
              data-testid="live-only-notice"
              className={`mt-5 flex items-center gap-3 rounded-2xl p-3.5 text-sm leading-relaxed ${saleClosed ? "bg-slate-100 text-slate-700" : "bg-brand-50 text-brand-900"}`}
            >
              <Clock3 className="shrink-0" size={23} aria-hidden="true" />
              <p className="break-keep">
                {saleClosed ? (
                  <><strong>이 방송 상품은 지금 판매 시간이 아니에요.</strong> 방송 중과 방송 종료 후 24시간 동안만 구매할 수 있어요.</>
                ) : (
                  <>방송에서 소개한 상품이에요. 방송이 끝나도 <strong className="text-brand-700">24시간 동안 구매</strong>할 수 있어요.</>
                )}
              </p>
            </div>
          )}

          <dl className="mt-2 divide-y divide-slate-100 text-sm">
            <div className="flex items-center justify-between gap-4 py-3.5">
              <dt className="flex shrink-0 items-center gap-2 text-slate-600">
                <Package size={17} aria-hidden="true" /> 남은 재고
              </dt>
              <dd className="font-bold tabular-nums">
                <ChoiceStock stock={stock}/>
              </dd>
            </div>
            <div className="flex items-start justify-between gap-4 py-3.5">
              <dt className="flex shrink-0 items-center gap-2 text-slate-600">
                <Truck size={17} aria-hidden="true" /> 배송 안내
              </dt>
              <dd className="break-keep text-right font-semibold">
                {shippingLabel}
                {remoteAreaFee > 0 && <p className="mt-1 text-xs font-normal text-slate-600">도서산간 +{formatPrice(remoteAreaFee)}</p>}
              </dd>
            </div>
            {seller && (
              <div className="flex items-center justify-between gap-4 pt-3.5">
                <dt className="flex shrink-0 items-center gap-2 text-slate-600">
                  <Store size={17} aria-hidden="true" /> 판매 셀러
                </dt>
                <dd className="text-right font-semibold">
                  {hideChrome ? (
                    <div className="flex items-center gap-2">{sellerInfo}</div>
                  ) : (
                    <Link href={`/shop/${seller.slug}`} className="flex min-h-10 items-center gap-2 text-brand-700 hover:underline">
                      {sellerInfo}
                      <ChevronRight size={16} className="shrink-0" aria-hidden="true" />
                    </Link>
                  )}
                </dd>
              </div>
            )}
          </dl>
        </div>
    );
    const gallery = photos.length > 0 && <ProductImageGallery images={photos} productName={product.name} />;
    return (
      <div className="bg-white text-slate-900 [overflow-wrap:anywhere]" data-product-detail data-testid="voice-product-detail" data-voice-product={hideChrome ? "embedded" : "page"}>
        {header}
        {withPurchase(
          <div className="divide-y divide-slate-100 bg-white px-4 sm:px-6">
            {(product.description?.trim() || product.detailContent?.trim()) && (
              <section className="space-y-3 border-t border-slate-100 py-5">
                <h2 className="font-bold">상품 상세정보</h2>
                {product.description && <p className="whitespace-pre-line text-sm leading-relaxed text-slate-700">{product.description}</p>}
                {product.detailContent && (
                  <div className="product-detail-content overflow-x-auto text-sm text-slate-700"
                    dangerouslySetInnerHTML={{ __html: sanitizeHtml(product.detailContent) }} />
                )}
              </section>
            )}
            {product.reviews.length > 0 && (
              <details className="py-4">
                <summary className="cursor-pointer text-sm font-bold">리뷰 {reviewCount}개 · 평점 {avgRating.toFixed(1)}</summary>
                <div className="mt-4" dangerouslySetInnerHTML={{ __html: reviewsHtml }} />
              </details>
            )}
            {(shippingPolicy || refundPolicy) && (
              <details className="space-y-3 py-4">
                <summary className="cursor-pointer text-sm font-bold">배송·교환 안내</summary>
                {shippingPolicy && <p className="whitespace-pre-line text-sm leading-relaxed text-slate-700">{shippingPolicy}</p>}
                {refundPolicy && <RefundPolicyBlock text={refundPolicy} />}
              </details>
            )}
          </div>,
          <>{gallery}{intro}</>
        )}
      </div>
    );
  }

  const detailBody = (
    <>
      {product.isLiveOnly && (
        <div className="mx-4 my-4 rounded-xl border border-brand-100 bg-brand-50 px-4 py-3 text-[13px] leading-relaxed text-brand-900" data-testid="live-only-notice">
          {saleClosed
            ? "이 방송 상품은 지금 판매 시간이 아니에요. 방송 중과 방송 종료 후 24시간 동안만 구매할 수 있어요."
            : "방송에서 소개한 상품이에요. 방송이 끝나도 24시간 동안 구매할 수 있어요."}
        </div>
      )}
      {/* ── Seller Info ── 라이브 시청 화면에서 연 상세(from=live·끼워 넣은 창)에서는 다른 판매 셀러 목록을 숨긴다(2026-12-16) */}
      {sellerProducts.length > 0 && !hideChrome && (
        <>
          <div className="px-4 py-4">
            <h2 className="text-[15px] font-bold text-gray-900 mb-3">판매 라이브 셀러</h2>
            <div className="space-y-2">
              {sellerProducts.map((sp) => (
                <Link
                  key={sp.id}
                  href={`/shop/${sp.seller.slug}`}
                  className="flex items-center gap-3 p-3 bg-gray-50 rounded-xl hover:bg-gray-100 transition-colors"
                >
                  <div className="w-10 h-10 rounded-full overflow-hidden bg-white flex-shrink-0">
                    <SafeImage src={sp.seller.shopLogo} alt={sp.seller.shopName} width={40} height={40} fallbackText={sp.seller.shopName.charAt(0)} />
                  </div>
                  <div className="flex-1 min-w-0">
                    <p className="text-sm font-medium text-gray-900 truncate">{sp.seller.shopName}</p>
                    {sp.seller.category && <p className="text-xs text-gray-400 truncate">{sp.seller.category}</p>}
                  </div>
                  <Icon name="ChevronDown" size={16} className="text-gray-300 -rotate-90" />
                </Link>
              ))}
            </div>
          </div>
          <div className="h-2 bg-gray-50" />
        </>
      )}

      {/* ── Tabbed Detail / Reviews / Shipping Info ── */}
      <ProductDetailTabs
        description={product.description}
        detailContent={product.detailContent}
        reviewCount={reviewCount}
        reviewsHtml={reviewsHtml}
        embedded={hideChrome}
      />

    </>
  );

  const overview = (
    <>

      {/* ── Product Images Gallery (Client Component) ── */}
      <ProductImageGallery images={allImages} productName={product.name} />

      {/* ── Brand & Name ── */}
      <div className="px-4 pt-5 pb-3">
        {product.brand && (
          <p className="text-xs text-gray-400 tracking-wide uppercase mb-1">
            {product.brand.brandName}
          </p>
        )}
        <h1 className="text-[17px] font-semibold text-gray-900 leading-snug">
          {product.name}
        </h1>

        {/* Rating */}
        {avgRating > 0 && (
          <div className="flex items-center gap-1.5 mt-2">
            <div className="flex items-center gap-0.5">
              {Array.from({ length: 5 }).map((_, i) => (
                <Icon name="Star" key={i} size={12} className={i < Math.round(avgRating) ? "fill-black text-black" : "text-gray-200"} />
              ))}
            </div>
            <span className="text-xs text-gray-500">{avgRating.toFixed(1)}</span>
            <span className="text-xs text-gray-300">|</span>
            <span className="text-xs text-gray-400">리뷰 {reviewCount}</span>
          </div>
        )}
      </div>

      {priceBlock}

      <div className="h-2 bg-gray-50" />

      {/* ── Shipping & Benefits ── */}
      <div className="px-4 py-4">
        <div className="space-y-3">
          <div className="flex items-center gap-3 text-sm text-gray-600">
            <Icon name="Truck" size={18} strokeWidth={1.5} className="text-gray-400 flex-shrink-0" />
            <span>
              {shippingLabel} · 3~5일 이내 배송
              {remoteAreaFee > 0 && <span className="text-gray-400"> (도서산간 +{formatPrice(remoteAreaFee)})</span>}
            </span>
          </div>
          {/* 임시 비노출 (교환·환불 규정 정비 전까지) — 살릴 때 주석 해제
          <div className="flex items-center gap-3 text-sm text-gray-600">
            <Icon name="Reorder" size={18} strokeWidth={1.5} className="text-gray-400 flex-shrink-0" />
            <span>7일 이내 무료 반품</span>
          </div>
          */}
          <div className="flex items-center gap-3 text-sm text-gray-600">
            <Icon name="Certified" size={18} strokeWidth={1.5} className="text-gray-400 flex-shrink-0" />
            <span>정품 보장</span>
          </div>
        </div>
      </div>

      <div className="h-2 bg-gray-50" />

    </>
  );

  return (
    <div className="animate-fade-in bg-white" data-product-detail>
      {header}
      {withPurchase(detailBody, overview)}
    </div>
  );
}
