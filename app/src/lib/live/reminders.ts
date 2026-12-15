import type { Prisma } from "@/generated/prisma";

// 개별 신청은 앱에서만 별도로 동의할 수 있다. 알림톡은 항상 전체 수신 동의가 필요하다.
export function liveRecipients(liveStreamId: string, sellerIds: string[], kakao = false): Prisma.BuyerProfileWhereInput {
  return {
    ...(kakao ? { liveAlimtalkOptIn: true } : {}),
    OR: [
      { liveReminders: { some: { liveStreamId, enabled: true } } },
      {
        liveAlimtalkOptIn: true,
        follows: { some: { sellerId: { in: sellerIds } } },
        liveReminders: { none: { liveStreamId } },
      },
    ],
  };
}
