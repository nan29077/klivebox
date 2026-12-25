import { NextRequest, NextResponse } from "next/server";
import type { Prisma } from "@/generated/prisma";
import { prisma } from "@/lib/prisma";
import { transactionWithRetry } from "@/lib/txRetry";
import { parseJsonArray } from "@/lib/utils";
import { notifyLiveProducts } from "@/lib/live/productEvents";
import { lockLiveProducts } from "@/lib/live/productLock";
import { ProductInputError, checkProductName, parsePositivePrice, parseStock } from "@/lib/productInput";
import { isNameCardPath, nameCardPath } from "@/lib/live/nameCardShared";
import { endManualLiveTx, lockManualLive } from "@/lib/live/manualLive";
import { saveSellerShippingDefaults, sellerShippingSettings } from "@/lib/live/liveOnlyProduct";
import { liveShippingData, parseLiveShipping, productShipping } from "@/lib/live/liveShipping";
import { checkVoiceLabel } from "@/lib/live/voiceOptions";
import { issueVoiceApproval } from "@/lib/live/voiceApproval";
import { SHOP_TARGET } from "@/lib/live/assistantShared";
import { startShopLive } from "@/lib/live/shopLive";
import { assistantSettings, cleanPhotoUrl, loadTarget, requireAssistantSeller, saveSellerWakeWord, sellerWakeWord, type AssistantRow } from "@/lib/live/assistantServer";

export const dynamic = "force-dynamic";

/**
 * AI 비서 명령(2026-12-24) — 말로 등록한 상품을 말로 고친다.
 *
 * GET  ?liveId=  이 방송의 상품 목록(번호 순)·부르는 말·AI 준비 여부. liveId 는 방송 ID 또는 "shop"(YouTube만 방송)
 * POST { action: "set_wake", wakeWord }
 * POST { action: "set_shipping_defaults", shippingFee, freeShippingThreshold } 새 방송 상품의 기본 배송비
 * POST { action: "start_shop" } YouTube만 방송 시작 · { action: "end_shop" } 종료(상품은 24시간 더 판매)
 * POST { liveId, action, no?, productId?, ... }
 *   cancel_last                 마지막으로 말로 등록한 상품을 내린다
 *   set_price { no, price }     가격 바꾸기
 *   set_shipping { no, shippingFee, freeShippingThreshold } 이 상품의 배송비만 바꾸기
 *   set_stock { no, stock }     재고 맞추기        add_stock { no, amount }  재고 더하기
 *   sold_out  { no }            품절(재고 0)
 *   rename    { no, name }      이름 바꾸기
 *   set_photo { no, url }       사진 넣기(업로드 결과 주소)
 * 고칠 수 있는 것은 이 셀러가 방송에서 만든 상품(빠른 등록·말로 등록)뿐이다. 미리 등록한 상품은 상품 관리에서 고친다.
 * 새 상품 등록은 api/seller/live/quick-product, 소개 상품 바꾸기는 api/live(switch_product)를 쓴다.
 */
function view(rows: AssistantRow[], sellerId: string) {
  const latest = lastVoice(rows);
  return rows.map((r) => ({
    no: r.no,
    productId: r.productId,
    name: r.product.name,
    price: Number(r.product.basePrice),
    stock: r.product.totalStock,
    ...productShipping(r.product),
    thumbnail: r.product.thumbnail,
    featured: r.isActive,
    voice: r.product.isVoiceRegistered,
    lastVoice: r.productId === latest?.productId,
    editable: r.product.isLiveOnly && r.product.sellerId === sellerId,
  }));
}

/** 상품 번호는 바뀔 수 있다. 마지막 음성 상품이 정식 전환됐어도 이전 상품으로 건너뛰지 않는다. */
function lastVoice(rows: AssistantRow[]) {
  return rows.filter((r) => r.product.isVoiceRegistered)
    .sort((a, b) => b.product.createdAt.getTime() - a.product.createdAt.getTime() || b.productId.localeCompare(a.productId))[0];
}

/** 카드 이미지와 상품명·가격을 같은 트랜잭션에서 갱신한다. */
async function updateCardProduct(tx: Prisma.TransactionClient, product: AssistantRow["product"], data: { name: string } | { basePrice: number }) {
  const old = product.thumbnail;
  if (!isNameCardPath(old)) return tx.product.update({ where: { id: product.id }, data });
  const thumbnail = nameCardPath(product.id);
  await tx.product.update({ where: { id: product.id }, data: { ...data, thumbnail } });
  await tx.productImage.updateMany({ where: { productId: product.id, url: old }, data: { url: thumbnail } });
}

const running = (status: string | undefined) => status === "LIVE" || status === "SCHEDULED";

export async function GET(req: NextRequest) {
  try {
    const { seller, slotNo, error } = await requireAssistantSeller();
    if (error) return error;
    const liveId = (req.nextUrl.searchParams.get("liveId") || "").slice(0, 64);
    const [{wakeWord,cfg}, live, shipping, stockDefault] = await Promise.all([
      assistantSettings(seller.id),
      liveId ? loadTarget(liveId, seller.id, prisma, true) : Promise.resolve(null),
      sellerShippingSettings(seller.id),
      prisma.setting.findUnique({ where: {key: "live.assistant.stock." + seller.id}, select: {value:true} }),
    ]);
    const products = live ? view(live.rows, seller.id) : [];
    // 저장 직후에만 방금 등록한 방송 상품의 조합을 추가로 대조한다.
    // 저장 응답이 끊겨도 같은 셀러와 방송에 속한 고유 등록 번호로만 결과를 복원한다.
    const registration = req.nextUrl.searchParams.get("registration");
    const verify = registration
      ? live?.rows.find(r => r.product.slug === "assistant-" + seller.id + "-" + registration)?.productId
      : req.nextUrl.searchParams.get("verify");
    const target = verify && products.find(p=>p.productId===verify && p.voice && p.editable);
    if (target) {
      const detail = await prisma.product.findUnique({
        where: {id: target.productId, sellerId: seller.id, isActive:true},
        select: {optionGroups:true,variants:{where:{isActive:true},orderBy:{sortOrder:"asc"},select:{name:true,stock:true,price:true}}},
      });
      if (detail) Object.assign(target, {
        optionGroups: parseJsonArray(detail.optionGroups),
        variants: detail.variants.map(v=>({...v,price:Number(v.price)})),
      });
    }
    return NextResponse.json({
      verifiedProductId: target ? target.productId : null,
      sellerId: seller.id,
      wakeWord,
      ...shipping,
      savedStock: Number(stockDefault?.value) || null,
      aiReady: Boolean(cfg?.apiKey),
      shopSlug: seller.slug,
      canShop: slotNo <= 1,
      live: live ? { status: live.status, platform: live.platform, playbackUrl: live.playbackUrl } : null,
      products,
    });
  } catch (e: any) {
    console.error("[assistant/command GET]", { code: e?.code, message: e?.message });
    return NextResponse.json({ error: "방송 상품을 불러오지 못했어요. 잠시 뒤 다시 시도해 주세요." }, { status: 500 });
  }
}

export async function POST(req: NextRequest) {
  try {
    const { seller, slotNo, error } = await requireAssistantSeller();
    if (error) return error;
    const body = await req.json().catch(() => ({}));
    const action = String(body.action || "");
    const fail = (message: string, status = 400) => NextResponse.json({ error: message }, { status });

    if (action === "set_stock_default") {
      const stock = body.stock;
      if (stock !== null && (!Number.isInteger(stock) || stock < 1 || stock > 99999)) return fail("기본 재고는 1~99,999개로 정해 주세요.");
      const key = "live.assistant.stock." + seller.id;
      if (stock === null) await prisma.setting.deleteMany({where:{key}});
      else await prisma.setting.upsert({where:{key},create:{key,value:String(stock)},update:{value:String(stock)}});
      return NextResponse.json({success:true,savedStock:stock});
    }
    if (action === "confirm_draft") {
      const approval = issueVoiceApproval(seller.id, JSON.stringify(body.draft), Date.now(), await sellerWakeWord(seller.id));
      return approval ? NextResponse.json({ approval }) : fail("상품 정보와 옵션별 재고를 다시 확인해 주세요.");
    }
    if (action === "set_wake") {
      const word = typeof body.wakeWord === "string" ? body.wakeWord.replace(/\s+/g, "") : "";
      if (!/^[0-9A-Za-z가-힣]{2,10}$/.test(word)) return fail("부르는 말은 한글·영문·숫자 2~10자로 정해 주세요.");
      return NextResponse.json({ success: true, wakeWord: await saveSellerWakeWord(seller.id, word) });
    }
    if (action === "set_shipping_defaults") {
      const shippingDefaults = parseLiveShipping(body);
      await saveSellerShippingDefaults(seller.id, shippingDefaults);
      return NextResponse.json({ success: true, shippingDefaults });
    }
    if (action === "start_shop") {
      const started = await startShopLive(seller, slotNo);
      return "error" in started ? fail(started.error!, started.status) : NextResponse.json({ success: true, ...started });
    }
    if (action === "end_shop") {
      const now = Date.now();
      const ended = await transactionWithRetry(prisma, (tx) => endManualLiveTx(tx, seller.id, now));
      return ended ? NextResponse.json({ success: true, endedAt: new Date(now).toISOString() }) : fail("이미 종료된 방송이에요.", 409);
    }

    const rename = action === "rename" ? checkVoiceLabel(checkProductName(body.name), await sellerWakeWord(seller.id)) : null;
    const liveId = typeof body.liveId === "string" ? body.liveId.slice(0, 64) : "";
    const live = liveId ? await loadTarget(liveId, seller.id) : null;
    if (!live) return fail("라이브를 찾을 수 없습니다.", 404);
    if (!running(live.status)) return fail("끝난 방송의 상품은 [방송 상품 관리]에서 확인해 주세요.");
    const cancel = action === "cancel_last";
    const no = Math.round(Number(body.no));
    const target = (rows: AssistantRow[]) => cancel ? lastVoice(rows) : rows.find((r) => r.no === no);
    const expected = target(live.rows);
    if (!expected) {
      return cancel ? fail("취소할 상품이 없어요. 말로 등록한 상품만 취소할 수 있어요.", 404)
        : fail(`${Number.isFinite(no) ? no : ""}번 상품이 없어요.`, 404);
    }
    const changed = () => fail("방송 상품이 바뀌었어요. 목록을 다시 확인해 주세요.", 409);
    // 화면이 말한 순간에 보고 있던 상품 ID 를 보낸다. 번호가 바뀌었거나 취소를 두 번 보낸 경우를 막는다.
    if (body.productId !== expected.productId) return changed();

    // 빠른 등록·상품 순서 변경과 같은 방송 잠금. 잠근 뒤 최신 대상과 상태를 다시 확인한다.
    const failure = await transactionWithRetry(prisma, async (tx) => {
      const manual = liveId === SHOP_TARGET ? await lockManualLive(tx, seller.id) : null;
      if (liveId !== SHOP_TARGET) await lockLiveProducts(tx, liveId, seller.id);
      await tx.$queryRaw`SELECT id FROM products WHERE id = ${expected.productId} FOR UPDATE`;
      const current = await loadTarget(liveId, seller.id, tx);
      if (!current || !running(current.status)) return changed();
      const row = target(current.rows);
      if (!row || row.linkId !== expected.linkId || row.productId !== expected.productId) return changed();
      const product = row.product;
      if (!product.isLiveOnly || product.sellerId !== seller.id) {
        return fail("미리 등록해 둔 상품은 여기서 바꿀 수 없어요. 상품 관리에서 고쳐 주세요.", 403);
      }
      if (["set_price", "set_stock", "add_stock", "sold_out"].includes(action) &&
          await tx.productVariant.count({ where: { productId: product.id, isActive: true } })) {
        return fail("옵션 상품은 상품 관리에서 옵션별 가격과 재고를 변경해 주세요.");
      }
      if (cancel) {
        if (product.createdAt < current.since) {
          return fail("이번 방송 전에 등록한 상품이에요. 방송 상품 목록에서 직접 내려 주세요.", 409);
        }
        const productId = product.id;
        const shared = await tx.liveStreamProduct.findFirst({
          where: { productId, ...(row.linkId ? { id: { not: row.linkId } } : {}) }, select: { id: true },
        });
        if (shared) return fail("다른 방송에서도 쓰는 상품이에요. 방송 상품 목록에서 직접 내려 주세요.", 409);
        // 주문·정산·재고 기록은 그대로 두고 이 방송의 연결과 판매만 중단한다.
        if (row.linkId) await tx.liveStreamProduct.delete({ where: { id: row.linkId } });
        else {
          await tx.sellerProfile.update({
            where: { id: seller.id }, data: { manualLiveProductIds: JSON.stringify((manual?.ids ?? []).filter((id) => id !== productId)) },
          });
        }
        await tx.product.update({ where: { id: productId }, data: { isActive: false } });
        await tx.sellerShopProduct.updateMany({ where: { productId, sellerId: seller.id }, data: { isActive: false } });
      } else if (action === "set_price") {
        const price = parsePositivePrice(body.price, "판매가");
        // 방송 특가는 판매가보다 낮아야 하므로, 새 판매가 이상이 된 특가는 지운다
        if (row.linkId && row.livePrice !== null && row.livePrice >= price) {
          await tx.liveStreamProduct.update({ where: { id: row.linkId }, data: { livePrice: null } });
        }
        await updateCardProduct(tx, product, { basePrice: price });
      } else if (action === "set_shipping" || action === "set_threshold") {
        const currentShipping = productShipping(product);
        const shipping = action === "set_threshold"
          ? { shippingFee: currentShipping.shippingFee, freeShippingThreshold: body.freeShippingThreshold }
          : { shippingFee: body.shippingFee, freeShippingThreshold: body.shippingFee === 0 ? null :
              body.freeShippingThreshold === undefined ? currentShipping.freeShippingThreshold : body.freeShippingThreshold };
        await tx.product.update({ where: { id: product.id }, data: liveShippingData(parseLiveShipping(shipping)) });
      } else if (action === "set_stock" || action === "sold_out") {
        const stock = action === "sold_out" ? 0 : parseStock(body.stock, "재고");
        await tx.product.update({ where: { id: product.id }, data: { totalStock: stock } });
      } else if (action === "add_stock") {
        const amount = parseStock(body.amount, "재고");
        if (amount < 1) return fail("더할 재고 수량을 말해 주세요.");
        parseStock(product.totalStock + amount, "재고"); // 상한 확인
        await tx.product.update({ where: { id: product.id }, data: { totalStock: { increment: amount } } });
      } else if (action === "rename") {
        await updateCardProduct(tx, product, { name: rename! });
      } else if (action === "set_photo") {
        const url = cleanPhotoUrl(body.url);
        if (!url) return fail("사진 주소가 올바르지 않아요.");
        await tx.productImage.deleteMany({ where: { productId: product.id, sortOrder: 0 } });
        await tx.productImage.create({ data: { productId: product.id, url, alt: product.name, sortOrder: 0 } });
        await tx.product.update({ where: { id: product.id }, data: { thumbnail: url } });
      } else {
        return fail("알 수 없는 요청이에요.");
      }
      return null;
    });
    if (failure) return failure;
    if (liveId !== SHOP_TARGET) notifyLiveProducts(liveId);
    const fresh = await loadTarget(liveId, seller.id);
    return NextResponse.json({ success: true, products: fresh ? view(fresh.rows, seller.id) : [] });
  } catch (e: any) {
    if (e instanceof ProductInputError) return NextResponse.json({ error: e.message }, { status: 400 });
    console.error("[assistant/command]", { code: e?.code, message: e?.message });
    return NextResponse.json({ error: "바꾸지 못했어요. 잠시 뒤 다시 시도해 주세요." }, { status: 500 });
  }
}
