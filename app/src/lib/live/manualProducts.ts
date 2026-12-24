import type { Prisma } from "@/generated/prisma";

/**
 * 샵 관리에서 "라이브 노출 상품"을 저장할 때 새 목록을 만든다.
 *  - 방송 전용 상품(말로 등록 등)은 그 화면에 나오지 않으므로 지금 자리에 그대로 둔다(방송 중 상품 번호 유지).
 *  - 나머지 자리는 셀러가 고른 순서대로 채우고, 새로 고른 상품은 맨 뒤에 붙인다.
 *  - 방송 전용 상품을 이 길로 새로 넣을 수는 없다.
 */
export async function mergeManualProducts(tx: Prisma.TransactionClient, current: string[], picked: string[]): Promise<string | null> {
  const all = Array.from(new Set([...current, ...picked]));
  const only = new Set(
    all.length ? (await tx.product.findMany({ where: { id: { in: all }, isLiveOnly: true }, select: { id: true } })).map((p) => p.id) : [],
  );
  const queue = Array.from(new Set(picked)).filter((id) => !only.has(id));
  const keep = new Set(queue);
  const next: string[] = [];
  for (const id of current) {
    if (only.has(id)) next.push(id);
    else if (keep.has(id)) next.push(queue.shift()!);
  }
  next.push(...queue);
  return next.length ? JSON.stringify(next) : null;
}
