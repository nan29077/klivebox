import { NextRequest, NextResponse } from "next/server";
import { prisma } from "@/lib/prisma";
import { transactionWithRetry } from "@/lib/txRetry";
import { invalidateHotCache } from "@/lib/hotCache";
import { notifyLiveProducts } from "@/lib/live/productEvents";
import { lockLiveProducts } from "@/lib/live/productLock";
import { rememberFeatured } from "@/lib/live/productHistory";
import { ProductInputError, checkProductName, parsePositivePrice, parseStock } from "@/lib/productInput";
import { listLiveOnlyProducts } from "@/lib/live/liveOnlyProduct";
import { lockManualLive, readManualState } from "@/lib/live/manualLive";
import { cleanPhotoUrl, requireAssistantSeller, sellerWakeWord } from "@/lib/live/assistantServer";
import { SHOP_TARGET } from "@/lib/live/assistantShared";
import { nameCardPath } from "@/lib/live/nameCardShared";
import { pickNameCardDesign } from "@/lib/live/nameCardDesigns";
import { liveShippingData, parseLiveShipping } from "@/lib/live/liveShipping";
import { checkVoiceLabel, validateVoiceOptions } from "@/lib/live/voiceOptions";
import { voiceApprovalId } from "@/lib/live/voiceApproval";

export const dynamic = "force-dynamic";

/**
 * 말로 등록(AI 비서, 2026-12-24) · 방송 상품 관리
 *
 * GET    방송에서 만든 상품 목록과 판매 상태
 * POST   말로 등록 { name, basePrice, stock, shippingFee, freeShippingThreshold, liveId, thumbnail?, approval }
 *        · 화면에서 확인한 배송비와 무료배송 기준액을 사용한다. 승인 후 기본값을 다시 읽지 않는다.
 *        · liveId: 방송 ID 또는 "shop"(YouTube만 방송 — 셀러샵 "현재 라이브 중 상품"에 올린다)
 *        · approval: 셀러가 내용을 보고 "등록해 줘"라고 답했을 때 듣기 API 가 준 확인표. 없거나 내용이 다르면 등록하지 않는다.
 *        · 방송 중이면 등록한 상품을 바로 소개한다. 사진이 없으면 상품명·가격 카드를 대표 그림으로 쓴다.
 * PATCH  { productId, action: "convert" | "stop" } — 정식 상품으로 바꾸기 · 지금 내리기
 * PATCH  { productId, action: "shipping", shippingFee, freeShippingThreshold } — 이 상품의 배송비만 바꾸기
 * 손으로 하는 빠른 등록은 api/products/register(quickRequestId·liveTarget)를 쓴다.
 */
const LIVE_DETAIL_CACHE = "live-detail:";

export async function GET() {
  try {
    const { seller, error } = await requireAssistantSeller();
    if (error) return error;
    return NextResponse.json({ products: await listLiveOnlyProducts(seller.id) });
  } catch (e: any) {
    console.error("[seller/live/quick-product GET]", e?.message || e);
    return NextResponse.json({ error: "방송 상품을 불러오지 못했어요." }, { status: 503 });
  }
}

export async function POST(req: NextRequest) {
  try {
    const { seller, error } = await requireAssistantSeller();
    if (error) return error;
    const body = await req.json().catch(() => ({}));

    const wakeWord = await sellerWakeWord(seller.id);
    const name = checkVoiceLabel(checkProductName(body.name), wakeWord);
    const basePrice = parsePositivePrice(body.basePrice, "판매가");
    if (body.stock === undefined || body.stock === null || String(body.stock).trim() === "") throw new ProductInputError("재고 수량을 말해 주세요.");
    const stock = parseStock(body.stock, "재고");
    if (stock < 1) throw new ProductInputError("재고는 1개 이상으로 말해 주세요.");
    const shipping = parseLiveShipping(body);

    const liveId = typeof body.liveId === "string" ? body.liveId : "";
    const options = validateVoiceOptions(body, stock, wakeWord, basePrice);
    const approvalId = voiceApprovalId(seller.id, { liveId, name, price: basePrice, stock, ...shipping, ...options }, body.approval);
    if (!approvalId) {
      return NextResponse.json({ error: "상품명·가격·재고·배송비를 확인하고 “등록해 줘”라고 다시 말해 주세요." }, { status: 409 });
    }

    const thumbnail = cleanPhotoUrl(body.thumbnail);
    const design = pickNameCardDesign();
    // 같은 확인으로 두 번 요청해도 products.slug 의 고유 제약으로 한 번만 등록된다.
    const slug = "assistant-" + seller.id + "-" + approvalId;

    const result = await transactionWithRetry(prisma, async (tx) => {
      // 같은 방송의 동시 등록·종료와 겹쳐도 상품 번호와 소개 상품이 어긋나지 않게 방송(셀러) 줄을 먼저 잠근다.
      const shop = liveId === SHOP_TARGET;
      const manual = shop ? await lockManualLive(tx, seller.id) : null;
      const status = shop ? null : await lockLiveProducts(tx, liveId, seller.id);
      if (shop) {
        if (!manual?.on || !(await readManualState(seller.id, tx)).startedAt) return { error: "YouTube만 방송이 종료됐어요. 다시 시작한 뒤 등록해 주세요.", status: 409 };
      } else {
        if (!status) return { error: "라이브를 찾을 수 없습니다.", status: 404 };
        if (status !== "LIVE" && status !== "SCHEDULED") return { error: "끝난 방송에는 상품을 추가할 수 없어요.", status: 409 };
      }
      const created = await tx.product.create({
        data: {
          name, slug, basePrice, priceModel: "SUPPLY", totalStock: stock, sellerId: seller.id,
          isActive: true, isApproved: true, // 셀러 직접 등록 상품은 승인 대기 없이 바로 판매(상품 등록과 같음)
          isLiveOnly: true, isVoiceRegistered: true, nameCardDesign: design,
          ...liveShippingData(shipping),
          ...(options.variants.length > 0 && {
            optionGroups: JSON.stringify(options.optionGroups),
            variants: { create: options.variants.map((v, sortOrder) => ({ ...v, sortOrder })) },
          }),
        },
        select: { id: true },
      });
      // 카드 그림 주소에는 상품 ID 가 들어가므로 만든 뒤에 넣는다
      const image = thumbnail ?? nameCardPath(created.id);
      await tx.product.update({
        where: { id: created.id },
        data: { thumbnail: image, images: { create: [{ url: image, alt: name, sortOrder: 0 }] } },
      });
      await tx.sellerShopProduct.create({ data: { sellerId: seller.id, productId: created.id, isActive: true, isApproved: true } });
      const featured = status === "LIVE";
      if (manual) {
        await tx.sellerProfile.update({
          where: { id: seller.id }, data: { manualLiveProductIds: JSON.stringify([...manual.ids, created.id]) },
        });
      } else {
        const { _max } = await tx.liveStreamProduct.aggregate({ where: { liveStreamId: liveId }, _max: { sortOrder: true } });
        if (featured) {
          await rememberFeatured(tx, liveId);
          await tx.liveStreamProduct.updateMany({ where: { liveStreamId: liveId, isActive: true }, data: { isActive: false } });
        }
        await tx.liveStreamProduct.create({
          data: { liveStreamId: liveId, productId: created.id, sortOrder: (_max.sortOrder ?? -1) + 1, isVisible: true, isActive: featured },
        });
      }
      return { product: { id: created.id, name, thumbnail: image, basePrice, totalStock: stock, ...shipping }, featured };
    });
    if ("error" in result) return NextResponse.json({ error: result.error }, { status: result.status });
    if (liveId !== SHOP_TARGET) notifyLiveProducts(liveId);
    return NextResponse.json({ success: true, ...result });
  } catch (e: any) {
    if (e instanceof ProductInputError) return NextResponse.json({ error: e.message }, { status: 400 });
    if (e?.code === "P2002" && String(e.meta?.target).includes("slug")) {
      return NextResponse.json({ error: "이미 등록한 상품이에요. 방송 상품 목록을 확인해 주세요.", code: "VOICE_ALREADY_REGISTERED" }, { status: 409 });
    }
    console.error("[seller/live/quick-product POST]", { code: e?.code, message: e?.message });
    return NextResponse.json({ error: "상품을 등록하지 못했어요. 잠시 뒤 다시 시도해 주세요." }, { status: 500 });
  }
}

export async function PATCH(req: NextRequest) {
  try {
    const { seller, error } = await requireAssistantSeller();
    if (error) return error;
    const body = await req.json().catch(() => ({}));
    const productId = typeof body.productId === "string" ? body.productId.slice(0, 64) : "";
    if (!productId || !["convert", "stop", "shipping"].includes(body.action)) {
      return NextResponse.json({ error: "상품 정보가 올바르지 않습니다." }, { status: 400 });
    }
    const where = { id: productId, sellerId: seller.id, isLiveOnly: true };
    const shipping = body.action === "shipping" ? parseLiveShipping(body) : null;
    const changed = await transactionWithRetry(prisma, async (tx) => {
      if (shipping) {
        // 판매 상태·방송 연결·기존 주문은 그대로 둔다.
        const data = body.freeShippingThreshold === undefined && shipping.shippingFee > 0
          ? { shippingFee: shipping.shippingFee, freeShipping: false }
          : liveShippingData(shipping);
        return (await tx.product.updateMany({ where, data })).count;
      }
      // 정식 상품으로 바꾸면 다시 판매하고, 내리면 주문·정산 기록은 남기고 판매만 멈춘다.
      const isActive = body.action === "convert";
      const data = isActive ? { isLiveOnly: false, isActive } : { isActive };
      const r = await tx.product.updateMany({ where, data });
      if (r.count) await tx.sellerShopProduct.updateMany({ where: { productId, sellerId: seller.id }, data: { isActive } });
      return r.count;
    });
    if (!changed) return NextResponse.json({ error: "방송에서 만든 상품을 찾을 수 없어요." }, { status: 404 });
    invalidateHotCache(LIVE_DETAIL_CACHE);
    const lives = await prisma.liveStreamProduct.findMany({
      where: { productId, liveStream: { status: { in: ["LIVE", "SCHEDULED"] } } }, select: { liveStreamId: true },
    });
    for (const l of lives) notifyLiveProducts(l.liveStreamId);
    return NextResponse.json({ success: true });
  } catch (e: any) {
    if (e instanceof ProductInputError) return NextResponse.json({ error: e.message }, { status: 400 });
    console.error("[seller/live/quick-product PATCH]", e?.message || e);
    return NextResponse.json({ error: "바꾸지 못했어요. 잠시 뒤 다시 시도해 주세요." }, { status: 500 });
  }
}
