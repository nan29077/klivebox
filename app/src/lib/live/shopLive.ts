import "server-only";
import { prisma } from "@/lib/prisma";
import { transactionWithRetry } from "@/lib/txRetry";
import { createNotificationsForUsers } from "@/lib/notifications";
import { personalLiveBlock } from "@/lib/liveChannel";
import { hasActiveLease } from "@/lib/klive/active";
import { lockManualLive, readManualState, writeManualState } from "@/lib/live/manualLive";

/**
 * YouTube만 방송 시작(2026-12-24) — 방송 기록을 만들지 않고 셀러샵 "라이브 중 표시"를 켠다.
 * 팬에게는 앱 안 종 알림만 보낸다(알림톡은 보내지 않는다). 이미 시작했으면 그대로 두고 알림도 다시 보내지 않는다.
 */
export async function startShopLive(seller: { id: string; slug: string; shopName: string }, slotNo: number) {
  if (slotNo > 1) return { error: "YouTube만 하는 방송은 채널 샵을 쓰는 방송실 1에서 시작해 주세요.", status: 409 };
  const block = await personalLiveBlock(seller.id);
  if (block) return { error: block, status: 403 };
  const result = await transactionWithRetry(prisma, async (tx) => {
    const cur = await lockManualLive(tx, seller.id);
    if (!cur) return { error: "라이브 셀러 프로필이 없습니다.", status: 404 };
    const state = await readManualState(seller.id, tx);
    if (cur.on && state.startedAt) return { startedAt: state.startedAt, already: true };
    if (await tx.liveStream.findFirst({ where: { sellerId: seller.id, status: "LIVE" }, select: { id: true } })) {
      return { error: "진행 중인 방송이 있어요. 위에서 그 방송을 골라 등록해 주세요.", status: 409 };
    }
    if (await hasActiveLease(tx, seller.id)) return { error: "K-LIVE 앱이 송출 중이거나 준비 중입니다. 앱 연결을 먼저 확인해 주세요.", status: 409 };
    const startedAt = Date.now();
    await writeManualState(tx, seller.id, { startedAt, past: state.past });
    // 구매 알림 화면의 "이번 방송" 구매 목록도 새로 시작한다
    await tx.sellerProfile.update({ where: { id: seller.id }, data: { isManualLive: true, purchaseOverlayResetAt: new Date(startedAt) } });
    return { startedAt, already: false };
  });
  if ("startedAt" in result && !result.already) await notifyShopLive(seller, result.startedAt!);
  return result;
}

/** 라이브 알림을 켜 둔 팔로워에게 종 알림 한 번 */
async function notifyShopLive(seller: { id: string; slug: string; shopName: string }, startedAt: number) {
  try {
    const buyers = await prisma.buyerProfile.findMany({
      where: { liveAlimtalkOptIn: true, follows: { some: { sellerId: seller.id } } }, select: { userId: true },
    });
    await createNotificationsForUsers(buyers.map((b) => b.userId), {
      title: `${seller.shopName} 라이브 시작`,
      message: `${seller.shopName}님이 라이브를 시작했어요. 셀러샵에서 방송 상품을 바로 만나 보세요!`,
      type: "live_start",
      linkUrl: `/shop/${seller.slug}`,
      eventKey: `manual:${seller.id}:${startedAt}`,
    });
  } catch (e) {
    console.error("[shop-live] 종 알림 저장 실패", (e as Error)?.message || e);
  }
}
