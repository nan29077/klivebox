import type { Prisma } from "@/generated/prisma";
import { parseJsonArray } from "@/lib/utils";

export const historyKey = (liveId: string) => "live.productHistory." + liveId;

async function history(tx: Prisma.TransactionClient, liveId: string) {
  const row = await tx.setting.findUnique({ where: { key: historyKey(liveId) } });
  return parseJsonArray(row?.value);
}

// lockLiveProducts로 회차를 잠근 트랜잭션에서 소개 전환·해제 직전에 호출한다.
// 현재 상품은 isActive에 이미 저장되므로 방송 시작 시 자동 노출된 상품도 처음 내려갈 때 기록된다.
export async function rememberFeatured(tx: Prisma.TransactionClient, liveId: string, hidingId?: string) {
  const current = await tx.liveStreamProduct.findFirst({
    where: { liveStreamId: liveId, isActive: true, isVisible: true },
    orderBy: { sortOrder: "asc" },
    select: { productId: true },
  });
  if (!current || (hidingId !== undefined && current.productId !== hidingId)) return;

  const ids = await history(tx, liveId);
  if (ids[0] === current.productId) return;
  const key = historyKey(liveId);
  const value = JSON.stringify([current.productId, ...ids.filter(id => id !== current.productId)]);
  await tx.setting.upsert({ where: { key }, create: { key, value }, update: { value } });
}

// 비공개 상품 ID와 그 순서는 내려보내지 않는다.
export async function pastProductRanks(tx: Prisma.TransactionClient, liveId: string, visibleIds: string[]) {
  const visible = new Set(visibleIds);
  const ids = await history(tx, liveId);
  return new Map(ids.filter(id => visible.has(id)).map((id, index) => [id, index]));
}
