import { createHash } from "node:crypto";
import { ORDER_BUSY_MESSAGE, isDbBusy, transactionWithRetry } from "@/lib/txRetry";
import { SHOP_CLOSED_MESSAGE, isShopOpen } from "@/lib/shopOpen";
import { liveCouponExpired } from "@/lib/live/couponExpiry";
import { orderCardRate } from "@/lib/cardFee";
import { orderAgencySnapshot } from "@/lib/agency";
import { recordPartnerAgencyOrder } from "@/lib/partnerAgency";
import { isDeepStrictEqual } from "node:util";
import { livePriceWindowOpen } from "@/lib/live/price";
import { CART_CHECKOUT_LIMIT, CART_LIMIT_MESSAGE } from "@/lib/cartLimits";
import { orderAppearanceSnapshots } from "@/lib/liveChannel";
import { NextResponse } from "next/server";
import type { Prisma } from "@/generated/prisma";
import { auth } from "@/lib/auth";
import {hasOptionGroups} from "@/lib/purchaseStock";
import { prisma } from "@/lib/prisma";
import { computeSellerMargin } from "@/lib/margin";
import { computePartnerCommissions } from "@/lib/partnerCommission";
import { toShippingItem } from "@/lib/shipping";
import { planBundleShipping, type ShippingItem } from "@/lib/quickProductShipping";
import { outsideLiveWindow } from "@/lib/cartLive";
import { ShippingBundleChangedError, loadShippingBundle, lockShippingBundle, liveShippingBundle, PendingCheckoutError, addressKey, inLiveWindow } from "@/lib/shippingBundle";
import { getPlatformFees, productSettlementRecipient } from "@/lib/settlement";
import { recordShortformOrders, shortformUnitPrice, type ShortformLinePrice } from "@/lib/shortform/order";
import { liveUnitPrice, recordLivePriceOrders, type LiveLinePrice } from "@/lib/live/priceServer";
import { reserveStockInTx, StockShortageError, type StockOp } from "@/lib/orderStock";
import { generateGuestToken, setGuestOrderCookie } from "@/lib/guestOrder";
import { parseQuickProductOptions, resolveSelectedOptions } from "@/lib/quickProduct";
import { orderProductProblem } from "@/lib/productAccess";
import { recordOrderCouponUse } from "@/lib/orderCoupon";
import { recordOrderSplits } from "@/lib/partnerSplit";
import { attachViewerKey, viewerKeyFromCookieHeader } from "@/lib/live/viewerLog";

export const dynamic = "force-dynamic";

/** 쿠폰이 이미 사용됨(동시 주문) — 트랜잭션을 되돌리고 409 로 알린다 (2026-12-07) */
class CouponAlreadyUsedError extends Error {}
class CouponSoldOutError extends Error {}

// 주문 목록 조회
export async function GET() {
  const session = await auth();
  if (!session?.user?.id) return NextResponse.json({ error: "로그인이 필요합니다." }, { status: 401 });
  const { role, id: userId } = session.user;
  let where: Prisma.OrderWhereInput = {};
  let itemScope: Prisma.OrderItemWhereInput | undefined;
  let partnerSellers = new Set<string>();
  const supplyPrices = new Map<string, number>();

  if (role === "BUYER") {
    where = { userId };
  } else if (role === "SELLER") {
    where = { seller: { userId } };
  } else if (role === "BRAND_ADMIN") {
    const products = await prisma.product.findMany({
      where: { brand: { userId } }, select: { id: true, supplyPrice: true },
    });
    for (const product of products) supplyPrices.set(product.id, Number(product.supplyPrice ?? 0));
    itemScope = { itemType: "PRODUCT", productId: { in: products.map(p => p.id) } };
    where = { items: { some: itemScope } };
  } else if (role === "MIDDLE_ADMIN") {
    const middle = await prisma.middleAdminProfile.findUnique({
      where: { userId }, select: {
        sellers: { select: { id: true } },
        products: { where: { brandId: null, sellerId: null }, select: { id: true } },
        brands: { select: { products: { select: { id: true } } } },
      },
    });
    if (!middle) return NextResponse.json({ orders: [] });
    const sellerIds = middle.sellers.map(s => s.id);
    partnerSellers = new Set(sellerIds);
    const productIds = [...middle.products, ...middle.brands.flatMap(b => b.products)].map(p => p.id);
    const products = { itemType: "PRODUCT", productId: { in: productIds } };
    where = { OR: [{ sellerId: { in: sellerIds } }, { items: { some: products } }] };
    itemScope = { OR: [{ order: { sellerId: { in: sellerIds } } }, products] };
  } else if (role !== "SUPER_ADMIN") {
    return NextResponse.json({ error: "주문 목록을 조회할 권한이 없습니다." }, { status: 403 });
  }

  const orders = await prisma.order.findMany({
    where, orderBy: { createdAt: "desc" }, take: 50,
    select: {
      id: true, orderNumber: true, sellerId: true, status: true, paymentStatus: true,
      createdAt: true, paidAt: true, shippedAt: true, deliveredAt: true, cancelledAt: true,
      deliveryStatus: true, deliveryTracking: true, deliveryCourier: true,
      totalAmount: true, shippingFee: true, discountAmount: true, finalAmount: true, partialCancelAmount: true,
      shippingName: true, shippingPhone: true, shippingAddress: true, shippingMemo: true,
      user: { select: { name: true, email: true } }, seller: { select: { shopName: true } },
      items: { where: itemScope, select: {
        id: true, productId: true, variantId: true, productName: true, variantName: true,
        itemType: true, quantity: true, price: true, totalPrice: true, supplyPriceSnap: true,
      } },
    },
  });
  return NextResponse.json({ orders: orders.map(o => {
    const items = o.items.map(i => {
      const price = role === "BRAND_ADMIN" ? Number(i.supplyPriceSnap ?? supplyPrices.get(i.productId) ?? 0) : Number(i.price);
      return {
        id: i.id, productId: i.productId, variantId: i.variantId, itemType: i.itemType,
        productName: i.productName, variantName: i.variantName, quantity: i.quantity, price,
        totalPrice: role === "BRAND_ADMIN" ? price * i.quantity : Number(i.totalPrice),
      };
    });
    const summary = {
      id: o.id, orderNumber: o.orderNumber, sellerId: o.sellerId, seller: o.seller, status: o.status,
      paymentStatus: o.paymentStatus, createdAt: o.createdAt, paidAt: o.paidAt, shippedAt: o.shippedAt,
      deliveredAt: o.deliveredAt, cancelledAt: o.cancelledAt, deliveryStatus: o.deliveryStatus, items,
    };
    if (role === "BRAND_ADMIN" || (role === "MIDDLE_ADMIN" && !partnerSellers.has(o.sellerId))) {
      return { ...summary, itemSubtotal: items.reduce((sum, i) => sum + i.totalPrice, 0) };
    }
    return {
      ...summary, user: o.user, totalAmount: Number(o.totalAmount), finalAmount: Number(o.finalAmount),
      discountAmount: Number(o.discountAmount), shippingFee: Number(o.shippingFee), partialCancelAmount: Number(o.partialCancelAmount),
      shippingName: o.shippingName, shippingPhone: o.shippingPhone, shippingAddress: o.shippingAddress,
      shippingMemo: o.shippingMemo, deliveryTracking: o.deliveryTracking, deliveryCourier: o.deliveryCourier,
    };
  }) });
}

// 주문 생성 — 회원(세션) 및 비회원(게스트) 주문 지원.
// 비회원 주문은 userId=null + guestToken 발급, 응답에 httpOnly 쿠키로 토큰을 내려준다.
export async function POST(request: Request) {
  const session = await auth();
  const sessionUserId = session?.user?.id ?? null;
  const isGuest = !sessionUserId;

  const body = await request.json();
  const {
    sellerId,
    items,
    shippingName,
    shippingPhone,
    shippingAddress,
    shippingMemo,
    snsAccounts,
    couponCode,
  } = body;

  const quoteOnly = body.quoteOnly === true;
  // 예상액 조회는 본인의 기본 배송지만 사용하며 주소 자체는 응답에 포함하지 않는다.
  const estimate = quoteOnly && body.defaultAddress === true;
  const saved = estimate && sessionUserId ? await prisma.address.findFirst({
    where:{userId:sessionUserId}, orderBy:[{isDefault:"desc"},{createdAt:"desc"}],
    select:{address1:true,address2:true},
  }) : null;
  const address = estimate ? [saved?.address1,saved?.address2].filter(Boolean).join(" ").trim()
    : typeof shippingAddress === "string" ? shippingAddress.trim() : "";
  // 같은 결제 시도는 응답을 잃고 다시 보내도 같은 기본 키를 쓴다. 다른 회원 주문은 조회할 수 없다.
  const attemptId = sessionUserId && typeof body.attempt === "string" && /^[a-z0-9-]{20,64}$/i.test(body.attempt)
    ? "c" + createHash("sha256").update(sessionUserId + ":" + body.attempt).digest("hex").slice(0, 24)
    : undefined;
  async function replay() {
    if (!attemptId || !sessionUserId) return null;
    const prior = await prisma.order.findFirst({
      where: { id: attemptId, userId: sessionUserId },
      select: { id: true, paymentStatus: true, orderNumber: true },
    });
    return prior ? NextResponse.json({ code: "REPLAY", prior, error: "이미 접수한 주문이에요. 결제 상태를 확인해 주세요." }, { status: 409 }) : null;
  }
  if (attemptId && !quoteOnly) {
    const response = await replay();
    if (response) return response;
  }

  // SNS 계정 (선택사항) — { platform, handle }[] 형태만 허용. 없으면 null 저장.
  let snsAccountsJson: string | null = null;
  if (Array.isArray(snsAccounts) && snsAccounts.length > 0) {
    const cleaned = snsAccounts
      .filter(
        (s: any) =>
          s && typeof s.platform === "string" && typeof s.handle === "string" && s.handle.trim()
      )
      .map((s: any) => ({ platform: String(s.platform), handle: String(s.handle).trim() }));
    if (cleaned.length > 0) snsAccountsJson = JSON.stringify(cleaned);
  }

  if (!sellerId || !Array.isArray(items) || items.length === 0) {
    return NextResponse.json({ error: "주문 정보가 올바르지 않습니다." }, { status: 400 });
  }

  // 비회원 주문은 주문자 식별·PG 결제자 정보·주문 조회가 전부 배송 정보에 의존한다.
  if (!quoteOnly && isGuest && (!shippingName?.trim() || !shippingPhone?.trim())) {
    return NextResponse.json(
      { error: "비회원 주문은 수령인 이름과 연락처가 필요합니다." },
      { status: 400 },
    );
  }

  // 셀러 존재 확인 (할인/커미션 계산에도 재사용)
  const seller = await prisma.sellerProfile.findUnique({
    where: { id: sellerId },
    include: { user: { select: { isActive: true } } },
  });
  if (!seller) {
    return NextResponse.json({ error: "라이브 셀러를 찾을 수 없습니다." }, { status: 404 });
  }
  if (!isShopOpen(seller)) {
    return NextResponse.json({ error: SHOP_CLOSED_MESSAGE, code: "SHOP_CLOSED" }, { status: 409 });
  }

  // 주문번호 생성
  const now = new Date();
  const orderNumber = `KB${now.getFullYear()}${String(now.getMonth() + 1).padStart(2, "0")}${String(now.getDate()).padStart(2, "0")}-${Math.random().toString(36).substring(2, 8).toUpperCase()}`;

  // 비회원 주문 접근 토큰 — 응답에서 httpOnly 쿠키로 내려주고 이후 본인 확인에 사용.
  const guestToken = isGuest ? generateGuestToken() : null;

  // ─── 정산 스냅샷용 요율 (주문 시점 고정) ───
  // 셀러 개별 요율이 있으면 우선, 없으면 전역 플랫폼 요율. settlement.ts 의 판정과 동일하게 맞춘다.
  const platformFees = await getPlatformFees();
  const sellerFeeRateSnap =
    seller.commissionRate != null ? Number(seller.commissionRate) : platformFees.sellerFeeRate;

  // ─── 금액 계산: 가격·상품명은 전부 서버 DB 기준. 클라이언트 price/productName 무시. ───
  let totalAmount = 0;
  const orderItems: any[] = [];
  // 파트너 브랜드 마진 적립용 — 상품별 브랜드/마진 스냅샷 (OrderItem 에는 저장하지 않음)
  const marginItems: {
    brandId: string | null;
    brandMiddleAdminId: string | null;
    unitMargin: number; // product.middleAdminMargin (단가 기준 스냅샷)
    quantity: number;
    saleAmount: number; // 판매가 × 수량
  }[] = [];
  // 배송비 계산용 — 주문에 포함된 상품들의 배송 설정
  const shippingItems: ShippingItem[] = [];
  // 재고 선점 대상 — 주문 생성 트랜잭션 안에서 조건부 UPDATE 로 원자적으로 차감한다.
  // 일반상품(DirectProduct)·카탈로그 상품(Product)·옵션(ProductVariant)을 함께 담는다.
  // 아래 루프의 재고 비교는 "빠른 실패 + 남은 수량 안내"용일 뿐, 오버셀을 막는 건 이 선점이다.
  const stockOps: StockOp[] = [];
  // 숏폼에서 바로 구매한 상품(숏폼 전용 할인) — 주문 생성 뒤 기록용
  const shortformLines: (ShortformLinePrice & { productId: string; itemType: string; listPrice: number; quantity: number })[] = [];
  // 방송 특가로 계산된 줄(2026-12-02) — 주문 생성 뒤 기록용
  const liveLines: (LiveLinePrice & { productId: string; variantId: string | null; quantity: number })[] = [];

  const cartIds = items.flatMap((item) => typeof item.cartItemId === "string" ? [item.cartItemId] : []);
  if (cartIds.length > CART_CHECKOUT_LIMIT) return NextResponse.json({ error: CART_LIMIT_MESSAGE }, { status: 400 });
  const cartRows = sessionUserId && cartIds.length
    ? await prisma.cartItem.findMany({ where: { id: { in: cartIds }, userId: sessionUserId, sellerId } })
    : [];
  if (cartRows.length !== cartIds.length) {
    return NextResponse.json({ error: "장바구니가 변경됐어요. 다시 확인해 주세요." }, { status: 409 });
  }
  const basket = new Map(cartRows.map((row) => [row.id, row]));
  // 바로 구매: 예정 방송·끝난 지 24시간이 지난 방송의 일반 상품은 평소 상품으로 주문한다.
  // 화면에 방송 특가가 보였던 주문은 바꾸지 않고 아래에서 가격을 다시 확인받는다.
  const directLives = new Set(items.map(i => i.liveStreamId || null));
  if (!cartIds.length && directLives.size === 1 && !directLives.has(null) && items.every(i => i.livePrice == null && i.itemType !== "DIRECT") &&
      await outsideLiveWindow([...directLives][0], sellerId, items.map(i => String(i.productId)))) {
    items.forEach(i => { i.liveStreamId = null; });
  }
  const origins = new Set(items.map(i => (i.cartItemId ? basket.get(i.cartItemId)?.liveStreamId : i.liveStreamId) || null));
  if (origins.size !== 1 || (!origins.has(null) && items.some(i => i.shortFormItemId || i.itemType === "DIRECT"))) {
    return NextResponse.json({ error: "방송별로 나눠 결제해 주세요." }, { status: 400 });
  }
  const origin = [...origins][0];
  if (!estimate && (origin || quoteOnly) && !addressKey(address)) {
    return NextResponse.json({ error: "배송지를 먼저 입력해 주세요." }, { status: 400 });
  }
  const liveOrigin = typeof origin === "string" && origin ? origin : null;
  if (origin && !liveOrigin) return NextResponse.json({ error: "방송 정보를 확인해 주세요." }, { status: 400 });
  const scope = sessionUserId && liveOrigin ? { sellerId, userId: sessionUserId, liveStreamId: liveOrigin, address } : null;
  const bundle = scope ? await liveShippingBundle(scope) : null;
  if (bundle?.pending) {
    return NextResponse.json({ code: "PENDING", pending: bundle.pending, error: "같은 배송지에서 진행 중인 결제가 있어요." }, { status: 409 });
  }
  // 장바구니와 바로 구매 모두 실제 방송에 등록된 상품만 허용한다.
  const ids = [...new Set(items.map(i => String(i.productId)))];
  const liveProducts = liveOrigin ? await prisma.liveStreamProduct.findMany({
    where: { liveStreamId: liveOrigin, liveStream: { sellerId }, productId: { in: ids }, isVisible: true },
    select: { productId: true, livePrice: true, liveStream:{select:{status:true, startedAt:true, endedAt:true}} },
  }) : [];
  if (liveOrigin && (liveProducts.length !== ids.length || !inLiveWindow(liveProducts[0].liveStream,new Date()))) {
    return NextResponse.json({ error: "방송 판매가 끝났거나 상품이 바뀌었어요. 가격을 다시 확인해 주세요.", code: "LIVE_PRICE_ENDED" }, { status: 409 });
  }
  const listPrices: number[] = [];
  for (const item of items) {
    if (item.cartItemId) {
      const row = basket.get(item.cartItemId);
      if (!row || (item.liveStreamId != null && item.liveStreamId !== row.liveStreamId) || item.itemType === "DIRECT" || row.productId !== item.productId || row.variantId !== (item.variantId || null) || row.quantity !== Number(item.quantity)) {
        return NextResponse.json({ error: "장바구니 상품이나 수량이 변경됐어요. 다시 확인해 주세요." }, { status: 409 });
      }
      item.liveStreamId = row.liveStreamId;
    }
    // 수량 검증 — 양의 정수만 허용 (API 직접 호출 방어)
    const quantity = Number(item.quantity);
    if (!Number.isInteger(quantity) || quantity <= 0 || quantity > 999) {
      return NextResponse.json({ error: "주문 수량이 올바르지 않습니다." }, { status: 400 });
    }
    if (!item.productId) {
      return NextResponse.json({ error: "상품 정보가 올바르지 않습니다." }, { status: 400 });
    }

    // ─── 셀러 일반상품(DirectProduct) ───
    // 카탈로그 Product 가 아닌 별도 모델이라 조회·검증·정산 스냅샷 경로가 다르다.
    // 카탈로그 옵션(variant)·공급자가 없고, 옵션은 상품의 옵션 JSON 으로 받는다(재고는 상품 전체로 센다).
    if (item.itemType === "DIRECT") {
      const direct = await prisma.directProduct.findUnique({
        where: { id: item.productId },
        select: { id: true, name: true, price: true, shippingFee: true, stock: true, options: true, isActive: true, sellerId: true },
      });
      if (!direct || !direct.isActive) {
        return NextResponse.json({ error: "판매 중이 아닌 상품이 포함되어 있습니다." }, { status: 400 });
      }
      // 소유권 검증 — 다른 셀러의 일반상품을 이 셀러 주문으로 태우면 정산이 엉뚱한 셀러에게 귀속된다.
      if (direct.sellerId !== sellerId) {
        return NextResponse.json({ error: "상품 정보가 올바르지 않습니다." }, { status: 400 });
      }
      if (direct.stock < quantity) {
        return NextResponse.json({ error: `재고가 부족합니다. (남은 수량: ${direct.stock})` }, { status: 400 });
      }

      // 옵션 — 모든 옵션을 한 번씩, 품절 아닌 값으로 골랐는지 DB 기준으로 확인한다
      const resolvedOptions = resolveSelectedOptions(parseQuickProductOptions(direct.options), item.selectedOptions);
      if ("error" in resolvedOptions) {
        return NextResponse.json({ error: resolvedOptions.error }, { status: 400 });
      }

      // 가격은 서버 DB 값만 신뢰 (클라이언트 price 무시) — 옵션 추가금도 DB 값으로 더한다
      let price = Number(direct.price) + resolvedOptions.addPrice;
      // 숏폼 전용 할인(셀러 마진 범위 안, 서버에서 다시 계산) — 해당 없으면 평소 가격
      if (item.shortFormItemId) {
        const sfp = await shortformUnitPrice({ sellerId, itemType: "DIRECT", productId: direct.id, unitPrice: price, shortFormItemId: String(item.shortFormItemId) });
        if (sfp) {
          shortformLines.push({ ...sfp, productId: direct.id, itemType: "DIRECT", listPrice: price, quantity });
          price = sfp.price;
        }
      }
      const itemTotal = price * quantity;
      totalAmount += itemTotal;

      // 정산 스냅샷 — 셀러가 직접 등록·판매하는 상품이므로 settlement.ts 의 Case 1 로 계산된다.
      // (정산액 = 판매가 × (1 - 셀러 플랫폼 수수료율 × 1.1 / 100), 공급자 몫 없음)
      orderItems.push({
        itemType: "DIRECT",
        productId: direct.id,
        variantId: null,
        productName: direct.name,
        variantName: resolvedOptions.label, // "색상: 블랙 / 사이즈: L" — 주문 내역 표시용 스냅샷
        price,
        quantity,
        totalPrice: itemTotal,
        supplyPriceSnap: null,
        priceModelSnap: "DIRECT",
        productCommissionRateSnap: null,
        sellerFeeRateSnap,
        supplierFeeRateSnap: null,
        isSellerProductSnap: true,
        recipientRole: "SELLER",
        recipientId: sellerId,
      });

      stockOps.push({ itemType: "DIRECT", productId: direct.id, variantId: null, quantity });

      // DirectProduct 에는 무료배송 기준금액 개념이 없다 — 배송비 0원이면 무료배송.
      const directShippingFee = Number(direct.shippingFee);
      shippingItems.push(toShippingItem({
        price,
        quantity,
        shippingFee: directShippingFee,
        freeShipping: directShippingFee === 0,
        freeShippingThreshold: null,
      }));

      // 공급자·브랜드가 없으므로 파트너 브랜드 마진 적립 대상이 아니다.
      continue;
    }

    const product = await prisma.product.findUnique({
      where: { id: item.productId },
      select: {
        id: true,
        name: true,
        basePrice: true,
        isActive: true,
        saleChannel: true,
        isApproved: true,
        totalStock: true, optionGroups:true,
        // ─── 배송비 계산용 ───
        shippingFee: true,
        freeShipping: true,
        freeShippingThreshold: true,
        // ─── 파트너 브랜드 마진 적립용 ───
        brandId: true,
        middleAdminMargin: true,
        brand: { select: { middleAdminId: true } },
        // ─── 정산 스냅샷용 ───
        supplyPrice: true,
        priceModel: true,
        commissionRate: true,
        sellerId: true,
        middleAdminId: true,
        isLiveOnly: true,
      },
    });
    if (!product || !product.isActive) {
      return NextResponse.json({ error: "판매 중이 아닌 상품이 포함되어 있습니다." }, { status: 400 });
    }
    // 판매 승인·셀러 취급 확인 (2026-11-26) — 승인 전 상품이나 이 셀러가 팔지 않는 상품은 주문을 받지 않는다.
    // (셀러 본인 등록 상품 / 승인된 내 샵 상품 / 이 셀러 라이브에 올린 상품 / 이 셀러 숏폼에 연결된 상품만)
    const accessProblem = await orderProductProblem(sellerId, product, {
      shortFormItemId: item.shortFormItemId ? String(item.shortFormItemId) : null,
    });
    if (accessProblem) {
      return NextResponse.json({ error: accessProblem }, { status: 400 });
    }

    // variant 검증 — 존재 + 해당 상품 소속 + 재고
    let variant: { id: string; name: string; price: any; stock: number; isActive: boolean } | null = null;
    if (item.variantId) {
      const v = await prisma.productVariant.findUnique({
        where: { id: item.variantId },
        select: { id: true, name: true, price: true, stock: true, isActive: true, productId: true },
      });
      if (!v || v.productId !== product.id || !v.isActive) {
        return NextResponse.json({ error: "선택한 옵션을 찾을 수 없습니다." }, { status: 400 });
      }
      variant = v;
    } else {
      // 옵션이 있는 상품은 옵션을 꼭 골라야 한다(2026-12-03) — 화면은 이미 막고 있고, 직접 요청도 막는다
      const optionCount = await prisma.productVariant.count({ where: { productId: product.id, isActive: true } });
      if (optionCount > 0 || hasOptionGroups(product.optionGroups)) {
        return NextResponse.json({ error: `「${product.name}」 옵션을 선택해 주세요.` }, { status: 400 });
      }
    }

    // 재고 검증 — variant 가 있으면 variant.stock, 없으면 product.totalStock
    // (여기서 통과해도 실제 차감은 트랜잭션 안의 조건부 UPDATE 가 다시 확인한다)
    const availableStock = variant ? variant.stock : product.totalStock;
    if (availableStock < quantity) {
      return NextResponse.json({ error: `재고가 부족합니다. (남은 수량: ${availableStock})` }, { status: 400 });
    }
    stockOps.push({
      itemType: "PRODUCT",
      productId: product.id,
      variantId: variant?.id ?? null,
      quantity,
    });

    // 가격 우선순위: variant가 > 기본가 (checkout/page.tsx 와 동일, 전부 서버 값)
    let price = variant
      ? Number(variant.price)
      : Number(product.basePrice);
    // 숏폼 전용 할인(셀러 마진 범위 안, 서버에서 다시 계산) — 해당 없으면 평소 가격
    if (item.shortFormItemId) {
      const sfp = await shortformUnitPrice({ sellerId, itemType: "PRODUCT", productId: product.id, unitPrice: price, shortFormItemId: String(item.shortFormItemId) });
      if (sfp) {
        shortformLines.push({ ...sfp, productId: product.id, itemType: "PRODUCT", listPrice: price, quantity });
        price = sfp.price;
      }
    }
    // 방송 특가(2026-12-02) — 방송 화면에서 들어온 구매만(숏폼 할인과는 겹치지 않음). 가격은 서버가 다시 계산한다.
    // 결제 화면에서 본 특가(item.livePrice)와 지금 값이 다르면 주문을 만들지 않고 구매자에게 다시 확인받는다
    // — "보이는 가격 = 결제 가격"을 지키기 위해 조용히 정가로 바꾸지 않는다.
    if (liveOrigin) {
      listPrices.push(price);
      const lp = await liveUnitPrice({ sellerId, productId: product.id, unitPrice: price, liveStreamId: liveOrigin });
      const shown = item.livePrice != null && Number.isFinite(Number(item.livePrice)) ? Math.round(Number(item.livePrice)) : null;
      if (!lp && shown != null && shown !== Math.round(price)) {
        return NextResponse.json(
          { error: `방송 특가 기간이 끝나 ${Math.round(price).toLocaleString("ko-KR")}원으로 바뀌었어요. 가격을 다시 확인해 주세요.`, code: "LIVE_PRICE_ENDED", price: Math.round(price) },
          { status: 409 },
        );
      }
      if (lp && shown != null && shown !== lp.price) {
        return NextResponse.json(
          { error: `방송 특가가 ${lp.price.toLocaleString("ko-KR")}원으로 바뀌었어요. 가격을 다시 확인해 주세요.`, code: "LIVE_PRICE_CHANGED", price: lp.price },
          { status: 409 },
        );
      }
      if (lp) {
        liveLines.push({ ...lp, productId: product.id, variantId: variant?.id ?? null, quantity });
        price = lp.price;
      }
    }
    const itemTotal = price * quantity;
    totalAmount += itemTotal;

    // 정산 스냅샷 — 이 시점의 요율·공급가·수취인을 고정 저장한다.
    // 이후 상품의 공급가/요율/소유자가 바뀌거나 상품이 삭제돼도 이 주문의 정산액은 불변.
    const recipient = productSettlementRecipient(product);
    orderItems.push({
      itemType: "PRODUCT",
      sourceCartItemId: item.cartItemId || null,
      productId: product.id,
      variantId: variant?.id || null,
      productName: product.name,
      variantName: variant?.name || null,
      price,
      quantity,
      totalPrice: itemTotal,
      supplyPriceSnap: product.supplyPrice != null ? Number(product.supplyPrice) : null,
      priceModelSnap: String(product.priceModel),
      productCommissionRateSnap:
        product.commissionRate != null ? Number(product.commissionRate) : null,
      sellerFeeRateSnap,
      supplierFeeRateSnap: product.middleAdminId
        ? platformFees.middleAdminFeeRate
        : platformFees.brandFeeRate,
      isSellerProductSnap: product.sellerId === sellerId,
      recipientRole: recipient?.role ?? null,
      recipientId: recipient?.id ?? null,
    });

    // 배송 설정 누적 (묶음배송: 상품별 배송비 최댓값을 한 번만 부과)
    shippingItems.push(toShippingItem({
      price,
      quantity,
      shippingFee: Number(product.shippingFee),
      freeShipping: product.freeShipping,
      freeShippingThreshold: product.freeShippingThreshold != null ? Number(product.freeShippingThreshold) : null,
    }));

    // 파트너 브랜드 마진 스냅샷 누적
    marginItems.push({
      brandId: product.brandId,
      brandMiddleAdminId: product.brand?.middleAdminId ?? null,
      unitMargin: Number(product.middleAdminMargin ?? 0),
      quantity,
      saleAmount: itemTotal,
    });
  }

  // ─── 할인 계산 ───
  // 추천인/픽(채널인증) 할인은 2026-07 폐지 — 장바구니 할인(셀러 부담)만 적용한다.
  // discountAmount/discountType 변수는 쿠폰 로직과 주문 저장 형식 호환을 위해 유지.
  // (buyerProfile 은 추천인 커미션 산정에 계속 사용된다)
  let discountAmount = 0;
  let discountType: string | null = null;

  // 비회원은 버이어 프로필이 없다 — 추천인 커미션 대상에서 제외.
  const buyerProfile = sessionUserId
    ? await prisma.buyerProfile.findUnique({ where: { userId: sessionUserId } })
    : null;

  // ─── 장바구니 할인 (셀러 부담) ───
  // 셀러별 소계(배송비 제외)가 기준금액 이상이면 % 할인.
  // 할인액은 별도 컬럼(cartDiscountAmount)에 기록해 셀러 정산에서 차감한다 (lib/settlement.ts).
  let cartDiscountAmount = 0;
  if (
    seller.cartDiscountEnabled &&
    Number(seller.cartDiscountRate) > 0 &&
    Number(seller.cartDiscountThreshold) > 0 &&
    totalAmount >= Number(seller.cartDiscountThreshold)
  ) {
    cartDiscountAmount = Math.round((totalAmount * Number(seller.cartDiscountRate)) / 100);
    if (cartDiscountAmount > 0) discountType = "cart";
  }

  // ─── 라이브 쿠폰 할인 ───
  let couponDiscountAmount = 0;
  let appliedCouponId: string | null = null;
  let existingUserCouponId: string | null = null;
  let appliedCouponMax: number | null = null;

  // 쿠폰은 회원 전용 — 수령/사용 이력이 userId 에 묶여 있어 비회원은 적용 불가.
  if (sessionUserId && couponCode && typeof couponCode === "string") {
    const coupon = await prisma.liveCoupon.findUnique({
      where: { code: couponCode.trim().toUpperCase() },
      include: { liveStream: { select: { endedAt: true, sellerId: true } } },
    });

    // 2026-12-03 라이브 쿠폰은 그 쿠폰을 만든 셀러(방송한 셀러)의 주문에만 쓴다.
    // 예전에는 코드만 맞으면 다른 셀러 샵 주문에도 적용돼, 할인 부담이 엉뚱한 셀러 정산에서 빠졌다.
    // (게임 당첨 쿠폰의 '발급 셀러 샵에서만' 규칙과 같다)
    if (coupon && coupon.liveStream.sellerId === sellerId) {
      // 만료 여부
      if (!liveCouponExpired(coupon.liveStream.endedAt, coupon.validDays)) {
        const existingUserCoupon = await prisma.userCoupon.findUnique({
          where: { liveCouponId_userId: { liveCouponId: coupon.id, userId: sessionUserId } },
        });

        const alreadyUsed = !!existingUserCoupon?.usedAt;
        const countExceeded = !existingUserCoupon && coupon.maxCount !== null && coupon.issuedCount >= coupon.maxCount;
        const minAmountOk = !coupon.minOrderAmount || totalAmount >= Number(coupon.minOrderAmount);

        if (!alreadyUsed && !countExceeded && minAmountOk) {
          if (coupon.discountType === "PERCENT") {
            couponDiscountAmount = Math.round(totalAmount * Number(coupon.discountValue) / 100);
          } else {
            couponDiscountAmount = Math.min(Number(coupon.discountValue), totalAmount - discountAmount - cartDiscountAmount);
          }
          appliedCouponId = coupon.id;
          existingUserCouponId = existingUserCoupon?.id ?? null;
          appliedCouponMax = coupon.maxCount;
        }
      }
    }
  }

  // ─── 게임 당첨 쿠폰 할인 (라이브 쿠폰이 적용되지 않은 경우) ───
  let appliedGameCouponRowId: string | null = null;
  if (sessionUserId && !appliedCouponId && couponCode && typeof couponCode === "string") {
    const gc = await prisma.userGameCoupon.findUnique({
      where: { code: couponCode.trim().toUpperCase() },
      include: { gameCoupon: { select: { discountType: true, discountValue: true, minOrderAmount: true, productId: true } } },
    });
    if (
      gc &&
      gc.userId === sessionUserId &&
      !gc.usedAt &&
      gc.expiresAt >= new Date() &&
      gc.sellerId === sellerId // 발급 셀러 샵에서만 사용 가능
    ) {
      const minOrder = Number(gc.gameCoupon?.minOrderAmount ?? 0);
      if (gc.gameCoupon?.discountType === "PURCHASE") {
        // 2026-12-09 상품 할인권 — 지정 상품이 주문에 있을 때만, 그 상품 1개 값까지 1회 할인.
        // (예전에는 일반 정액 할인처럼 아무 상품에나 할인됐다)
        const target = gc.gameCoupon.productId
          ? orderItems.find((it: any) => it.itemType === "PRODUCT" && it.productId === gc.gameCoupon!.productId)
          : null;
        if (target) {
          couponDiscountAmount = Math.min(Number(gc.gameCoupon.discountValue ?? 0), Math.round(Number(target.price) || 0));
          appliedGameCouponRowId = gc.id;
        }
      } else if (!minOrder || totalAmount >= minOrder) {
        if (gc.gameCoupon?.discountType === "PERCENT") {
          couponDiscountAmount = Math.round((totalAmount * Number(gc.gameCoupon.discountValue)) / 100);
        } else {
          couponDiscountAmount = Math.min(Number(gc.gameCoupon?.discountValue ?? 0), totalAmount - discountAmount - cartDiscountAmount);
        }
        appliedGameCouponRowId = gc.id;
      }
    }
  }
  const anyCouponApplied = !!appliedCouponId || !!appliedGameCouponRowId;
  if (couponCode && !anyCouponApplied) {
    return NextResponse.json({ code: "COUPON_CHANGED", error: "쿠폰을 사용할 수 없어요. 할인과 결제 금액을 다시 확인해 주세요." }, { status: 409 });
  }

  // 2026-12-03 할인 상한 — 쿠폰(%)과 장바구니 할인의 합이 상품 금액을 넘지 않게 쿠폰 할인을 줄인다.
  // (예전에는 합이 100%를 넘으면 결제 금액이 0원 이하인 주문이 만들어지고 쿠폰만 소진됐다)
  couponDiscountAmount = Math.max(0, Math.min(couponDiscountAmount, totalAmount - discountAmount - cartDiscountAmount));
  const totalDiscountAmount = discountAmount + couponDiscountAmount;
  // 배송비: 상품 배송 설정 기준 (무료배송/기준금액 반영). 소계는 할인 전 금액 기준.
  // 2026-12-26 같은 셀러에게서 나눠 결제하면 배송비는 처음 한 번만 받는다. 앞 주문과 합쳐 무료배송 기준을 넘으면
  // 앞서 낸 배송비를 이번 결제에서 뺀다 — 그때 shippingFee 는 음수로 저장된다(결제액 = 상품 − 할인 + shippingFee).
  // 비회원은 앞 주문을 확인할 수 없어 이번 주문만으로 계산한다.
  const bundleQuery = sessionUserId && !liveOrigin && addressKey(address) ? { sellerId: seller.id, buyerUserId: sessionUserId, paidOnly: true, address } : null;
  const previousOrders = bundleQuery ? await loadShippingBundle(bundleQuery) : bundle?.previous ?? [];
  const shippingPlan = planBundleShipping(shippingItems, previousOrders, { discount: totalDiscountAmount + cartDiscountAmount });
  const shippingFee = shippingPlan.shippingFee - shippingPlan.shippingAdjust;
  const finalAmount = totalAmount - totalDiscountAmount - cartDiscountAmount + shippingFee;
  const quote = { ...shippingPlan, otherAddress: !!bundle?.otherAddress, discount: totalDiscountAmount + cartDiscountAmount };
  // 결제할 금액이 없으면 결제창을 띄울 수 없다 — 주문·쿠폰 사용을 만들지 않고 돌려보낸다
  if (!(Math.round(finalAmount) > 0)) {
    return NextResponse.json(
      { error: "할인 후 결제 금액이 0원이라 주문할 수 없어요. 쿠폰을 빼고 다시 시도해 주세요.", code: "ZERO_AMOUNT" },
      { status: 400 },
    );
  }

  if (quoteOnly) return NextResponse.json({ quote, ...(estimate && { hasAddress: !!addressKey(address) }) }, { headers: { "Cache-Control": "private, no-store" } });

  if (((scope || cartIds.length) && (!attemptId || !body.expectedQuote)) ||
      (body.expectedQuote && !isDeepStrictEqual(body.expectedQuote, quote)) ||
      (body.expectedTotal != null && Math.round(finalAmount) !== Number(body.expectedTotal))) {
    return NextResponse.json({ code: "TOTAL_CHANGED", error: "결제 금액이 변경됐어요. 새 금액을 확인한 뒤 주문해 주세요." }, { status: 409 });
  }

  // 셀러의 멘토 정보 조회 (멘토-멘티 추천인 커미션)
  let mentorCommissionData: {
    mentorId: string;
    menteeId: string;
    commissionRate: number;
    commissionAmount: number;
  } | null = null;
  try {
    const sellerUser = await (prisma as any).user.findUnique({
      where: { id: seller.userId },
      select: { mentorId: true },
    });
    if (sellerUser?.mentorId) {
      const feeRow = await (prisma as any).platformFeeSettings.findFirst({ orderBy: { id: "asc" } });
      const mentorRate = Number(feeRow?.mentorCommissionRate ?? 1);
      if (mentorRate > 0) {
        const mentorCommAmount = Math.round(finalAmount * mentorRate / 100);
        if (mentorCommAmount > 0) {
          mentorCommissionData = {
            mentorId: sellerUser.mentorId,
            menteeId: seller.userId,
            commissionRate: mentorRate,
            commissionAmount: mentorCommAmount,
          };
        }
      }
    }
  } catch (e) {
    console.error("[orders] 멘토 커미션 산정 실패:", e);
  }

  // 커미션 대상 셀러는 트랜잭션 밖에서 미리 조회 (읽기) — 쓰기만 원자적으로 묶는다.
  let commission: {
    sellerId: string;
    commRate: number;
    commAmount: number;
  } | null = null;
  if (buyerProfile?.referredBySellerId) {
    const referredSeller = await prisma.sellerProfile.findUnique({
      where: { id: buyerProfile.referredBySellerId },
      select: { id: true, referralCommissionRate: true },
    });
    if (referredSeller) {
      const commRate = Number(referredSeller.referralCommissionRate);
      const commAmount = Math.round(totalAmount * commRate / 100);
      if (commAmount > 0) {
        commission = { sellerId: referredSeller.id, commRate, commAmount };
      }
    }
  }

  // ─── 파트너 마진 적립 레코드 사전 산정 (읽기는 트랜잭션 밖, 쓰기는 안에서) ───
  // 경로 1) 브랜드 마진: 브랜드의 파트너별로 (middleAdminId, brandId) 합산.
  //   marginAmount = Σ(product.middleAdminMargin × quantity), orderAmount = Σ(판매매출)
  // 경로 2) 셀러 마진: 셀러의 파트너에게 computeSellerMargin(주문 판매매출, rate) 1건.
  const middleAdminCommissions: {
    middleAdminId: string;
    source: "brand" | "seller";
    brandId: string | null;
    sellerId: string | null;
    orderAmount: number;
    marginAmount: number;
  }[] = [];

  try {
    // 경로 1) 브랜드 마진 — (middleAdminId|brandId) 키로 합산
    const brandAgg = new Map<
      string,
      { middleAdminId: string; brandId: string; orderAmount: number; marginAmount: number }
    >();
    for (const mi of marginItems) {
      if (!mi.brandMiddleAdminId || !mi.brandId) continue;
      if (mi.unitMargin <= 0) continue;
      const key = `${mi.brandMiddleAdminId}|${mi.brandId}`;
      const cur =
        brandAgg.get(key) ??
        { middleAdminId: mi.brandMiddleAdminId, brandId: mi.brandId, orderAmount: 0, marginAmount: 0 };
      cur.orderAmount += mi.saleAmount;
      cur.marginAmount += mi.unitMargin * mi.quantity;
      brandAgg.set(key, cur);
    }
    for (const v of brandAgg.values()) {
      if (v.marginAmount <= 0) continue; // 0 이면 skip
      middleAdminCommissions.push({
        middleAdminId: v.middleAdminId,
        source: "brand",
        brandId: v.brandId,
        sellerId: null,
        orderAmount: Math.round(v.orderAmount),
        marginAmount: Math.round(v.marginAmount),
      });
    }

    // 경로 2) 셀러 마진 — 셀러에 파트너가 있고 요율 > 0 이면 1건
    const sellerMiddleAdminId = (seller as any).middleAdminId as string | null;
    const sellerMarginRate = Number((seller as any).middleAdminMarginRate ?? 0);
    if (sellerMiddleAdminId && sellerMarginRate > 0) {
      const sellerMargin = computeSellerMargin(totalAmount, sellerMarginRate);
      if (sellerMargin > 0) {
        middleAdminCommissions.push({
          middleAdminId: sellerMiddleAdminId,
          source: "seller",
          brandId: null,
          sellerId: seller.id,
          orderAmount: Math.round(totalAmount),
          marginAmount: sellerMargin,
        });
      }
    }
  } catch (e) {
    // 적립 산정 실패가 주문을 막아서는 안 됨 — 로깅 후 적립 없이 진행
    console.error("[orders] 파트너 마진 산정 실패:", e);
    middleAdminCommissions.length = 0;
  }

  // ─── 총판(NODE) 커미션 사전 산정 — 플랫폼 몫에서 부담 (lib/partnerCommission.ts) ───
  const partnerCommissions = await computePartnerCommissions({
    sellerId: seller.id,
    sellerMiddleAdminId: ((seller as any).middleAdminId as string | null) ?? null,
    items: marginItems.map((mi) => ({ brandId: mi.brandId, saleAmount: mi.saleAmount })),
    totalAmount,
    finalAmount,
    shippingFee,
  });

  // 이 주문이 쓴 쿠폰(결제 전 무효가 되면 되돌리기용, lib/orderCoupon.ts) — 트랜잭션 안에서 채운다
  type UsedCoupon = { liveCouponId: string | null; userCouponId: string | null; userGameCouponId: string | null; createdUserCoupon: boolean };

  // ─── 주문 생성 + 캠페인 카운터 + 커미션 + 장바구니 정리를 원자적으로 ───
  const appearance = await orderAppearanceSnapshots(sellerId, items);
  orderItems.forEach((line, i) => Object.assign(line, appearance[i]));
  const runOrderTransaction = () => transactionWithRetry(prisma, async (tx) => {
    // 재고 선점 — 조건부 update 로 경합을 막는다.
    // 재고 1개짜리 상품을 두 구매자가 동시에 주문하면 나중 트랜잭션의 count 가 0 이 되어 롤백되고,
    // 주문·결제가 아예 만들어지지 않는다.
    // (결제를 끝내지 않고 이탈하면 /api/orders/[id]/abort 가, PG 가 실패를 통보하면
    //  결제 콜백이 voidPendingOrder 로 재고를 복원한다)
    if (sessionUserId && (cartIds.length || scope)) {
      await tx.$queryRaw`SELECT id FROM users WHERE id = ${sessionUserId} FOR UPDATE`;
      if (cartIds.length) {
        const count = await tx.cartItem.count({ where: {
          userId:sessionUserId, sellerId, liveStreamId:liveOrigin,
          OR:cartRows.map(({id,productId,variantId,quantity}) => ({id,productId,variantId,quantity})),
        } });
        if (count !== cartIds.length) throw new ShippingBundleChangedError();
      }
    }
    if (scope) {
      // 이 회원의 짧은 주문 생성 구간만 직렬화한다. PG 연결은 커밋 후에 시작한다.
      const fresh = await liveShippingBundle(scope, tx);
      if (fresh.pending) throw new PendingCheckoutError(fresh.pending);
      const source = await tx.liveStream.findFirst({
        where: { id: scope.liveStreamId, sellerId },
        select: {
          status: true, startedAt: true, endedAt: true,
          seller: { select: { cartDiscountEnabled: true, cartDiscountRate: true, cartDiscountThreshold: true } },
          products: {
            where: { isVisible: true, productId: { in: ids } },
            select: {
              productId: true, livePrice: true,
              product: { select: {
                isActive: true, basePrice: true, freeShipping: true, shippingFee: true, freeShippingThreshold: true,
                variants: { where: { isActive: true }, select: { id: true, price: true } },
              } },
            },
          },
        },
      });
      if (!source || !inLiveWindow(source,new Date())) throw new ShippingBundleChangedError();
      const currentItems = stockOps.map(({ productId, variantId, quantity }, i) => {
        const row = source.products.find(p => p.productId === productId);
        const original = liveProducts.find(p => p.productId === productId);
        if (!row || !row.product.isActive || String(row.livePrice) !== String(original?.livePrice)) throw new ShippingBundleChangedError();
        const product = row.product;
        const unit = Number(variantId ? product.variants.find(v => v.id === variantId)?.price : product.basePrice);
        const special = liveLines.find(l => l.productId === productId && l.variantId === variantId);
        if (unit !== listPrices[i] || (special && (!livePriceWindowOpen(source, "order") || Number(row.livePrice) !== special.price))) {
          throw new ShippingBundleChangedError();
        }
        return toShippingItem({
          quantity, price: special?.price ?? unit, freeShipping: product.freeShipping, shippingFee: Number(product.shippingFee),
          freeShippingThreshold: product.freeShippingThreshold == null ? null : Number(product.freeShippingThreshold),
        });
      });
      const settings = source.seller;
      const threshold = Number(settings.cartDiscountThreshold);
      const rate = Number(settings.cartDiscountRate);
      const cart = settings.cartDiscountEnabled && rate > 0 && threshold > 0 && totalAmount >= threshold
        ? Math.round(totalAmount * rate / 100) : 0;
      if (cart !== cartDiscountAmount) throw new ShippingBundleChangedError();
      const plan = planBundleShipping(currentItems, fresh.previous, { discount: totalDiscountAmount + cart });
      if (!isDeepStrictEqual(plan, shippingPlan) || fresh.otherAddress !== quote.otherAddress ||
          plan.total !== finalAmount) throw new ShippingBundleChangedError();
    }
    // 앞서 낸 배송비를 빼 주는 주문이면 먼저 구매자 단위로 줄을 세운다(두 창에서 동시에 결제해도 한 번만 빠지게).
    if (bundleQuery && shippingPlan.shippingAdjust > 0) await lockShippingBundle(tx, bundleQuery, previousOrders);
    await reserveStockInTx(tx, stockOps);

    const created = await tx.order.create({
      data: {
        cardRateSnap: await orderCardRate(tx),
        ...(await orderAgencySnapshot(tx, sellerId, "KLIVEBOX")),
        id: attemptId,
        liveStreamId: liveOrigin,
        orderNumber,
        userId: sessionUserId,
        guestToken,
        sellerId,
        totalAmount,
        shippingFee,
        // discountAmount 는 표시용 총할인(추천인/픽 + 쿠폰 + 장바구니).
        // cartDiscountAmount 는 그중 셀러 부담분만 별도 기록 — 정산 차감(lib/settlement.ts)에 사용.
        discountAmount: totalDiscountAmount + cartDiscountAmount,
        discountType: anyCouponApplied
          ? (discountType ? `${discountType}+coupon` : "coupon")
          : discountType,
        cartDiscountAmount,
        finalAmount,
        shippingName,
        shippingPhone,
        shippingAddress,
        shippingMemo,
        snsAccounts: snsAccountsJson,
        sellerFeeRateSnap,
        items: { create: orderItems },
      },
      include: { items: true },
    });

    // 2026-12-04 K 라이브 박스: 파트너 소속 에이전시 기록(주문 당시 에이전시·%). 소속이 아니거나 표가 없으면 아무것도 안 함, 실패해도 주문은 진행
    await recordPartnerAgencyOrder(tx, "KLIVEBOX", created.id, sellerId);

    if (commission) {
      await tx.referralCommission.create({
        data: {
          sellerId: commission.sellerId,
          orderId: created.id,
          buyerUserId: sessionUserId!,
          orderAmount: totalAmount,
          commissionRate: commission.commRate,
          commissionAmount: commission.commAmount,
          source: "referral",
          status: "PENDING",
        },
      });
      await tx.sellerProfile.update({
        where: { id: commission.sellerId },
        data: { totalReferralEarnings: { increment: commission.commAmount } },
      });
    }

    // 파트너 마진 적립 (브랜드/셀러 경로별 별도 레코드)
    for (const mc of middleAdminCommissions) {
      await tx.middleAdminCommission.create({
        data: {
          middleAdminId: mc.middleAdminId,
          orderId: created.id,
          source: mc.source,
          brandId: mc.brandId,
          sellerId: mc.sellerId,
          orderAmount: mc.orderAmount,
          marginAmount: mc.marginAmount,
          status: "PENDING",
        },
      });
    }

    // 총판 커미션 적립
    for (const pc of partnerCommissions) {
      await (tx as any).partnerCommission.create({
        data: { ...pc, orderId: created.id, status: "PENDING" },
      });
    }

    // 멘토 커미션 생성 (셀러에게 멘토가 있는 경우)
    if (mentorCommissionData) {
      await (tx as any).mentorCommission.create({
        data: {
          mentorId: mentorCommissionData.mentorId,
          menteeId: mentorCommissionData.menteeId,
          orderId: created.id,
          baseAmount: finalAmount,
          commissionRate: mentorCommissionData.commissionRate / 100, // 퍼센트 → 소수점
          commissionAmount: mentorCommissionData.commissionAmount,
          status: "PENDING",
        },
      });
    }

    let usedCoupon: UsedCoupon | null = null;
    // 쿠폰 사용 처리
    if (appliedCouponId) {
      if (existingUserCouponId) {
        // 이미 수령한 쿠폰 → usedAt 설정
        // 2026-12-07: 같은 쿠폰으로 동시에 두 주문을 만들면 둘 다 쓰이던 문제 — 아직 안 쓴 쿠폰만 사용 처리
        const marked = await tx.userCoupon.updateMany({
          where: { id: existingUserCouponId, usedAt: null },
          data: { usedAt: new Date() },
        });
        if (marked.count !== 1) throw new CouponAlreadyUsedError();
        usedCoupon = { liveCouponId: appliedCouponId, userCouponId: existingUserCouponId, userGameCouponId: null, createdUserCoupon: false };
      } else {
        // 미수령 쿠폰 → 수령 + 사용 동시 처리 (issuedCount 증가)
        // 2026-12-09 수량 한정이면 남은 수량이 있을 때만 올린다(동시 주문 초과 발급 방지). 같은 사람이 동시에 두 주문이면 한 번만.
        const bumped = await tx.liveCoupon.updateMany({
          where: { id: appliedCouponId, ...(appliedCouponMax !== null ? { issuedCount: { lt: appliedCouponMax } } : {}) },
          data: { issuedCount: { increment: 1 } },
        });
        if (bumped.count !== 1) throw new CouponSoldOutError();
        const claimedCoupon = await tx.userCoupon
          .create({
            data: {
              liveCouponId: appliedCouponId,
              userId: sessionUserId!,
              claimedAt: new Date(),
              usedAt: new Date(),
            },
          })
          .catch((e: any) => {
            if (e?.code === "P2002") throw new CouponAlreadyUsedError();
            throw e;
          });
        usedCoupon = { liveCouponId: appliedCouponId, userCouponId: claimedCoupon.id, userGameCouponId: null, createdUserCoupon: true };
      }
    }

    // 게임 당첨 쿠폰 사용 확정
    if (appliedGameCouponRowId) {
      const markedGame = await tx.userGameCoupon.updateMany({
        where: { id: appliedGameCouponRowId, usedAt: null },
        data: { usedAt: new Date() },
      });
      if (markedGame.count !== 1) throw new CouponAlreadyUsedError();
      usedCoupon = { liveCouponId: null, userCouponId: null, userGameCouponId: appliedGameCouponRowId, createdUserCoupon: false };
    }

    // 2026-12-09 장바구니는 주문을 만들 때가 아니라 결제가 끝난 뒤(결제 완료 처리의 clearPaidCartItems)
    // 산 상품만 지운다. 예전에는 결제 전 주문 생성 때 그 셀러 장바구니를 통째로 지워, 결제를 그만두면
    // 장바구니가 사라지고 '바로 구매' 한 개에도 다른 담은 상품까지 지워졌다.

    if (usedCoupon && sessionUserId) await recordOrderCouponUse({ orderId: created.id, userId: sessionUserId, ...usedCoupon }, tx);
    await recordOrderSplits(created.id, tx);
    return created;
  });

  // 재고 검증과 선점 사이에 다른 구매자가 마지막 재고를 가져간 경우 트랜잭션이 롤백된다.
  let order: Awaited<ReturnType<typeof runOrderTransaction>>;
  try {
    order = await runOrderTransaction();
  } catch (e) {
    if (e instanceof PendingCheckoutError) {
      return NextResponse.json({ code: "PENDING", pending: e.pending, error: e.message }, { status: 409 });
    }
    if (attemptId && (e as Prisma.PrismaClientKnownRequestError)?.code === "P2002") {
      const response = await replay();
      if (response) return response;
    }
    if (e instanceof ShippingBundleChangedError) {
      return NextResponse.json({ code: "TOTAL_CHANGED", error: "배송비가 변경됐어요. 새 금액을 확인한 뒤 주문해 주세요." }, { status: 409 });
    }
    if (e instanceof CouponAlreadyUsedError) {
      return NextResponse.json({ code: "COUPON_CHANGED", error: "이미 사용한 쿠폰이에요. 쿠폰을 빼고 다시 주문해 주세요." }, { status: 409 });
    }
    if (e instanceof CouponSoldOutError) {
      return NextResponse.json({ code: "COUPON_CHANGED", error: "쿠폰이 방금 모두 소진됐어요. 쿠폰을 빼고 다시 주문해 주세요." }, { status: 409 });
    }
    if (e instanceof StockShortageError) {
      return NextResponse.json(
        { error: "재고가 부족합니다. 다른 구매자가 방금 결제했을 수 있습니다." },
        { status: 409 },
      );
    }
    if (isDbBusy(e)) return NextResponse.json({ error: ORDER_BUSY_MESSAGE, code: "BUSY" }, { status: 503 });
    throw e;
  }

  // 숏폼 구매 기록(실패해도 주문에는 영향 없음)
  if (shortformLines.length) await recordShortformOrders(order, shortformLines);
  // 방송 특가 구매 기록(실패해도 주문에는 영향 없음)
  if (liveLines.length) await recordLivePriceOrders(order, liveLines);
  // 2026-12-06 라이브 시청자 키 기록(핵심 지표 — 라방 구매 전환율). 실패해도 주문에는 영향 없음
  await attachViewerKey("order", order.id, viewerKeyFromCookieHeader(request.headers.get("cookie")));

  // guestToken 은 쿠키로만 전달 — 응답 본문에는 싣지 않는다.
  const res = NextResponse.json({
    order: {
      id: order.id, orderNumber: order.orderNumber, status: order.status, paymentStatus: order.paymentStatus,
      totalAmount: Number(order.totalAmount), shippingFee: Number(order.shippingFee),
      discountAmount: Number(order.discountAmount), finalAmount: Number(order.finalAmount),
      items: order.items.map(i => ({
        id: i.id, productId: i.productId, itemType: i.itemType, productName: i.productName,
        variantId: i.variantId, variantName: i.variantName, quantity: i.quantity,
        price: Number(i.price), totalPrice: Number(i.totalPrice),
      })),
    },
  }, { status: 201 });
  if (isGuest && guestToken) {
    setGuestOrderCookie(res, order.id, guestToken);
  }
  return res;
}
