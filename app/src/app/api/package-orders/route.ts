import { ORDER_BUSY_MESSAGE, isDbBusy, transactionWithRetry } from "@/lib/txRetry";
import { NextResponse } from "next/server";
import { auth } from "@/lib/auth";
import { prisma } from "@/lib/prisma";
import { PACKAGE_MAX_AMOUNT } from "@/lib/packageInput";

export const dynamic = "force-dynamic";

class PackageStockError extends Error {}

// 패키지 상품 주문 생성 (결제 전 주문 생성 단계)
export async function POST(request: Request) {
  const session = await auth();
  if (!session?.user) {
    return NextResponse.json({ error: "로그인이 필요합니다." }, { status: 401 });
  }

  const body = (await request.json().catch(() => null)) ?? {};
  const { packageId, quantity, buyerName, buyerPhone, buyerAddress, buyerMemo } = body;

  if (!packageId || !quantity) {
    return NextResponse.json({ error: "필수 정보가 누락됐습니다." }, { status: 400 });
  }
  // 2026-12-17 재점검: 수량은 1~999 정수만(음수·소수면 재고가 늘거나 발주 금액이 음수가 됐다)
  if (typeof packageId !== "string" || !Number.isInteger(quantity) || quantity < 1 || quantity > 999) {
    return NextResponse.json({ error: "수량은 1~999개로 선택해 주세요." }, { status: 400 });
  }

  if (![buyerName, buyerPhone, buyerAddress].every((v) => typeof v === "string" && v.trim())) {
    return NextResponse.json({ error: "받는 분, 연락처, 주소를 입력해 주세요." }, { status: 400 });
  }

  if (buyerName.length > 50 || buyerPhone.length > 30 || buyerAddress.length > 500 || (buyerMemo != null && (typeof buyerMemo !== "string" || buyerMemo.length > 190))) {
    return NextResponse.json({ error: "배송 정보가 너무 길어요. 짧게 줄여 주세요." }, { status: 400 });
  }
  if (!/^\d{9,15}$/.test(buyerPhone.replace(/[\s()+.-]/g, ""))) {
    return NextResponse.json({ error: "연락처를 확인해 주세요." }, { status: 400 });
  }

  const pkg = await prisma.packageProduct.findUnique({
    where: { id: packageId },
    include: {
      items: {
        include: {
          product: {
            select: {
              id: true,
              name: true,
              brand: { select: { id: true, userId: true } },
            },
          },
        },
      },
      creator: { select: { id: true } },
    },
  });

  if (!pkg) {
    return NextResponse.json({ error: "패키지 상품을 찾을 수 없습니다." }, { status: 404 });
  }

  if (pkg.status !== "APPROVED") {
    return NextResponse.json({ error: "승인된 패키지 상품만 구매할 수 있습니다." }, { status: 400 });
  }

  if (pkg.stock < quantity) {
    return NextResponse.json({ error: "재고가 부족합니다." }, { status: 400 });
  }

  if (Number(pkg.packagePrice) * quantity > PACKAGE_MAX_AMOUNT) {
    return NextResponse.json({ error: "한 번에 주문할 수 있는 금액을 넘었어요. 수량을 나눠 주문해 주세요." }, { status: 400 });
  }

  // 주문 생성 및 발주서 자동 생성 (트랜잭션)
  let result;
  try {
  result = await transactionWithRetry(prisma, async (tx) => {
    // 1. 재고 차감 — 주문을 먼저 만들면 동시 구매가 서로 같은 패키지를 붙잡고 꼬이므로 재고부터 잡는다.
    // 동시에 마지막 재고를 사도 음수가 되지 않게 조건부로 줄인다
    const taken = await tx.packageProduct.updateMany({
      where: { id: packageId, stock: { gte: quantity } },
      data: { stock: { decrement: quantity } },
    });
    if (taken.count !== 1) throw new PackageStockError();

    // 2. 패키지 주문 아이템 생성
    const orderItem = await tx.packageOrderItem.create({
      data: {
        orderId: `PKG-${Date.now()}`, // 임시 orderId (실결제 연동 시 교체)
        packageId,
        quantity,
        packagePrice: pkg.packagePrice,
        buyerName,
        buyerPhone,
        buyerAddress,
        buyerMemo,
        status: "PENDING",
      },
    });

    // 3. 발주서 생성: 각 구성 브랜드에 하나씩
    const purchaseOrderData: {
      packageOrderItemId: string;
      recipientId: string;
      recipientType: string;
      productId: string | null;
      productName: string | null;
      amount: number;
      status: string;
    }[] = [];

    for (const item of pkg.items) {
      if (item.product.brand?.userId) {
        purchaseOrderData.push({
          packageOrderItemId: orderItem.id,
          recipientId: item.product.brand.userId,
          recipientType: "BRAND",
          productId: item.product.id,
          productName: item.product.name,
          amount: Math.min(PACKAGE_MAX_AMOUNT, Number(item.unitPrice) * item.quantity * quantity), // 구성품이 2개씩 들어가면 그만큼
          status: "PENDING",
        });
      }
    }

    // 4. 패키지 등록자에게도 발주서 (CREATOR) — 패키지 판매가 전체
    purchaseOrderData.push({
      packageOrderItemId: orderItem.id,
      recipientId: pkg.creatorId,
      recipientType: "CREATOR",
      productId: null,
      productName: null,
      amount: Number(pkg.packagePrice) * quantity,
      status: "PENDING",
    });

    if (purchaseOrderData.length > 0) {
      await tx.packagePurchaseOrder.createMany({ data: purchaseOrderData });
    }

    return orderItem;
  });
  } catch (e) {
    if (e instanceof PackageStockError) return NextResponse.json({ error: "재고가 부족합니다." }, { status: 400 });
    if (isDbBusy(e)) return NextResponse.json({ error: ORDER_BUSY_MESSAGE, code: "BUSY" }, { status: 503 });
    throw e;
  }

  return NextResponse.json({
    orderItemId: result.id,
    packagePrice: Number(pkg.packagePrice),
    quantity,
    totalAmount: Number(pkg.packagePrice) * quantity,
  }, { status: 201 });
}
