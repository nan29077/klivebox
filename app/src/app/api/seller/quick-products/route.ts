import { NextResponse } from "next/server";
import { auth } from "@/lib/auth";
import { prisma } from "@/lib/prisma";
import {
  QUICK_ITEM_MAX_LINES,
  normalizeProductInputMode,
  normalizeQuickOrderType,
  quickProductMatchesOrderType,
  parseQuickProductOptions,
  validateQuickProductOptionsInput,
} from "@/lib/quickProduct";
import {
  cleanShippingFee,
  cleanMaxQty,
  DEFAULT_MAX_QTY,
} from "@/lib/quickProductShipping";
import { influencerApiBlock } from "@/lib/influencerApiGuard";

export const dynamic = "force-dynamic";

/** 셀러 본인 확인 — 간편 상품은 SellerProfile.userId 를 sellerId 로 쓴다. */
async function requireSeller() {
  const session = await auth();
  if (await influencerApiBlock(session)) return { error: NextResponse.json({ error: "셀러 승인 후 이용할 수 있어요." }, { status: 403 }) };
  if (!session?.user?.id) {
    return { error: NextResponse.json({ error: "로그인이 필요합니다." }, { status: 401 }) };
  }
  if ((session.user as any).role !== "SELLER") {
    return { error: NextResponse.json({ error: "셀러만 이용할 수 있습니다." }, { status: 403 }) };
  }
  const profile = await prisma.sellerProfile.findUnique({
    where: { userId: session.user.id as string },
    select: {
      id: true,
      userId: true,
      productInputMode: true,
      freeShippingThreshold: true,
    },
  });
  if (!profile) {
    return { error: NextResponse.json({ error: "셀러 정보를 찾을 수 없습니다." }, { status: 404 }) };
  }
  return { profile };
}

function cleanName(v: unknown): string {
  return String(v ?? "").trim().slice(0, 191);
}

/** 가격 — 원 단위 정수만. 음수·문자·소수점은 걸러낸다. */
function cleanPrice(v: unknown): number | null {
  const n = Math.round(Number(v));
  if (!Number.isFinite(n) || n < 0 || n > 99_999_999) return null;
  return n;
}

/** 재고 수량 — 0 이상 정수만. 음수·문자·소수점은 걸러낸다. */
function cleanStock(v: unknown): number | null {
  const n = Math.round(Number(v));
  if (!Number.isFinite(n) || n < 0 || n > 999_999) return null;
  return n;
}

/** 지정 구매자 목록 — 실제 존재하는 사용자만 남긴다(잘못된 id 로 FK 오류가 나지 않게). */
async function sanitizeBuyerIds(raw: unknown): Promise<string[]> {
  const ids = Array.isArray(raw)
    ? [...new Set(raw.map((v) => String(v ?? "").trim()).filter(Boolean))].slice(0, 500)
    : [];
  if (ids.length === 0) return [];
  const users = await prisma.user.findMany({ where: { id: { in: ids } }, select: { id: true } });
  return users.map((u) => u.id);
}

/** 다음 구매링크 번호 — 이 셀러의 가장 큰 번호 + 1 (없으면 1) */
async function nextLinkNo(sellerUserId: string): Promise<number> {
  const agg = await prisma.sellerQuickProduct.aggregate({
    where: { sellerId: sellerUserId },
    _max: { linkNo: true },
  });
  return (agg._max.linkNo ?? 0) + 1;
}

/**
 * GET
 *  - ?sellerId={SellerProfile.id} : 구매자 주문서용. 로그인한 구매자에게 공개된 상품만 내려준다.
 *      (전체 공개 상품 + 본인이 지정된 상품). orderType 을 주면 해당 주문서용만 걸러 준다.
 *  - 파라미터 없음 : 로그인한 셀러 본인의 관리 목록 (지정 구매자 포함)
 */
export async function GET(request: Request) {
  try {
    const { searchParams } = new URL(request.url);
    const shopSellerId = (searchParams.get("sellerId") || "").trim();

    // ── 구매자(주문서) 경로 ────────────────────────────────────────
    if (shopSellerId) {
      const seller = await prisma.sellerProfile.findUnique({
        where: { id: shopSellerId },
        select: { userId: true, productInputMode: true, freeShippingThreshold: true },
      });
      if (!seller) {
        return NextResponse.json({ error: "셀러 정보를 찾을 수 없습니다." }, { status: 404 });
      }

      // 평생번호 구매링크(/o/{셀러}/3)로 들어온 주문서는 셀러의 상품등록방식과 무관하게
      // 간편 상품을 담아야 한다 — 링크 자체가 "이 상품을 사겠다" 는 뜻이기 때문이다.
      const viaMoLink = searchParams.get("via") === "mo";
      const mode = viaMoLink ? "QUICK" : normalizeProductInputMode(seller.productInputMode);
      // QUICK 이 아닌 셀러에게는 상품을 내려줄 이유가 없다.
      if (mode !== "QUICK") {
        return NextResponse.json({ mode, products: [] });
      }

      // ★ 세션 확인이 실패해도 상품 목록은 내려가야 한다.
      //   auth() 는 상황에 따라 그 자리에서 예외를 던지는데, 예전에는 그것이
      //   그대로 500 이 되어 버렸다. 그런데 이 분기를 타는 건 '간편 상품' 셀러뿐이라
      //   (미입력·직접입력 셀러는 위에서 이미 응답한다) 간편 상품으로 바꾼 셀러만
      //   주문서가 통째로 실패했고, 구매자 화면은 그 실패를 '직접 입력' 으로
      //   조용히 바꿔 보여줘서 "설정이 안 먹는다" 처럼 보였다.
      //   세션을 못 읽으면 비로그인으로 보고 전체 공개 상품만 내려준다.
      let viewerId: string | null = null;
      try {
        const session = await auth();
        viewerId = (session?.user?.id as string | undefined) ?? null;
      } catch {
        viewerId = null;
      }
      const orderTypeParam = searchParams.get("orderType");

      const rows = await prisma.sellerQuickProduct.findMany({
        where: {
          sellerId: seller.userId,
          isActive: true,
          // 전체 공개 + (로그인했다면) 나에게 지정된 상품
          OR: viewerId
            ? [{ isAllFans: true }, { fans: { some: { buyerUserId: viewerId } } }]
            : [{ isAllFans: true }],
        },
        orderBy: [{ sortOrder: "asc" }, { createdAt: "asc" }],
        select: {
          id: true,
          name: true,
          price: true,
          orderType: true,
          useStock: true,
          stock: true,
          payEnabled: true,
          shippingFee: true,
          shipSeparately: true,
          maxQty: true,
          linkNo: true,
          options: true,
        },
      });

      const products = rows
        .filter((r) => !orderTypeParam || quickProductMatchesOrderType(r.orderType, orderTypeParam))
        .map((r) => ({
          id: r.id,
          name: r.name,
          price: Number(r.price),
          orderType: normalizeQuickOrderType(r.orderType),
          // 재고를 쓰지 않는 상품은 수량 제한 없이 팔린다 — 화면에서 품절로 보이면 안 된다.
          useStock: r.useStock,
          stock: r.useStock ? r.stock : null,
          payEnabled: r.payEnabled,
          // 배송비·수량 상한 — 구매자 화면이 합계를 그대로 계산할 수 있어야 한다.
          shippingFee: Number(r.shippingFee) || 0,
          shipSeparately: r.shipSeparately === true,
          maxQty: r.maxQty ?? DEFAULT_MAX_QTY,
          // 구매링크 번호 — 링크로 들어온 주문서가 미리 담을 상품을 찾는 데 쓴다
          linkNo: r.linkNo ?? null,
          options: parseQuickProductOptions(r.options),
        }));

      // 조건부 무료배송 기준액도 함께 — 화면에서 "얼마 더 담으면 무료" 안내에 쓴다.
      return NextResponse.json({
        mode,
        products,
        freeShippingThreshold: seller.freeShippingThreshold ?? null,
      });
    }

    // ── 셀러(관리) 경로 ───────────────────────────────────────────
    const { profile, error } = await requireSeller();
    if (error) return error;

    const rows = await prisma.sellerQuickProduct.findMany({
      where: { sellerId: profile!.userId },
      orderBy: [{ sortOrder: "asc" }, { createdAt: "asc" }],
      include: {
        fans: {
          select: {
            buyerUserId: true,
            buyer: { select: { id: true, name: true, email: true, phone: true } },
          },
        },
      },
    });

    return NextResponse.json({
      mode: normalizeProductInputMode(profile!.productInputMode),
      products: rows.map((r) => ({
        id: r.id,
        name: r.name,
        price: Number(r.price),
        orderType: normalizeQuickOrderType(r.orderType),
        isAllFans: r.isAllFans,
        useStock: r.useStock,
        stock: r.stock,
        payEnabled: r.payEnabled,
        shippingFee: Number(r.shippingFee) || 0,
        shipSeparately: r.shipSeparately === true,
        maxQty: r.maxQty ?? DEFAULT_MAX_QTY,
        linkNo: r.linkNo ?? null,
        sortOrder: r.sortOrder,
        isActive: r.isActive,
        options: parseQuickProductOptions(r.options),
        fans: r.fans.map((f) => ({
          userId: f.buyerUserId,
          name: f.buyer?.name ?? "(탈퇴 회원)",
          email: f.buyer?.email ?? null,
          phone: f.buyer?.phone ?? null,
        })),
        createdAt: r.createdAt.toISOString(),
      })),
    });
  } catch (e: any) {
    console.error("[seller/quick-products GET]", e?.message || e);
    return NextResponse.json({ error: "간편 상품 조회에 실패했습니다." }, { status: 500 });
  }
}

/** POST — 간편 상품 등록 */
export async function POST(request: Request) {
  try {
    const { profile, error } = await requireSeller();
    if (error) return error;

    const body = await request.json().catch(() => ({}));
    const name = cleanName(body?.name);
    if (!name) {
      return NextResponse.json({ error: "상품명을 입력해 주세요." }, { status: 400 });
    }
    const price = cleanPrice(body?.price);
    if (price === null) {
      return NextResponse.json({ error: "상품 가격을 올바르게 입력해 주세요." }, { status: 400 });
    }

    const count = await prisma.sellerQuickProduct.count({ where: { sellerId: profile!.userId } });
    if (count >= QUICK_ITEM_MAX_LINES) {
      return NextResponse.json(
        { error: `간편 상품은 최대 ${QUICK_ITEM_MAX_LINES}개까지 등록할 수 있습니다.` },
        { status: 400 },
      );
    }

    // 재고 관리를 켠 경우에만 수량을 본다 (끄면 수량 제한 없이 판매).
    const useStock = body?.useStock === true;
    const stock = useStock ? cleanStock(body?.stock) : 0;
    if (stock === null) {
      return NextResponse.json({ error: "재고 수량을 올바르게 입력해 주세요." }, { status: 400 });
    }

    // 전체 팬 공개가 아니면 지정 구매자를 함께 저장한다.
    const isAllFans = body?.isAllFans !== false;
    const buyerIds = isAllFans ? [] : await sanitizeBuyerIds(body?.buyerUserIds);

    // 결제창 연동 — 켜면 이 상품이 담긴 카드 주문서에 즉시 결제 버튼이 붙는다.
    const payEnabled = body?.payEnabled === true;

    // 배송비 — 보내지 않으면 0(배송비 없음). 값이 이상하면 저장하지 않고 알려 준다.
    const shippingFee = body?.shippingFee === undefined ? 0 : cleanShippingFee(body?.shippingFee);
    if (shippingFee === null) {
      return NextResponse.json({ error: "배송비를 올바르게 입력해 주세요." }, { status: 400 });
    }
    // 단독 배송 — 다른 상품과 배송비가 합쳐지지 않고 조건부 무료에서도 빠진다.
    const shipSeparately = body?.shipSeparately === true;
    // 1인 최대 구매수량 — 보내지 않으면 1
    const maxQty = body?.maxQty === undefined ? DEFAULT_MAX_QTY : cleanMaxQty(body?.maxQty);
    if (maxQty === null) {
      return NextResponse.json(
        { error: "1인 최대 구매수량은 1 이상으로 입력해 주세요." },
        { status: 400 },
      );
    }

    // 옵션 — 이름·값 중복은 거절(주문 검증이 이름/라벨로 매칭하므로), 형식이 맞는 항목만 저장 (없으면 null)
    const optionsError = validateQuickProductOptionsInput(body?.options);
    if (optionsError) {
      return NextResponse.json({ error: optionsError }, { status: 400 });
    }
    const optionsParsed = parseQuickProductOptions(body?.options);
    const optionsJson = optionsParsed.length > 0 ? JSON.stringify(optionsParsed) : null;

    // 구매링크 번호 — 이 셀러의 가장 큰 번호 다음. 삭제된 번호는 다시 쓰지 않는다
    // (방송에서 "3번" 이라고 이미 말했는데 다른 상품이 3번이 되면 안 된다).
    // 같은 셀러가 동시에 두 개를 등록해 번호가 겹치면(유니크 위반) 한 번 더 시도한다.
    const createData = {
      sellerId: profile!.userId,
      name,
      price,
      orderType: normalizeQuickOrderType(body?.orderType),
      isAllFans,
      useStock,
      stock,
      payEnabled,
      shippingFee,
      shipSeparately,
      maxQty,
      sortOrder: count,
      isActive: true,
      options: optionsJson,
      ...(buyerIds.length
        ? { fans: { create: buyerIds.map((buyerUserId) => ({ buyerUserId })) } }
        : {}),
    };
    const createInclude = {
      fans: {
        select: {
          buyerUserId: true,
          buyer: { select: { name: true, email: true, phone: true } },
        },
      },
    };
    let created;
    for (let attempt = 0; ; attempt++) {
      const linkNo = await nextLinkNo(profile!.userId);
      try {
        created = await prisma.sellerQuickProduct.create({
          data: { ...createData, linkNo },
          include: createInclude,
        });
        break;
      } catch (e: any) {
        if (e?.code === "P2002" && attempt < 2) continue;
        throw e;
      }
    }

    return NextResponse.json(
      {
        success: true,
        product: {
          id: created.id,
          name: created.name,
          price: Number(created.price),
          orderType: normalizeQuickOrderType(created.orderType),
          isAllFans: created.isAllFans,
          useStock: created.useStock,
          stock: created.stock,
          payEnabled: created.payEnabled,
          shippingFee: Number(created.shippingFee) || 0,
          shipSeparately: created.shipSeparately === true,
          maxQty: created.maxQty ?? DEFAULT_MAX_QTY,
          linkNo: created.linkNo ?? null,
          sortOrder: created.sortOrder,
          isActive: created.isActive,
          options: parseQuickProductOptions(created.options),
          fans: created.fans.map((f) => ({
            userId: f.buyerUserId,
            name: f.buyer?.name ?? "(탈퇴 회원)",
            email: f.buyer?.email ?? null,
            phone: f.buyer?.phone ?? null,
          })),
          createdAt: created.createdAt.toISOString(),
        },
      },
      { status: 201 },
    );
  } catch (e: any) {
    console.error("[seller/quick-products POST]", e?.message || e);
    return NextResponse.json({ error: "간편 상품 등록에 실패했습니다." }, { status: 500 });
  }
}
