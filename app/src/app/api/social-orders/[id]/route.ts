import { NextResponse } from "next/server";
import { roomAuth as auth } from "@/lib/live/hostRoom";
import { prisma } from "@/lib/prisma";
import {
  SHIPPING_STATUS_AWAITING,
  SHIPPING_STATUS_OPTIONS,
  buildOrderTitle,
  isAutoOnlyShippingStatus,
  normalizeOrderType,
  shippingStatusLabel,
} from "@/lib/shopOrderForm";
import { BUYER_NOTICE, sendBuyerOrderNotice } from "@/lib/buyerOrderNotify";
import { normalizeTracking } from "@/lib/courier";
import { notifyShopOrderShippingStartToBuyer } from "@/lib/alimtalkTriggers";

export const dynamic = "force-dynamic";

const SHIPPING_VALUES = SHIPPING_STATUS_OPTIONS.map((s) => String(s.value));

/**
 * 송장을 처음 넣을 때 자동으로 '배송중' 으로 올려도 되는 단계.
 * 이미 배송중·배송 완료면 그대로 둔다(셀러가 손댄 단계를 되돌리지 않는다).
 * 빈 값·결제 대기는 결제 가드를 통과한 뒤라 사실상 '결제 완료' 와 같다.
 */
const AUTO_SHIPPING_FROM: string[] = ["", SHIPPING_STATUS_AWAITING, "PAID", "PENDING", "PREPARING"];

/**
 * PATCH: 주문서 수정.
 *
 * 두 종류의 사람이 부른다.
 *   · 셀러  — 자기 샵 주문서의 배송 정보 / 금액 / 배송 상태 / 메모
 *   · 구매자 — 자기가 쓴 주문서의 '배송 정보만', 그것도 결제(입금 확인) 전까지만
 *
 * ★ 구매자가 금액이나 상태를 건드리면 정산이 어긋난다.
 *   아래에서 역할별로 손댈 수 있는 항목을 명확히 갈라 둔다.
 */
export async function PATCH(
  request: Request,
  { params }: { params: Promise<{ id: string }> | { id: string } }
) {
  try {
    const session = await auth();
    if (!session?.user) {
      return NextResponse.json({ error: "로그인이 필요합니다." }, { status: 401 });
    }
    const userId = session.user.id as string;
    const { id } = await Promise.resolve(params);

    const existing = await prisma.socialOrder.findUnique({
      where: { id },
      select: {
        id: true, sellerId: true, buyerUserId: true, name: true, snsNickname: true,
        createdAt: true, paymentStatus: true, status: true, cancelStatus: true,
        orderType: true, amount: true, shippingStatus: true,
        productAmount: true, shippingFee: true, shippingAdjust: true,
        deliveryTracking: true, shippedAt: true,
      },
    });
    if (!existing) {
      return NextResponse.json({ error: "주문서를 찾을 수 없습니다." }, { status: 404 });
    }

    // ── 누가 부르는지 판정 ──────────────────────────────────
    const seller =
      (session.user as any).role === "SELLER"
        ? await prisma.sellerProfile.findUnique({
            where: { userId },
            select: { id: true },
          })
        : null;
    const isSeller = Boolean(seller && seller.id === existing.sellerId);
    const isBuyer = Boolean(existing.buyerUserId && existing.buyerUserId === userId);

    if (!isSeller && !isBuyer) {
      return NextResponse.json(
        { error: "본인 주문서만 수정할 수 있습니다." },
        { status: 403 },
      );
    }

    const body = await request.json().catch(() => ({}));

    // ── 구매자는 배송 정보만, 그것도 결제 전까지만 ───────────
    if (!isSeller) {
      const allowed = ["name", "phone", "address"];
      const touched = Object.keys(body).filter((k) => body[k] !== undefined);
      const forbidden = touched.filter((k) => !allowed.includes(k));
      if (forbidden.length > 0) {
        return NextResponse.json(
          { error: "배송 정보(이름·연락처·배송지)만 수정하실 수 있습니다." },
          { status: 403 },
        );
      }
      if (existing.cancelStatus === "COMPLETED") {
        return NextResponse.json(
          { error: "취소된 주문서는 수정할 수 없습니다." },
          { status: 400 },
        );
      }
      if (existing.paymentStatus === "PAID" || existing.status === "CONFIRMED") {
        return NextResponse.json(
          {
            error:
              "결제(입금 확인)가 끝난 주문서의 배송지는 직접 바꿀 수 없습니다. 셀러에게 문의해 주세요.",
          },
          { status: 400 },
        );
      }
    }

    const data: Record<string, unknown> = {};

    // 배송 정보 수정 (주소 오기재·연락처 정정 대응)
    if (typeof body.name === "string" && body.name.trim()) data.name = body.name.trim().slice(0, 191);
    if (typeof body.phone === "string" && body.phone.trim()) data.phone = body.phone.trim().slice(0, 191);
    if (typeof body.address === "string" && body.address.trim()) data.address = body.address.trim().slice(0, 191);
    if (typeof body.depositorName === "string") {
      data.depositorName = body.depositorName.trim().slice(0, 191) || null;
    }
    if (typeof body.snsNickname === "string") {
      data.snsNickname = body.snsNickname.trim().slice(0, 100) || null;
    }

    // 금액 (셀러 입력)
    if (body.amount !== undefined) {
      // ★ 이미 결제·입금이 끝났거나 취소된 주문서의 금액은 바꿀 수 없다.
      //   정산에 잡힌 금액이 바뀌면 장부가 어긋난다.
      if (existing.cancelStatus === "COMPLETED") {
        return NextResponse.json(
          { error: "취소된 주문서의 금액은 변경할 수 없습니다." },
          { status: 400 },
        );
      }
      if (existing.paymentStatus === "PAID" || existing.status === "CONFIRMED") {
        return NextResponse.json(
          { error: "이미 입금·결제가 확인된 주문서의 금액은 변경할 수 없습니다." },
          { status: 400 },
        );
      }
      if (body.amount === null || body.amount === "") {
        data.amount = null;
        // 총액을 지우면 내역도 함께 지운다 — 총액 없이 배송비만 남으면 앞뒤가 안 맞는다.
        data.productAmount = null;
        data.shippingFee = null;
        data.shippingAdjust = null;
      } else {
        const amount = Math.round(Number(body.amount));
        if (!Number.isFinite(amount) || amount < 0) {
          return NextResponse.json({ error: "금액이 올바르지 않습니다." }, { status: 400 });
        }
        data.amount = amount;
        // ★ 총액을 셀러가 고치면 '상품금액 + 배송비 - 조정 = 총액' 이 깨진다.
        //   배송비와 조정액은 실제로 오간 돈이라 그대로 두고, 상품금액 쪽을 맞춘다.
        //   결과가 음수가 되면 0 으로 막는다.
        if (existing.shippingFee != null) {
          const fee = Number(existing.shippingFee) || 0;
          const adjust = Number(existing.shippingAdjust) || 0;
          data.productAmount = Math.max(0, amount - fee + adjust);
        } else if (existing.productAmount != null) {
          // 배송비 기록이 없는 주문서는 총액 전체가 상품금액이다.
          data.productAmount = amount;
        }
      }
    }

    // 셀러 메모(주문 내역) — 카드는 구매자 결제창에, 계좌 입금은 구매자 주문서(입금 안내)에 그대로 보인다.
    // 메모는 결제 링크 토큰과 무관하므로 이미 보낸 링크에 바로 반영된다.
    if (body.sellerMemo !== undefined) {
      const memo = String(body.sellerMemo ?? "").trim();
      data.sellerMemo = memo ? memo.slice(0, 300) : null;
    }

    // 배송 상태 (셀러 수동 변경)
    if (typeof body.shippingStatus === "string") {
      if (!SHIPPING_VALUES.includes(body.shippingStatus)) {
        return NextResponse.json({ error: "배송 상태 값이 올바르지 않습니다." }, { status: 400 });
      }
      // '결제 대기'·'결제 완료' 는 결과로만 정해진다 — 수동으로 바꿀 수 없다.
      // 이걸 허용하면 금액을 넣지 않은 주문서가 결제 완료로 표시되어 정산과 어긋난다.
      if (isAutoOnlyShippingStatus(body.shippingStatus)) {
        return NextResponse.json(
          { error: "결제 상태는 직접 바꿀 수 없습니다. 입금 확인 또는 카드 결제가 완료되면 자동으로 바뀝니다." },
          { status: 400 },
        );
      }
      // ★ 결제(입금) 전에는 배송 단계로 넘어갈 수 없다.
      //   화면에서도 막지만, 서버가 최종 판단을 해야 우회할 수 없다.
      if (existing.cancelStatus === "COMPLETED") {
        return NextResponse.json(
          { error: "취소된 주문서는 배송 상태를 바꿀 수 없습니다." },
          { status: 400 },
        );
      }
      if (existing.paymentStatus !== "PAID" && existing.status !== "CONFIRMED") {
        return NextResponse.json(
          { error: "입금 확인 또는 카드 결제가 완료되어야 배송 상태를 바꿀 수 있습니다." },
          { status: 400 },
        );
      }
      data.shippingStatus = body.shippingStatus;
    }

    // ── 택배사 · 운송장 번호 (셀러 입력) ─────────────────────
    //   · 구매자는 위 allowed 목록에 없어 여기까지 오지 못한다.
    //   · 취소건·미결제건은 배송 상태와 같은 규칙으로 거부한다.
    //   · 송장을 '처음' 넣으면 발송일(shippedAt)을 찍고, 아직 배송 전 단계면 '배송중' 으로 올린다.
    //     (송장을 고치거나 지울 때는 단계를 건드리지 않는다)
    let firstTracking = false;
    const hasCourier = body.deliveryCourier !== undefined;
    const hasTracking = body.deliveryTracking !== undefined;
    if (hasCourier || hasTracking) {
      if (existing.cancelStatus === "COMPLETED") {
        return NextResponse.json(
          { error: "취소된 주문서에는 송장을 입력할 수 없습니다." },
          { status: 400 },
        );
      }
      // 취소 요청 처리 중인 건 — 배송중 승격·발송 알림톡이 나간 뒤 취소되는 일을 막는다
      if (existing.cancelStatus === "REQUESTED") {
        return NextResponse.json(
          { error: "취소 요청을 처리 중인 주문서에는 송장을 입력할 수 없습니다." },
          { status: 400 },
        );
      }
      if (existing.paymentStatus !== "PAID" && existing.status !== "CONFIRMED") {
        return NextResponse.json(
          { error: "입금 확인 또는 카드 결제가 완료되어야 송장을 입력할 수 있습니다." },
          { status: 400 },
        );
      }
      if (hasCourier) {
        const courier = String(body.deliveryCourier ?? "").trim().slice(0, 50);
        data.deliveryCourier = courier || null;
      }
      if (hasTracking) {
        const raw = String(body.deliveryTracking ?? "").trim();
        if (!raw) {
          data.deliveryTracking = null;
        } else {
          const tracking = normalizeTracking(raw);
          if (!tracking) {
            return NextResponse.json(
              { error: "운송장 번호 형식을 확인해 주세요" },
              { status: 400 },
            );
          }
          data.deliveryTracking = tracking;
          // '처음' = 송장도 발송일도 없던 건. 송장을 지웠다 다시 넣은 건은 발송일·단계를 건드리지 않는다.
          // 발송일은 아래 update 이후 조건부(updateMany shippedAt=null)로 한 번만 찍는다 — 동시 저장 시 중복 발송 방지.
          if (!existing.deliveryTracking && !existing.shippedAt) {
            firstTracking = true;
            const current = String(data.shippingStatus ?? existing.shippingStatus ?? "").trim();
            if (AUTO_SHIPPING_FROM.includes(current)) data.shippingStatus = "SHIPPING";
          }
        }
      }
    }

    if (Object.keys(data).length === 0) {
      return NextResponse.json({ error: "변경할 내용이 없습니다." }, { status: 400 });
    }

    // 이름·닉네임이 바뀌면 제목도 함께 갱신한다 (작성 날짜는 유지).
    if (data.name !== undefined || data.snsNickname !== undefined) {
      data.title = buildOrderTitle({
        date: existing.createdAt,
        nickname: (data.snsNickname as string | null | undefined) ?? existing.snsNickname,
        name: (data.name as string | undefined) ?? existing.name,
      });
    }

    // 위에서 확인한 상태가 저장하는 순간에도 그대로일 때만 바꾼다.
    // (금액을 고치는 사이 구매자가 결제를 끝내면, 실제 결제액과 정산 금액이 달라질 수 있다)
    const notPaid = data.amount !== undefined || !isSeller;
    const notCancelled = notPaid || data.shippingStatus !== undefined || data.deliveryTracking !== undefined;
    const saved = await prisma.socialOrder.updateMany({
      where: {
        id,
        AND: [
          ...(notPaid ? [{ OR: [{ paymentStatus: null }, { paymentStatus: { not: "PAID" } }] }] : []),
          ...(notCancelled ? [{ OR: [{ cancelStatus: null }, { cancelStatus: { not: "COMPLETED" } }] }] : []),
        ],
      },
      data,
    });
    if (saved.count !== 1) {
      return NextResponse.json({ error: "방금 주문서 상태가 바뀌었어요. 새로고침한 뒤 다시 확인해 주세요." }, { status: 409 });
    }
    const updated = await prisma.socialOrder.findUniqueOrThrow({ where: { id } });
    // 송장 최초 입력 — 발송일을 '아직 없을 때만' 찍는다. 이 요청이 찍은 경우에만 알림톡 대상.
    let shippedAtClaimed = false;
    let shippedAtValue: Date | null = updated.shippedAt ?? null;
    if (firstTracking) {
      const now = new Date();
      const claimed = await prisma.socialOrder.updateMany({ where: { id, shippedAt: null }, data: { shippedAt: now } });
      if (claimed.count === 1) {
        shippedAtClaimed = true;
        shippedAtValue = now;
      }
    }

    // ── 구매자 알림 ───────────────────────────────────────
    // 셀러가 금액을 확정했거나 배송 상태를 바꾸면 구매자가 바로 알 수 있어야 한다.
    // (구매자 본인이 배송지를 고친 경우에는 알리지 않는다)
    if (isSeller) {
      const shop = await prisma.sellerProfile
        .findUnique({
          where: { id: existing.sellerId },
          select: { shopName: true, shippingAlimtalkEnabled: true },
        })
        .catch(() => null);
      const isCard = normalizeOrderType(existing.orderType) === "CARD";

      const amountChanged =
        data.amount !== undefined &&
        Number(data.amount ?? 0) > 0 &&
        Number(data.amount ?? 0) !== Number(existing.amount ?? 0);
      const shippingChanged =
        data.shippingStatus !== undefined && data.shippingStatus !== existing.shippingStatus;

      if (amountChanged) {
        await sendBuyerOrderNotice(prisma, {
          kind: BUYER_NOTICE.AMOUNT_SET,
          orderId: id,
          buyerUserId: existing.buyerUserId,
          shopName: shop?.shopName,
          isCard,
          amount: Number(data.amount),
        });
      } else if (shippingChanged) {
        await sendBuyerOrderNotice(prisma, {
          kind: BUYER_NOTICE.SHIPPING_CHANGED,
          orderId: id,
          buyerUserId: existing.buyerUserId,
          shopName: shop?.shopName,
          isCard,
          stageLabel: shippingStatusLabel(String(data.shippingStatus), isCard),
        });
      }

      // 배송 시작 알림톡 — 셀러가 스위치를 켜 둔 경우, 송장을 '처음' 넣은 한 번만 보낸다.
      // (송장을 고쳐도 다시 보내지 않는다 — 오타 정정마다 과금되면 안 된다)
      // 실패해도 송장 저장은 이미 끝났으므로 응답에는 영향을 주지 않는다.
      if (shippedAtClaimed && shop?.shippingAlimtalkEnabled === true) {
        try {
          await notifyShopOrderShippingStartToBuyer(id);
        } catch (e: any) {
          console.error("[social-orders PATCH] shipping alimtalk", e?.message || e);
        }
      }
    }

    return NextResponse.json({
      success: true,
      order: {
        id: updated.id,
        title: updated.title,
        name: updated.name,
        phone: updated.phone,
        address: updated.address,
        depositorName: updated.depositorName,
        snsNickname: updated.snsNickname,
        amount: updated.amount != null ? Number(updated.amount) : null,
        sellerMemo: updated.sellerMemo ?? null,
        orderType: normalizeOrderType(updated.orderType),
        // 과거 주문서 호환 - status="CONFIRMED" 만 남아있는 건도 입금완료로 본다
        paymentStatus:
          updated.paymentStatus === "PAID" || updated.status === "CONFIRMED"
            ? "PAID"
            : updated.paymentStatus || "PENDING",
        shippingStatus: updated.shippingStatus || SHIPPING_STATUS_AWAITING,
        deliveryCourier: updated.deliveryCourier ?? null,
        deliveryTracking: updated.deliveryTracking ?? null,
        shippedAt: shippedAtValue ? shippedAtValue.toISOString() : null,
      },
    });
  } catch (e: any) {
    console.error("[social-orders PATCH]", e?.message || e);
    return NextResponse.json({ error: "주문서 수정에 실패했습니다." }, { status: 500 });
  }
}
