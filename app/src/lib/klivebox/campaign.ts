import type { Prisma } from "@/generated/prisma";

export class CampaignInputError extends Error {}
export function readCampaign(channel: unknown, limit: unknown, endsAt: unknown, startsAt?: unknown) {
  if (channel == null || channel === "LIVE") return { saleChannel: "LIVE", groupLimit: null, groupStartsAt: null, groupEndsAt: null, allowLiveCommerce: true };
  if (channel !== "GROUP") throw new CampaignInputError("판매 채널을 선택해 주세요.");
  const quantity = Number(limit);
  const end = new Date(String(endsAt || ""));
  const start = startsAt == null || startsAt === "" ? null : startsAt instanceof Date ? startsAt : new Date(String(startsAt));
  if (!Number.isSafeInteger(quantity) || quantity < 1 || quantity > 10000000) throw new CampaignInputError("공동구매 총수량은 1개에서 1,000만 개까지 입력할 수 있습니다.");
  if (!Number.isFinite(end.getTime())) throw new CampaignInputError("공동구매 마감 일시를 입력해 주세요.");
  if (start && (!Number.isFinite(start.getTime()) || start >= end)) throw new CampaignInputError("시작 일시는 마감 일시보다 앞서야 합니다.");
  return { saleChannel: "GROUP", groupLimit: quantity, groupStartsAt: start, groupEndsAt: end, allowLiveCommerce: false };
}
export const groupSource = { saleChannel: "GROUP", sellerId: null, middleAdminId: null, isActive: true, isApproved: true } as const;
export const offerFields = { id: true, groupLimit: true, groupReserved: true, groupStartsAt: true, groupEndsAt: true } as const;
type Db = Pick<Prisma.TransactionClient, "product">;
export function eligibleOffers(db: Db, ids?: string[]) {
  return db.product.findMany({ where: { ...groupSource, ...(ids ? { id: { in: ids } } : {}) }, select: offerFields });
}
export const remaining = (offer: { groupLimit: number | null; groupReserved: number }) => Math.max(0, (offer.groupLimit || 0) - offer.groupReserved);
