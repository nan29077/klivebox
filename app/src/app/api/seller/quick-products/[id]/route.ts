import { NextResponse } from "next/server";
import { auth } from "@/lib/auth";
import { prisma } from "@/lib/prisma";
import {
  normalizeQuickOrderType,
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

/**
 * 이 간편 상품이 로그인한 셀러의 것인지 확인한다.
 * 소유권 검증 없이 id 만으로 수정·삭제되면 남의 상품을 건드릴 수 있다.
 */
async function requireOwnProduct(id: string) {
  const session = await auth();
  if (await influencerApiBlock(session)) return { error: NextResponse.json({ error: "셀러 승인 후 이용할 수 있어요." }, { status: 403 }) };
  if (!session?.user?.id) {
    return { error: NextResponse.json({ error: "로그인이 필요합니다." }, { status: 401 }) };
  }
  if ((session.user as any).role !== "SELLER") {
    return { error: NextResponse.json({ error: "셀러만 이용할 수 있습니다." }, { status: 403 }) };
  }
  const product = await prisma.sellerQuickProduct.findUnique({
    where: { id },
    select: { id: true, sellerId: true },
  });
  if (!product) {
    return { error: NextResponse.json({ error: "상품을 찾을 수 없습니다." }, { status: 404 }) };
  }
  if (product.sellerId !== session.user.id) {
    return { error: NextResponse.json({ error: "권한이 없습니다." }, { status: 403 }) };
  }
  return { product };
}

/** PATCH — 상품명·가격·재고·주문서 유형·공개 범위·정렬·사용 여부 수정 */
export async function PATCH(
  request: Request,
  { params }: { params: Promise<{ id: string }> | { id: string } },
) {
  try {
    const { id } = await Promise.resolve(params);
    const { error } = await requireOwnProduct(id);
    if (error) return error;

    const body = await request.json().catch(() => ({}));
    const data: Record<string, unknown> = {};

    if (body?.name !== undefined) {
      const name = String(body.name ?? "").trim().slice(0, 191);
      if (!name) return NextResponse.json({ error: "상품명을 입력해 주세요." }, { status: 400 });
      data.name = name;
    }
    if (body?.price !== undefined) {
      const price = Math.round(Number(body.price));
      if (!Number.isFinite(price) || price < 0 || price > 99999999) {
        return NextResponse.json({ error: "상품 가격을 올바르게 입력해 주세요." }, { status: 400 });
      }
      data.price = price;
    }
    // 재고 — 관리를 끄면(useStock=false) 수량은 그대로 두고 판매 제한만 풀린다.
    if (body?.useStock !== undefined) data.useStock = Boolean(body.useStock);
    if (body?.stock !== undefined) {
      const stock = Math.round(Number(body.stock));
      if (!Number.isFinite(stock) || stock < 0 || stock > 999999) {
        return NextResponse.json({ error: "재고 수량을 올바르게 입력해 주세요." }, { status: 400 });
      }
      data.stock = stock;
    }
    if (body?.orderType !== undefined) data.orderType = normalizeQuickOrderType(body.orderType);
    if (body?.isAllFans !== undefined) data.isAllFans = Boolean(body.isAllFans);
    if (body?.payEnabled !== undefined) data.payEnabled = Boolean(body.payEnabled);
    // ─── 배송비 · 1인 최대 구매수량 ───
    if (body?.shippingFee !== undefined) {
      const fee = cleanShippingFee(body.shippingFee);
      if (fee === null) {
        return NextResponse.json({ error: "배송비를 올바르게 입력해 주세요." }, { status: 400 });
      }
      data.shippingFee = fee;
    }
    if (body?.shipSeparately !== undefined) data.shipSeparately = Boolean(body.shipSeparately);
    if (body?.maxQty !== undefined) {
      const q = cleanMaxQty(body.maxQty);
      if (q === null) {
        return NextResponse.json(
          { error: "1인 최대 구매수량은 1 이상으로 입력해 주세요." },
          { status: 400 },
        );
      }
      data.maxQty = q;
    }
    if (body?.isActive !== undefined) data.isActive = Boolean(body.isActive);
    if (body?.sortOrder !== undefined) {
      const n = Math.round(Number(body.sortOrder));
      if (Number.isFinite(n) && n >= 0 && n < 10000) data.sortOrder = n;
    }
    // 옵션 — null 이면 삭제, 배열이면 검증 후 JSON 저장
    if (body?.options !== undefined) {
      if (body.options === null) {
        data.options = null;
      } else {
        // 이름·값 중복은 거절 — 주문 검증이 이름/라벨로 매칭하므로 중복이 있으면 옵션이 말없이 사라진다.
        const optionsError = validateQuickProductOptionsInput(body.options);
        if (optionsError) {
          return NextResponse.json({ error: optionsError }, { status: 400 });
        }
        const parsed = parseQuickProductOptions(body.options);
        data.options = parsed.length > 0 ? JSON.stringify(parsed) : null;
      }
    }

    if (Object.keys(data).length === 0) {
      return NextResponse.json({ error: "변경할 내용이 없습니다." }, { status: 400 });
    }

    const updated = await prisma.sellerQuickProduct.update({
      where: { id },
      data,
      include: {
        fans: {
          select: {
            buyerUserId: true,
            buyer: { select: { name: true, email: true, phone: true } },
          },
        },
      },
    });

    return NextResponse.json({
      success: true,
      product: {
        id: updated.id,
        name: updated.name,
        price: Number(updated.price),
        orderType: normalizeQuickOrderType(updated.orderType),
        isAllFans: updated.isAllFans,
        useStock: updated.useStock,
        stock: updated.stock,
        payEnabled: updated.payEnabled,
        shippingFee: Number(updated.shippingFee) || 0,
        shipSeparately: updated.shipSeparately === true,
        maxQty: updated.maxQty ?? DEFAULT_MAX_QTY,
        linkNo: updated.linkNo ?? null,
        sortOrder: updated.sortOrder,
        isActive: updated.isActive,
        options: parseQuickProductOptions(updated.options),
        fans: updated.fans.map((f) => ({
          userId: f.buyerUserId,
          name: f.buyer?.name ?? "(탈퇴 회원)",
          email: f.buyer?.email ?? null,
          phone: f.buyer?.phone ?? null,
        })),
        createdAt: updated.createdAt.toISOString(),
      },
    });
  } catch (e: any) {
    console.error("[seller/quick-products PATCH]", e?.message || e);
    return NextResponse.json({ error: "간편 상품 수정에 실패했습니다." }, { status: 500 });
  }
}

/** DELETE — 상품 삭제 (지정 구매자 목록은 FK Cascade 로 함께 지워진다) */
export async function DELETE(
  _request: Request,
  { params }: { params: Promise<{ id: string }> | { id: string } },
) {
  try {
    const { id } = await Promise.resolve(params);
    const { error } = await requireOwnProduct(id);
    if (error) return error;

    // 이미 제출된 주문서에는 선택 당시의 스냅샷이 남으므로 과거 기록은 영향받지 않는다.
    await prisma.sellerQuickProduct.deleteMany({ where: { id } });
    return NextResponse.json({ success: true });
  } catch (e: any) {
    console.error("[seller/quick-products DELETE]", e?.message || e);
    return NextResponse.json({ error: "간편 상품 삭제에 실패했습니다." }, { status: 500 });
  }
}
