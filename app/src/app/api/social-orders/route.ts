import { ORDER_BUSY_MESSAGE, isDbBusy, transactionWithRetry } from "@/lib/txRetry";
import { SHOP_CLOSED_MESSAGE, isShopOpen } from "@/lib/shopOpen";
import { orderCardRate } from "@/lib/cardFee";
import { NextResponse } from "next/server";
import { roomAuth as auth } from "@/lib/live/hostRoom";
import { prisma } from "@/lib/prisma";
import {
  ORDER_CHANNEL,
  ORDER_TYPE,
  SHIPPING_STATUS_AWAITING,
  SHOP_ORDER_PLATFORM_VALUES,
  buildOrderTitle,
  generatePayToken,
  normalizeOrderType,
} from "@/lib/shopOrderForm";
import {
  PRODUCT_INPUT_MODE,
  normalizeProductInputMode,
  parseQuickProductItems,
  parseQuickProductOptions,
  quickProductMatchesOrderType,
  sumQuickProductItems,
  type QuickProductItem,
} from "@/lib/quickProduct";
import {
  planShipping,
  bundleNotice,
  planBundleShipping,
  clampQuantity,
  quantityCap,
  type BundlePlan,
  type BundledOrder,
} from "@/lib/quickProductShipping";
import { PG_PROVIDER } from "@/lib/pgProvider";
import { getShopSalesMode } from "@/lib/shopSalesModeServer";
import { SHOP_SALES_MODE } from "@/lib/shopSalesMode";
import { backfillSocialOrderQuotaMon, socialOrderInstallmentMonths } from "@/lib/socialOrderInstallment";
import { ShippingBundleChangedError, loadShippingBundle, lockShippingBundle } from "@/lib/shippingBundle";
import {
  QuickStockShortageError,
  reserveQuickStockInTx,
  releaseQuickStockInTx,
  toQuickStockOps,
} from "@/lib/quickProductStock";
import { notifyWaitingBuyers } from "@/lib/quickProductWaiting";
import { CANCEL_STATUS } from "@/lib/socialOrderCancel";
import { influencerApiBlock } from "@/lib/influencerApiGuard";
import { isInfluencerOnly } from "@/lib/kliveboxGuard";
import { attachViewerKey, viewerKeyFromCookieHeader } from "@/lib/live/viewerLog";

export const dynamic = "force-dynamic";

interface SnsAccount {
  platform: string;
  handle: string;
}

function cleanStr(v: unknown, max: number): string | null {
  const s = String(v ?? "").trim();
  return s ? s.slice(0, max) : null;
}

// 셀러샵 주문서 제출 (계좌 입금 / 카드 결제)
// 상품에 묶이지 않으며, 금액은 셀러가 주문관리에서 직접 입력한다.
export async function POST(request: Request) {
  try {
    // 셀러샵은 로그인해야 주문서를 쓸 수 있다(화면의 로그인 게이트).
    // 화면을 우회한 직접 호출도 막고, 동시에 "누가 썼는지"를 기록해 둔다.
    // 이 기록이 있어야 나중에 카드 결제 링크에서 본인인지 대조할 수 있다.
    const session = await auth();
    const buyerUserId = (session?.user?.id as string | undefined) ?? null;
    if (!buyerUserId) {
      return NextResponse.json(
        { error: "로그인 후 주문서를 작성해 주세요." },
        { status: 401 },
      );
    }

    const body = await request.json();
    const { productId, sellerId, name, address, phone } = body || {};
    const snsAccountsRaw: SnsAccount[] = Array.isArray(body?.snsAccounts) ? body.snsAccounts : [];

    if (!sellerId || !name || !address || !phone) {
      return NextResponse.json({ error: "필수 정보가 누락되었습니다." }, { status: 400 });
    }

    const seller = await prisma.sellerProfile.findUnique({
      where: { id: String(sellerId) },
      // 조건부 무료배송 기준액도 함께 읽는다 — 배송비는 서버에서 계산한다.
      select: { id: true, userId: true, productInputMode: true, freeShippingThreshold: true, isApproved: true, user: { select: { isActive: true } } },
    });
    // 인플루언서(셀러 승인 전, 몰 전용)는 셀러샵 주문서를 받지 않는다 (2026-11-22)
    if (!seller || (await isInfluencerOnly(seller.userId))) {
      return NextResponse.json({ error: "셀러 정보를 찾을 수 없습니다." }, { status: 404 });
    }
    if (!isShopOpen(seller)) {
      return NextResponse.json({ error: SHOP_CLOSED_MESSAGE, code: "SHOP_CLOSED" }, { status: 409 });
    }

    const orderType = normalizeOrderType(body?.orderType);
    const orderName = String(name).trim();
    const nickname = cleanStr(body?.snsNickname, 100);
    const platform = cleanStr(body?.snsPlatform, 50);

    // 입금자명 (미입력 시 주문자명으로 대체)
    const depositorName = String(body?.depositorName || "").trim() || orderName;

    // 목록/엑셀 출력이 snsAccounts 를 그대로 쓰므로 선택한 채널+닉네임을 함께 넣어둔다.
    const snsAccounts = snsAccountsRaw
      .filter((s) => s && SHOP_ORDER_PLATFORM_VALUES.includes(s.platform) && String(s.handle || "").trim())
      .map((s) => ({ platform: s.platform, handle: String(s.handle).trim() }));
    if (snsAccounts.length === 0 && platform && nickname) {
      snsAccounts.push({ platform, handle: nickname });
    }

    // ── 주문서 상품 ────────────────────────────────────────────────
    // 셀러 설정(productInputMode)에 맞는 값만 저장한다. 화면을 우회해 다른 값을 보내도
    // 여기서 걸러지므로, 설정과 저장 내용이 어긋나지 않는다.
    // 평생번호 구매링크(/o/{셀러}/3)로 들어온 주문서는 링크 자체가 "이 상품을 사겠다" 는 뜻이므로
    // 셀러의 상품등록방식과 무관하게 간편 상품으로 받는다. 화면의 값(orderChannel)을 믿되,
    // 그렇게 해도 상품은 아래에서 DB 로 다시 검증되므로 우회해서 얻을 것은 없다.
    const viaMoLink = body?.orderChannel === ORDER_CHANNEL.MO;

    // 셀러샵 판매 방식이 "상품 진열해서 팔기" 면 셀러샵 주문서를 받지 않는다.
    // 단, 평생번호 구매링크(상품 번호 링크)로 들어온 주문서는 셀러가 직접 만든 링크이므로 그대로 받는다.
    const productsOnlyShop = (await getShopSalesMode({ id: seller.id })) === SHOP_SALES_MODE.PRODUCTS;
    if (!viaMoLink && productsOnlyShop) {
      return NextResponse.json(
        { error: "이 셀러샵은 지금 주문서를 받지 않아요. 셀러샵에서 상품을 둘러봐 주세요." },
        { status: 403 },
      );
    }

    const productMode = viaMoLink
      ? PRODUCT_INPUT_MODE.QUICK
      : normalizeProductInputMode(seller.productInputMode);
    let productNameText: string | null = null;
    let quickProductItemsJson: string | null = null;
    // QUICK 모드에서만 채워진다 - 재고 선점 대상과 자동 금액.
    let quickItems: QuickProductItem[] = [];
    // 상품금액 합계(배송비 제외). 옛 이름을 유지해 아래 결제 판정 코드를 건드리지 않는다.
    let quickAmount: number | null = null;
    // 배송비 계산 결과 — 저장할 productAmount / shippingFee / 총액(amount) 의 근거.
    let quickShipping: BundlePlan | null = null;
    // 주문 당시 진행 중이던 방송 — 배송비 묶음의 '같은 방송' 판정에 쓴다.
    let liveStreamId: string | null = null;
    // 배송비를 한 묶음으로 볼 앞 주문 — 카드 주문서는 결제가 끝난 것만, 계좌 주문서는 입금 전 주문서까지 본다
    const bundleQuery = { sellerId: seller.id, buyerUserId, paidOnly: orderType === ORDER_TYPE.CARD, address: String(address) };
    let previousOrders: BundledOrder[] = [];

    // 대기 신청 - 재고가 마감된 상품을 그래도 남겨 두겠다는 구매자의 선택.
    // 대기 주문서는 재고를 선점하지 않는다.
    // 고른 상품이 하나도 없으면 기다릴 대상 자체가 없으므로 대기로 두지 않는다.
    const wantsWaiting = body?.isWaiting === true && productMode === PRODUCT_INPUT_MODE.QUICK;

    if (productMode === PRODUCT_INPUT_MODE.TEXT) {
      productNameText = cleanStr(body?.productNameText, 191);
    } else if (productMode === PRODUCT_INPUT_MODE.QUICK) {
      const requested = parseQuickProductItems(body?.quickProductItems);
      if (requested.length > 0) {
        // ★ 이름·가격은 클라이언트 값을 믿지 않고 DB 에서 다시 읽는다.
        //    구매자가 값을 바꿔 보내도 셀러가 등록한 상품 그대로 저장된다.
        const rows = await prisma.sellerQuickProduct.findMany({
          where: {
            id: { in: requested.map((r) => r.id).filter(Boolean) },
            sellerId: seller.userId,
            isActive: true,
            // 나에게 공개된 상품만 — 전체 공개 + 본인 지정
            OR: [{ isAllFans: true }, { fans: { some: { buyerUserId } } }],
          },
          select: {
            id: true,
            name: true,
            price: true,
            orderType: true,
            // ★ 배송비·수량 상한은 반드시 DB 값을 쓴다. 구매자가 보낸 값은 믿지 않는다.
            shippingFee: true,
            shipSeparately: true,
            maxQty: true,
            useStock: true,
            stock: true,
            options: true,
          },
        });
        const rowMap = new Map(rows.map((r) => [r.id, r]));

        const items: QuickProductItem[] = [];
        for (const req of requested) {
          const row = rowMap.get(req.id);
          // 지금 쓰는 주문서(계좌/카드)에 노출되지 않는 상품은 담지 않는다.
          if (!row || !quickProductMatchesOrderType(row.orderType, orderType)) continue;
          const fee = Number(row.shippingFee) || 0;

          // ★ 옵션 추가금 검증 — DB의 옵션 정의에서 추가금을 다시 읽는다.
          //    selectedOptions(새 형식, 배열) 또는 selectedOption(구 형식, 단일 객체 → 배열 래핑) 모두 처리.
          //    구매자가 addPrice 를 바꿔 보내도 DB 값으로 덮어쓴다.
          const dbOptions = parseQuickProductOptions(row.options);
          // parseQuickProductItems 가 구 형식(selectedOption 단일)도 배열로 래핑하므로
          // req.selectedOptions 에 항상 올바른 값이 들어온다.
          const reqOptions: { name: string; label: string }[] = Array.isArray(req.selectedOptions) && req.selectedOptions.length > 0
            ? req.selectedOptions
            : [];
          let verifiedSelectedOptions: { name: string; label: string; addPrice: number }[] | undefined;
          if (dbOptions.length > 0) {
            // 상품에 옵션이 있으면 모든 옵션을 선택해야 한다.
            // ★ 개수만 비교하면 [색상:블랙, 색상:블랙] 처럼 같은 옵션을 두 번 보내 유료 옵션(사이즈 등)을
            //   건너뛸 수 있다 → DB 옵션 하나하나에 대해 요청에 정확히 한 번씩 있는지 확인한다.
            if (reqOptions.length !== dbOptions.length) {
              return NextResponse.json({ error: "모든 옵션을 선택해 주세요." }, { status: 400 });
            }
            const reqNames = reqOptions.map((o) => String(o?.name ?? ""));
            if (new Set(reqNames).size !== reqNames.length) {
              return NextResponse.json({ error: "같은 옵션이 중복 선택되었습니다. 옵션을 다시 골라 주세요." }, { status: 400 });
            }
            const verified: { name: string; label: string; addPrice: number }[] = [];
            for (const dbOpt of dbOptions) {
              const reqOpt = reqOptions.find((o) => o.name === dbOpt.name);
              if (!reqOpt) {
                return NextResponse.json({ error: `"${dbOpt.name}" 옵션을 선택해 주세요.` }, { status: 400 });
              }
              const matchedVal = dbOpt.values.find((v) => v.label === reqOpt.label && !v.soldOut);
              if (!matchedVal) {
                return NextResponse.json({ error: "품절되었거나 유효하지 않은 옵션입니다." }, { status: 400 });
              }
              verified.push({
                name: dbOpt.name,
                label: matchedVal.label,
                addPrice: matchedVal.addPrice, // DB에서 읽은 값만 신뢰
              });
            }
            verifiedSelectedOptions = verified;
          }

          const basePrice = Number(row.price);
          const addPrice = verifiedSelectedOptions?.reduce((sum, o) => sum + o.addPrice, 0) ?? 0;

          items.push({
            id: row.id,
            name: row.name,
            price: basePrice + addPrice, // 옵션 추가금 포함한 실제 단가
            // 셀러가 정한 1인 최대 구매수량(과 재고) 안으로 접는다.
            // 화면을 우회해 큰 수량을 보내도 여기서 걸린다.
            quantity: clampQuantity(req.quantity, {
              maxQty: row.maxQty,
              useStock: row.useStock,
              stock: row.stock,
            }),
            ...(fee > 0 ? { shippingFee: Math.round(fee) } : {}),
            ...(row.shipSeparately === true ? { shipSeparately: true } : {}),
            ...(verifiedSelectedOptions ? { selectedOptions: verifiedSelectedOptions } : {}),
          });
        }

        // ★ 1인 최대 구매수량은 옵션 조합을 합쳐서 본다.
        //   위 clampQuantity 는 행(상품+옵션 조합) 단위라 "블랙 1 + 화이트 1" 로 최대 1개 제한을 우회할 수 있었다.
        //   재고는 reserveQuickStockInTx 가 행별로 차감하므로 여기서는 최대수량만 본다.
        {
          const totalByProduct = new Map<string, number>();
          for (const it of items) totalByProduct.set(it.id, (totalByProduct.get(it.id) ?? 0) + it.quantity);
          for (const [productId, total] of totalByProduct) {
            const row = rowMap.get(productId);
            if (!row) continue;
            const perPersonMax = quantityCap({ maxQty: row.maxQty }); // 재고 무관, 셀러가 정한 1인 최대
            if (total > perPersonMax) {
              return NextResponse.json(
                {
                  error: `"${row.name}" 상품은 1인당 최대 ${perPersonMax}개까지 구매할 수 있습니다. (옵션을 합쳐 ${total}개를 담으셨어요)`,
                },
                { status: 400 },
              );
            }
          }
        }

        if (items.length > 0) {
          quickItems = items;
          quickProductItemsJson = JSON.stringify(items);
          // 고른 상품의 합계를 주문 금액으로 미리 넣어 준다.
          // 셀러가 주문관리에서 배송비/사은품 등을 반영해 수정할 수 있다.
          // 주문서를 쓴 때 진행 중이던 방송을 함께 남긴다(방송 매출 집계용).
          const live = await prisma.liveStream
            .findFirst({
              where: { sellerId: seller.id, status: "LIVE" },
              orderBy: { startedAt: "desc" },
              select: { id: true },
            })
            .catch(() => null);
          liveStreamId = live?.id ?? null;

          // 상품금액과 배송비를 나눠 계산한다. 청구 총액은 둘을 더한 값이다.
          // 같은 셀러에게서 나눠 결제하면 배송비는 처음 한 번만 받는다(lib/shippingBundle.ts).
          previousOrders = await loadShippingBundle(bundleQuery);
          quickShipping = planBundleShipping(items, previousOrders, {
            freeShippingThreshold: seller.freeShippingThreshold,
          });
          // 대기 주문서는 아직 확정된 주문이 아니므로 앞서 낸 배송비를 빼 가지 않는다
          if (wantsWaiting && quickShipping.shippingAdjust > 0) {
            quickShipping = { ...quickShipping, shippingAdjust: 0, total: quickShipping.total + quickShipping.shippingAdjust };
          }
          quickAmount = quickShipping.productAmount;
        }
      }
    }

    const isWaiting = wantsWaiting && quickItems.length > 0;

    // "상품 진열해서 팔기" 셀러는 구매링크 주문서만 받는다 — 링크의 상품이 하나도 담기지 않았다면
    // (지운 상품 번호, 주소를 고친 경우 등) 빈 주문서가 되므로 받지 않는다.
    if (productsOnlyShop && quickItems.length === 0) {
      return NextResponse.json(
        { error: "구매링크의 상품을 찾을 수 없어요. 셀러샵에서 상품을 둘러봐 주세요." },
        { status: 400 },
      );
    }

    // ── 즉시 결제(결제창 연동) ─────────────────────────────────────
    // 간편 상품 카드 주문서는 금액이 상품에서 그대로 나오므로 언제나 즉시 결제로 접수한다 —
    // 예전에는 상품별 '결제창 연동' 토글(payEnabled, 기본값 꺼짐)이 켜진 상품만 결제창을
    // 열 수 있어, 셀러가 토글을 모르면 구매자가 결제 링크를 문자로 기다려야 했다.
    // 대기 주문서는 금액이 확정되지 않았으므로 결제를 켜지 않는다.
    // 결제는 기존 /pay/form/[token] (시드페이) 흐름을 그대로 재사용한다.
    // ★ 청구 총액(상품금액 + 배송비) 기준으로 판정한다.
    //   예전에는 상품금액만 봤는데, 그러면 결제창에 배송비가 빠진 금액이 뜬다.
    const payTotal = quickShipping ? quickShipping.total : 0;
    const enablePay =
      orderType === ORDER_TYPE.CARD && !isWaiting && quickShipping !== null && payTotal > 0;
    const payToken = enablePay ? generatePayToken() : null;

    const created = await transactionWithRetry(prisma, async (tx) => {
      // 재고 선점 - 조건부 update 로 경합을 막는다. 대기 주문서는 선점하지 않는다.
      // 마지막 1개를 두 구매자가 동시에 주문하면 나중 트랜잭션이 롤백되어
      // 주문서 자체가 만들어지지 않는다(409). 재고는 취소/삭제 시 복원된다.
      // 계좌 주문서가 앞서 낸 배송비를 빼 갈 때는 구매자 단위로 줄을 세워 두 번 빠지지 않게 한다.
      // (카드 주문서는 결제창을 띄울 때 refreshFormShipping 이 같은 확인을 한다)
      if (orderType !== ORDER_TYPE.CARD && quickShipping && quickShipping.shippingAdjust > 0) {
        await lockShippingBundle(tx, bundleQuery, previousOrders);
      }
      if (!isWaiting && quickItems.length > 0) {
        await reserveQuickStockInTx(tx, toQuickStockOps(quickItems));
      }

      return await tx.socialOrder.create({
        data: {
          // 셀러샵 주문서는 상품을 특정하지 않는다. 과거 상품상세 경로 호환을 위해 값이 오면 유지.
          productId: productId ? String(productId) : null,
          sellerId: seller.id,
          name: orderName,
          address: String(address).trim(),
          phone: String(phone).trim(),
          depositorName,
          snsAccounts: JSON.stringify(snsAccounts),
          snsPlatform: platform,
          snsHandle: cleanStr(body?.snsHandle, 191),
          snsNickname: nickname,
          cardRateSnap: orderType === ORDER_TYPE.CARD ? await orderCardRate(tx) : null,
          orderType,
          // 주문 시점의 상품 스냅샷 — 상품이 나중에 바뀌어도 이 기록은 그대로 남는다.
          quickProductItems: quickProductItemsJson,
          productNameText,
          // QUICK 모드는 고른 상품의 합계를 금액으로 자동 저장한다(셀러가 수정 가능).
          // amount 는 예전부터 '청구 총액' 이므로 배송비를 포함한 값을 넣고,
          // 그 안의 상품금액·배송비를 따로 남겨 취소·환불 때 되짚을 수 있게 한다.
          ...(quickShipping !== null
            ? {
                amount: quickShipping.total,
                productAmount: quickShipping.productAmount,
                shippingFee: quickShipping.shippingFee,
                // 앞 주문서에서 이미 받은 배송비를 이번에 빼 준 금액
                shippingAdjust: quickShipping.shippingAdjust,
              }
            : {}),
          // 배송비 묶음 판정에 쓸, 주문 당시 진행 중이던 방송
          liveStreamId,
          // 유입 경로 — 셀러샵(SHOP) / 평생번호 구매링크(MO). 주문관리에 "문자주문" 으로 표시된다.
          orderChannel: viaMoLink ? ORDER_CHANNEL.MO : ORDER_CHANNEL.SHOP,
          // 결제창 연동 — 즉시 결제 가능한 주문서면 토큰/금액을 함께 발급한다.
          ...(enablePay
            ? {
                payEnabled: true,
                paymentAmount: payTotal,
                payToken,
                // 어느 PG 로 결제되는지 남긴다. 취소를 어디로 보낼지의 근거가 된다.
                pgProvider: PG_PROVIDER.SEEDPAY,
              }
            : {}),
          // 대기 주문서 — 재고 마감 상태에서 접수만 해 둔 건
          isWaiting,
          waitingAt: isWaiting ? new Date() : null,
          title: buildOrderTitle({ nickname, name: orderName }),
          // 결제 링크에서 본인 확인에 쓴다
          buyerUserId,
          paymentStatus: "PENDING",
          // 주문서는 '결제 대기' 로 시작한다. 입금 확인 / 카드 결제가 끝나야 '결제 완료',
          // 배송 단계는 그 뒤에 셀러가 직접 고른다.
          shippingStatus: SHIPPING_STATUS_AWAITING,
        },
      });
    });

    // 2026-12-06 라이브 시청자 키 기록(핵심 지표 — 라방 구매 전환율). 실패해도 주문서에는 영향 없음
    await attachViewerKey("socialOrder", created.id, viewerKeyFromCookieHeader(request.headers.get("cookie")));

    return NextResponse.json(
      {
        id: created.id,
        title: created.title,
        orderType,
        isWaiting,
        success: true,
        // 화면이 완료 안내에 그대로 쓸 수 있도록 금액 내역을 함께 내려 준다.
        productAmount: quickShipping ? quickShipping.productAmount : null,
        shippingFee: quickShipping ? quickShipping.shippingFee : null,
        shippingAdjust: quickShipping ? quickShipping.shippingAdjust : null,
        amount: quickShipping ? quickShipping.total : null,
        freeShippingApplied: quickShipping ? quickShipping.freeApplied : false,
        // 앞 주문서와 묶여 배송비가 조정됐는지 — 완료 화면 안내에 쓴다
        shippingBundled: quickShipping ? quickShipping.bundled : false,
        shippingNotice: quickShipping && !isWaiting ? bundleNotice(quickShipping) : null,
        // 즉시 결제 가능한 주문서면 결제 링크 토큰을 함께 내려 준다(구매자가 바로 결제).
        payEnabled: created.payEnabled === true,
        payToken: created.payToken ?? null,
      },
      { status: 201 },
    );
  } catch (e: any) {
    // 재고 부족 - 화면은 이 응답을 받아 품절 처리를 다시 묻는다.
    // products 에 모자란 상품을 전부 담아, 화면이 팝업을 한 번만 띄우면 되게 한다.
    if (e instanceof QuickStockShortageError) {
      return NextResponse.json(
        {
          error: e.message,
          code: "STOCK_SHORTAGE",
          products: e.shortages,
          productName: e.productName, // (하위 호환) 옛 화면이 쓰던 단일 상품명
        },
        { status: 409 },
      );
    }
    if (isDbBusy(e) || e instanceof ShippingBundleChangedError) return NextResponse.json({ error: ORDER_BUSY_MESSAGE, code: "BUSY" }, { status: 503 });
    console.error("[social-orders POST]", e?.message || e);
    return NextResponse.json({ error: "주문서 저장에 실패했습니다." }, { status: 500 });
  }
}

// 주문서 조회 (?sellerId=xxx [&orderType=ACCOUNT|CARD] [&productId=xxx])
export async function GET(request: Request) {
  try {
    const { searchParams } = new URL(request.url);
    const sellerId = searchParams.get("sellerId");
    const productId = searchParams.get("productId");
    const orderTypeParam = searchParams.get("orderType");

    if (!sellerId) {
      return NextResponse.json({ error: "sellerId가 필요합니다." }, { status: 400 });
    }

    // 주문서에는 구매자 이름·주소·연락처가 들어 있다 — 그 샵의 셀러 본인(또는 최고관리자)만 볼 수 있다.
    // sellerId 는 주소창에 드러나는 값이라, 이것만으로 조회를 허용하면 누구나 남의 주문서를 읽는다.
    const session = await auth();
    if (!session?.user?.id) {
      return NextResponse.json({ error: "로그인이 필요합니다." }, { status: 401 });
    }
    const role = (session.user as any).role;
    if (role !== "SUPER_ADMIN") {
      if (role !== "SELLER") {
        return NextResponse.json({ error: "셀러만 조회할 수 있습니다." }, { status: 403 });
      }
      const me = await prisma.sellerProfile.findUnique({
        where: { userId: session.user.id as string },
        select: { id: true },
      });
      if (!me || me.id !== sellerId) {
        return NextResponse.json({ error: "본인 샵의 주문서만 조회할 수 있습니다." }, { status: 403 });
      }
    }

    // orderType 미지정 시 전체 반환 (기존 호출부 호환)
    const typeFilter = orderTypeParam
      ? normalizeOrderType(orderTypeParam) === ORDER_TYPE.CARD
        ? { orderType: ORDER_TYPE.CARD }
        : // 과거 데이터는 orderType 이 비어 있을 수 있으므로 계좌 조회에 함께 포함한다.
          { OR: [{ orderType: ORDER_TYPE.ACCOUNT }, { orderType: null }] }
      : {};

    const rows = await prisma.socialOrder.findMany({
      where: { sellerId, ...(productId ? { productId } : {}), ...typeFilter },
      orderBy: { createdAt: "desc" },
      include: {
        partialCancelRequests: {
          where: { status: { in: ["REQUESTED", "PROCESSING"] } }, // PROCESSING: 관리자 승인 처리 중(선점)
          take: 1,
          orderBy: { createdAt: "desc" },
          select: { id: true, amount: true, reason: true, status: true },
        },
      },
    });

    // 옛 카드결제 주문서의 할부개월을 결제 로그에서 한 번 채운다 (부분취소 제한 안내용)
    await backfillSocialOrderQuotaMon(rows);

    // 과거 상품 연결 주문서만 상품명·가격을 매핑한다.
    const productIds = [...new Set(rows.map((r) => r.productId).filter((v): v is string => !!v))];
    const products = productIds.length
      ? await prisma.product.findMany({
          where: { id: { in: productIds } },
          select: { id: true, name: true, basePrice: true },
        })
      : [];
    const nameMap = Object.fromEntries(products.map((p) => [p.id, p.name]));
    const priceMap = Object.fromEntries(products.map((p) => [p.id, Number(p.basePrice)]));

    const orders = rows.map((r) => {
      let snsAccounts: SnsAccount[] = [];
      try {
        snsAccounts = r.snsAccounts ? JSON.parse(r.snsAccounts) : [];
      } catch {
        snsAccounts = [];
      }
      const amount = r.amount != null ? Number(r.amount) : null;
      return {
        id: r.id,
        productId: r.productId,
        productName: r.productId ? nameMap[r.productId] || "(삭제된 상품)" : "-",
        // 상품 미연결 주문서는 셀러가 입력한 금액이 곧 주문 금액이다.
        price: amount ?? (r.productId ? priceMap[r.productId] ?? 0 : 0),
        amount,
        // 청구 총액 안의 내역 — 옛 주문서는 값이 없다(null).
        productAmount: r.productAmount != null ? Number(r.productAmount) : null,
        shippingFee: r.shippingFee != null ? Number(r.shippingFee) : null,
        shippingAdjust: r.shippingAdjust != null ? Number(r.shippingAdjust) : null,
        // 어느 결제망으로 결제됐는지 (취소 경로 판단·표시용)
        pgProvider: r.pgProvider || null,
        // 유입 경로 — MO 면 평생번호 구매링크로 들어온 주문서 ("문자주문")
        orderChannel: r.orderChannel || null,
        title: r.title || buildOrderTitle({ date: r.createdAt, nickname: r.snsNickname, name: r.name }),
        orderType: normalizeOrderType(r.orderType),
        // 상품상세에서 작성되던 과거 주문서는 입금확인을 status="CONFIRMED" 로만 남겼다.
        // 새 화면은 paymentStatus 를 보므로 여기서 하나로 맞춰 준다(과거 데이터 호환).
        paymentStatus:
          r.paymentStatus === "PAID" || r.status === "CONFIRMED"
            ? "PAID"
            : r.paymentStatus || "PENDING",
        shippingStatus: r.shippingStatus || SHIPPING_STATUS_AWAITING,
        // 택배사 · 운송장 · 발송일 (송장을 처음 넣은 시각)
        deliveryCourier: r.deliveryCourier || null,
        deliveryTracking: r.deliveryTracking || null,
        shippedAt: r.shippedAt ? r.shippedAt.toISOString() : null,
        payToken: r.payToken || null,
        // 결제창 연동으로 구매자가 직접 결제할 수 있는 주문서인지
        payEnabled: r.payEnabled === true,
        sellerMemo: r.sellerMemo || null,
        paidAt: r.paidAt ? r.paidAt.toISOString() : null,
        // 알림톡 발송 이력 — 목록에 "보냄"을 표시하고 재발송 확인에 쓴다
        alimtalkSentAt: r.alimtalkSentAt ? r.alimtalkSentAt.toISOString() : null,
        alimtalkSentCount: r.alimtalkSentCount ?? 0,
        cancelStatus: r.cancelStatus || null,
        cancelReason: r.cancelReason || null,
        cancelRejectReason: r.cancelRejectReason || null,
        name: r.name,
        address: r.address,
        phone: r.phone,
        // 주문서를 작성한 구매자 계정 — 알림톡 발송 가능 여부 판정(checkSendable)에 쓴다
        buyerUserId: r.buyerUserId || null,
        depositorName: r.depositorName || r.name,
        snsAccounts,
        snsPlatform: r.snsPlatform || null,
        snsHandle: r.snsHandle || null,
        snsNickname: r.snsNickname || null,
        // 주문서 상품 — QUICK 은 선택 상품 스냅샷, TEXT 는 구매자가 적은 상품명
        quickProductItems: parseQuickProductItems(r.quickProductItems),
        productNameText: r.productNameText || null,
        // 대기 주문서 — 재고 마감 상태에서 접수만 된 건 (재고를 잡고 있지 않다)
        isWaiting: r.isWaiting === true,
        waitingAt: r.waitingAt ? r.waitingAt.toISOString() : null,
        status: r.status || null,
        quantity: r.quantity != null ? Number(r.quantity) : 1,
        createdAt: r.createdAt ? r.createdAt.toISOString() : null,
        // 대기 중인 부분취소 요청 (카드결제 주문서 전용)
        pendingPartialCancel: r.partialCancelRequests?.[0]
          ? {
              id: r.partialCancelRequests[0].id,
              amount: Math.round(Number(r.partialCancelRequests[0].amount)),
              reason: r.partialCancelRequests[0].reason,
              status: r.partialCancelRequests[0].status,
            }
          : null,
        // 부분취소 누적액 (카드결제 주문서 전용 — 0이면 부분취소 없음)
        partialCancelledAmount: r.partialCancelledAmount != null ? Number(r.partialCancelledAmount) : 0,
        // 할부개월 (카드결제 주문서 전용, 일시불 0, 모르면 null) — 할부 건은 부분취소가 거절될 수 있다고 안내한다
        installmentMonths: socialOrderInstallmentMonths(r.pgQuotaMon),
      };
    });

    return NextResponse.json({ orders });
  } catch (e: any) {
    console.error("[social-orders GET]", e?.message || e);
    return NextResponse.json({ error: "주문서 조회에 실패했습니다." }, { status: 500 });
  }
}

// 주문서 삭제 (셀러 본인 것만, 선택/전체)
export async function DELETE(request: Request) {
  try {
    const session = await auth();
    if (!session?.user) {
      return NextResponse.json({ error: "로그인이 필요합니다." }, { status: 401 });
    }
    if ((session.user as any).role !== "SELLER") {
      return NextResponse.json({ error: "셀러만 삭제할 수 있습니다." }, { status: 403 });
    }
    { const __inf = await influencerApiBlock(session); if (__inf) return __inf; }

    const seller = await prisma.sellerProfile.findUnique({
      where: { userId: session.user.id as string },
      select: { id: true },
    });
    if (!seller) {
      return NextResponse.json({ error: "셀러 정보를 찾을 수 없습니다." }, { status: 403 });
    }

    const body = await request.json().catch(() => ({}));
    const ids: string[] = Array.isArray(body?.ids) ? body.ids.map(String) : [];
    if (ids.length === 0) {
      return NextResponse.json({ error: "삭제할 항목이 없습니다." }, { status: 400 });
    }

    // 삭제 대상을 먼저 읽어 둔다 — 지운 뒤에는 무엇을 되돌려야 할지 알 수 없다.
    const targets = await prisma.socialOrder.findMany({
      where: { id: { in: ids }, sellerId: seller.id },
      select: {
        id: true,
        quickProductItems: true,
        isWaiting: true,
        title: true,
        paymentStatus: true,
        pgTid: true,
      },
    });

    // 결제가 끝난 주문서는 삭제할 수 없다. 지우면 카드 승인은 PG 에 살아 있는데
    // 주문서·정산 기록만 사라진다 (2026-11 같은 제목 주문서 중 결제된 건이 지워진 사례).
    // 결제 건을 정리하려면 취소 요청을 거쳐야 한다.
    const paid = targets.filter((t) => t.paymentStatus === "PAID" || !!t.pgTid);
    if (paid.length > 0) {
      const names = paid.map((t) => t.title || t.id).slice(0, 3).join(", ");
      return NextResponse.json(
        {
          error:
            `결제 완료된 주문서는 삭제할 수 없습니다: ${names}` +
            (paid.length > 3 ? ` 외 ${paid.length - 3}건` : "") +
            "\n결제를 되돌리려면 취소 요청을 이용해 주세요.",
        },
        { status: 409 },
      );
    }

    // 반드시 이 셀러의 주문서만 삭제 (sellerId 조건으로 소유권 보장)
    // 재고 복원은 "실제로 이 요청이 지운 건" 에서만 한 번 일어나야 한다.
    // 그래서 건별 조건부 deleteMany 로 지우고 count===1 인 것만 되돌린다
    // (같은 주문서에 삭제가 두 번 들어와도 재고가 부풀지 않는다).
    const { count, restoredProductIds } = await transactionWithRetry(prisma, async (tx) => {
      let deleted = 0;
      const restored: string[] = [];
      for (const t of targets) {
        // 위에서 읽은 뒤 삭제 직전에 결제가 끝난 경우도 지우지 않는다.
        const deletable = {
          id: t.id,
          sellerId: seller.id,
          pgTid: null,
          OR: [{ paymentStatus: null }, { paymentStatus: { not: "PAID" } }],
        };
        // 아래 두 삭제 사이에 취소가 끼어들면 재고가 두 번 돌아온다. 주문서를 먼저 잠가 취소와 한 건씩 처리한다.
        await tx.$queryRaw`SELECT id FROM social_orders WHERE id = ${t.id} FOR UPDATE`;
        // 이미 취소한 주문서는 취소할 때 재고를 되돌렸다 — 지우기만 하고 재고는 다시 늘리지 않는다.
        const cancelled = await tx.socialOrder.deleteMany({
          where: { ...deletable, cancelStatus: CANCEL_STATUS.COMPLETED },
        });
        if (cancelled.count === 1) {
          deleted += 1;
          continue;
        }
        const res = await tx.socialOrder.deleteMany({ where: deletable });
        if (res.count !== 1) continue;
        deleted += 1;
        // 대기 주문서는 애초에 재고를 잡지 않았으므로 되돌릴 것이 없다.
        if (t.isWaiting) continue;
        const ops = toQuickStockOps(parseQuickProductItems(t.quickProductItems));
        if (ops.length > 0) restored.push(...(await releaseQuickStockInTx(tx, ops)));
      }
      return { count: deleted, restoredProductIds: restored };
    });

    // 재고가 다시 생겼으니 대기자에게 알린다 (실패해도 삭제는 이미 끝났다).
    await notifyWaitingBuyers(seller.id, restoredProductIds);

    return NextResponse.json({ success: true, count });
  } catch (e: any) {
    console.error("[social-orders DELETE]", e?.message || e);
    return NextResponse.json({ error: "주문서 삭제에 실패했습니다." }, { status: 500 });
  }
}
