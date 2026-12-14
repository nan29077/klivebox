import type { Prisma } from "@/generated/prisma";

// 같은 방송에서 상품 추가·번호 저장·소개 전환이 겹쳐도 순번과 소개 상품이 하나로 유지되게 한다.
export async function lockLiveProducts(tx: Prisma.TransactionClient, liveId: string, sellerId: string) {
  const [live] = await tx.$queryRaw<{ status: string }[]>`
    SELECT status FROM live_streams WHERE id = ${liveId} AND sellerId = ${sellerId} FOR UPDATE
  `;
  return live?.status;
}
