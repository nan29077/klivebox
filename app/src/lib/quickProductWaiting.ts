/**
 * 대기 주문서 알림 — 재고가 다시 생겼을 때 대기자에게 알린다.
 *
 * 흐름:
 *   재고 마감 → 구매자가 '대기 신청'(SocialOrder.isWaiting=true, 재고 미선점)
 *   → 누군가의 주문서가 취소·삭제되어 재고 복원
 *   → 그 상품을 대기 중인 구매자에게 알림
 *   → 구매자가 '주문 진행' → 그 시점에 재고 선점 (api/social-orders/[id]/claim-waiting)
 *
 * ★ 알림 채널을 한 곳으로 모아 둔 이유
 *   지금은 사이트 내 알림(Notification)만 보낸다. 카카오 알림톡은 추후 연동 예정이라,
 *   보내는 지점을 sendWaitingRestockNotice() 하나로 좁혀 두었다.
 *   나중에 알림톡을 붙일 때는 이 함수 안에 호출 한 줄만 추가하면 되고,
 *   호출부(취소·삭제 라우트)는 건드릴 필요가 없다.
 */
import { prisma } from "@/lib/prisma";
import { createNotification } from "@/lib/notifications";
import { parseQuickProductItems } from "@/lib/quickProduct";

/** 알림 한 건에 필요한 정보 */
export interface WaitingRestockNotice {
  /** 알림을 받을 구매자 User.id */
  buyerUserId: string;
  /** 재고가 생긴 상품명 (여러 개면 " / " 로 이어 붙인 문자열) */
  productLabel: string;
  shopName: string;
  /** 알림을 눌렀을 때 이동할 주소 */
  linkUrl: string;
}

/**
 * 대기자 한 명에게 "재고가 생겼다" 고 알린다.
 *
 * 실패해도 호출자(취소·삭제 처리) 흐름을 막지 않는다 — 알림이 안 갔다고
 * 이미 끝난 취소를 되돌릴 수는 없기 때문이다.
 *
 * TODO(알림톡): 카카오 알림톡 연동 시 이 함수 안에서 함께 발송한다.
 *   인앱 알림은 그대로 두고 아래에 sendWaitingRestockAlimtalk(notice) 한 줄만 추가하면 된다.
 */
export async function sendWaitingRestockNotice(notice: WaitingRestockNotice): Promise<void> {
  await createNotification({
    userId: notice.buyerUserId,
    title: "대기 중인 상품의 재고가 생겼어요",
    message: `대기 중인 [${notice.productLabel}] 재고가 생겼습니다. 주문을 진행하시겠습니까?`,
    type: "order",
    linkUrl: notice.linkUrl,
  });
}

/**
 * 재고가 복원된 상품들을 대기 중인 주문서를 찾아 각 구매자에게 알린다.
 *
 * @param sellerProfileId SocialOrder.sellerId (= SellerProfile.id)
 * @param restoredProductIds 실제로 재고가 늘어난 SellerQuickProduct.id 목록
 * @returns 보낸 알림 수
 *
 * 대상은 "아직 대기 중이고, 취소되지 않았으며, 결제도 끝나지 않은" 주문서로 한정한다.
 * 트랜잭션 밖에서 부른다 — 알림 발송이 취소 처리 트랜잭션을 붙잡고 있으면 안 된다.
 */
export async function notifyWaitingBuyers(
  sellerProfileId: string,
  restoredProductIds: string[],
): Promise<number> {
  const productIds = [...new Set(restoredProductIds.filter(Boolean))];
  if (productIds.length === 0) return 0;

  try {
    const [waiting, shop] = await Promise.all([
      prisma.socialOrder.findMany({
        where: {
          sellerId: sellerProfileId,
          isWaiting: true,
          // ★ NULL 함정 — 여기 때문에 재고가 복원돼도 알림이 한 건도 안 나갔다.
          //   전체취소를 한 적이 없는 주문서는 cancelStatus 가 비어 있는데(대기 주문서는 거의 전부),
          //   NOT 만 쓰면 SQL 이 NULL 을 참도 거짓도 아니라고 봐서 그 행들을 통째로 걸러 낸다.
          //   ※ paymentStatus 쪽은 이미 OR 로 NULL 을 챙기고 있었다. 같은 방식으로 맞춘다.
          //   ※ top-level OR 는 아래 결제상태 조건이 이미 쓰고 있으므로,
          //     여기서 또 OR 를 쓰면 서로 덮어쓴다. AND 배열로 감싼다.
          AND: [{ OR: [{ cancelStatus: null }, { NOT: { cancelStatus: "COMPLETED" } }] }],
          OR: [{ paymentStatus: null }, { NOT: { paymentStatus: "PAID" } }],
        },
        select: { id: true, buyerUserId: true, quickProductItems: true },
        orderBy: { waitingAt: "asc" },
        take: 500,
      }),
      prisma.sellerProfile.findUnique({
        where: { id: sellerProfileId },
        select: { shopName: true, slug: true },
      }),
    ]);
    if (waiting.length === 0) return 0;

    const wanted = new Set(productIds);
    // 셀러 샵의 '내 주문서' 페이지 — 여기에 [주문 진행] 버튼이 있다.
    // 슬러그가 없으면 마이페이지의 주문서 목록으로 보낸다(같은 화면을 쓴다).
    const linkUrl = shop?.slug ? `/shop/${shop.slug}/orders` : "/my/orders";
    const shopName = shop?.shopName ?? "";

    let sent = 0;
    for (const order of waiting) {
      if (!order.buyerUserId) continue;
      const items = parseQuickProductItems(order.quickProductItems);
      const hit = items.filter((it) => wanted.has(it.id));
      if (hit.length === 0) continue;

      await sendWaitingRestockNotice({
        buyerUserId: order.buyerUserId,
        productLabel: hit.map((it) => it.name).join(" / "),
        shopName,
        linkUrl,
      });
      sent += 1;
    }
    return sent;
  } catch (e) {
    console.error("[quickProductWaiting] 대기자 알림 실패:", e);
    return 0;
  }
}
