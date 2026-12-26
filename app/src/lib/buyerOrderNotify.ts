/**
 * 주문서 진행 상황을 구매자에게 알리는 규칙.
 *
 * 셀러가 금액을 넣거나 입금을 확인해도 구매자는 마이페이지를 직접 열어보기
 * 전까지 알 수 없다. 그래서 셀러가 무언가 할 때마다 앱 알림을 보낸다.
 *
 * ★ 알림 보내는 곳을 이 파일 하나로 모아 둔다.
 *   나중에 셀러 주문서 페이지에 알림톡을 붙일 때 sendBuyerOrderNotice() 안에
 *   한 줄만 추가하면 앱 알림과 알림톡이 같이 나간다. 화면 코드는 손대지 않는다.
 *
 * ★ 알림 실패가 본래 작업(입금 확인·결제 등)을 망치면 안 된다.
 *   호출부는 반드시 실패를 삼킨다(아래 sendBuyerOrderNotice 가 처리).
 */

/** 알림 종류 */
export const BUYER_NOTICE = {
  /** 셀러가 금액을 확정했다 */
  AMOUNT_SET: "AMOUNT_SET",
  /** 셀러가 입금을 확인했다 (계좌이체) */
  DEPOSIT_CONFIRMED: "DEPOSIT_CONFIRMED",
  /** 카드 결제가 완료됐다 */
  PAID: "PAID",
  /** 배송 상태가 바뀌었다 */
  SHIPPING_CHANGED: "SHIPPING_CHANGED",
} as const;

export type BuyerNoticeKind = (typeof BUYER_NOTICE)[keyof typeof BUYER_NOTICE];

/** 알림 목록에서 구분에 쓰는 값 */
export const BUYER_NOTICE_TYPE = "shop_order";

export interface BuyerNoticeInput {
  kind: BuyerNoticeKind;
  /** 주문서를 받은 셀러샵 이름 */
  shopName?: string | null;
  /** 카드 결제 주문서인가 (계좌이체면 '입금' 이라고 부른다) */
  isCard: boolean;
  /** 확정 금액 */
  amount?: number | null;
  /** 배송 상태 라벨 (SHIPPING_CHANGED 일 때) */
  stageLabel?: string | null;
  /** 나눠 결제한 주문의 배송비 안내 (결제·입금 확인 때) */
  shippingNotice?: string | null;
}

export interface BuyerNotice {
  title: string;
  message: string;
  type: string;
}

const won = (n?: number | null) =>
  n != null && n > 0 ? `${Math.round(n).toLocaleString("ko-KR")}원` : "";

/**
 * 알림 문구를 만든다.
 *
 * 구매자가 알림만 보고도 "무엇을 해야 하는지" 알 수 있어야 한다.
 * 금액이 확정됐으면 얼마를 어디에 내야 하는지까지 담는다.
 */
export function buildBuyerNotice(input: BuyerNoticeInput): BuyerNotice {
  const shop = String(input.shopName ?? "").trim();
  const where = shop ? `${shop} ` : "";
  const money = won(input.amount);
  const base = { type: BUYER_NOTICE_TYPE };
  const shipping = input.shippingNotice ? `\n${input.shippingNotice}` : "";

  switch (input.kind) {
    case BUYER_NOTICE.AMOUNT_SET:
      return input.isCard
        ? {
            ...base,
            title: "결제 금액이 확정되었습니다",
            message: `${where}주문서${money ? ` · ${money}` : ""}\n결제하기를 눌러 결제를 진행해 주세요.`,
          }
        : {
            ...base,
            title: "입금 금액이 확정되었습니다",
            message: `${where}주문서${money ? ` · ${money}` : ""}\n입금 계좌를 확인하고 입금해 주세요.`,
          };

    case BUYER_NOTICE.DEPOSIT_CONFIRMED:
      return {
        ...base,
        title: "입금이 확인되었습니다",
        message: `${where}주문서${money ? ` · ${money}` : ""}\n셀러가 입금을 확인했습니다. 배송 준비가 시작됩니다.${shipping}`,
      };

    case BUYER_NOTICE.PAID:
      return {
        ...base,
        title: "결제가 완료되었습니다",
        message: `${where}주문서${money ? ` · ${money}` : ""}\n결제 내역은 마이페이지에서 확인하실 수 있습니다.${shipping}`,
      };

    case BUYER_NOTICE.SHIPPING_CHANGED:
    default: {
      const stage = String(input.stageLabel ?? "").trim() || "배송 상태가 변경되었습니다";
      return {
        ...base,
        title: `주문서가 '${stage}' 상태로 변경되었습니다`,
        message: `${where}주문서\n진행 상황을 마이페이지에서 확인하실 수 있습니다.`,
      };
    }
  }
}

/**
 * 알림을 누르면 열릴 주소.
 * 그 주문서가 있는 목록으로 보내고, 해당 카드를 눈에 띄게 표시한다.
 */
export function buyerOrderLink(orderId: string): string {
  return `/my/orders?tab=forms&focus=${encodeURIComponent(orderId)}`;
}

/**
 * 구매자에게 알림을 보낸다.
 *
 * prisma 를 인자로 받는다 — 이 파일이 DB 를 직접 붙들지 않아야
 * 문구 규칙(buildBuyerNotice)을 단독으로 테스트할 수 있다.
 *
 * 실패해도 절대 예외를 던지지 않는다. 알림이 안 갔다고 해서
 * 입금 확인이나 결제가 실패하면 훨씬 큰 문제가 된다.
 */
export async function sendBuyerOrderNotice(
  prisma: {
    notification: { create: (args: any) => Promise<any> };
    buyerProfile?: { findUnique: (args: { where: { userId: string }; select: { notifyOrder: true } }) => Promise<{ notifyOrder: boolean } | null> };
  },
  params: BuyerNoticeInput & { buyerUserId?: string | null; orderId: string },
): Promise<boolean> {
  const userId = String(params.buyerUserId ?? "").trim();
  if (!userId) return false; // 작성자 기록이 없는 옛 주문서

  try {
    const settings = await prisma.buyerProfile?.findUnique({ where: { userId }, select: { notifyOrder: true } });
    if (settings?.notifyOrder === false) return false;
    const notice = buildBuyerNotice(params);
    await prisma.notification.create({
      data: {
        userId,
        title: notice.title,
        message: notice.message,
        type: notice.type,
        linkUrl: buyerOrderLink(params.orderId),
      },
    });
    // 알림톡은 용도별 트리거(lib/alimtalkTriggers.ts)에서 보낸다.
    //   입금 확인 → notifyDepositConfirmedToBuyer() (confirm-payment 라우트에서 호출)
    return true;
  } catch (e) {
    // 알림 실패가 본래 작업을 망치면 안 된다 — 기록만 남기고 넘어간다.
    console.error("[buyer-notice]", (e as any)?.message || e);
    return false;
  }
}
