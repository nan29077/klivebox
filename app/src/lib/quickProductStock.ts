/**
 * 간편 상품(SellerQuickProduct) 재고 선점 / 복원.
 *
 * 정책: **주문서 제출 시 선점 + 취소·삭제 시 복원**.
 *   정식 주문(lib/orderStock.ts)과 같은 원칙을 쓴다. 다른 점은 두 가지다.
 *     1) useStock=false 인 상품은 수량 제한 없이 팔린다 — 아예 건드리지 않는다.
 *     2) 재고가 마감된 상품은 '대기 주문서'(SocialOrder.isWaiting)로 남길 수 있고,
 *        대기 주문서는 선점하지 않는다. 복원될 때 대기자에게 알림이 나간다.
 *
 * 왜 "읽고 비교"로는 부족한가:
 *   재고를 SELECT 해서 비교만 하면, 두 구매자가 같은 마지막 1개를 동시에 통과한다.
 *   그래서 차감은 반드시 `where: { stock: { gte: 수량 } }` 조건부 UPDATE 로 하고,
 *   영향 행수가 1이 아니면 트랜잭션을 롤백시켜 주문서 자체를 만들지 않는다.
 *   (DB 가 행 잠금으로 직렬화해주므로 애플리케이션 레벨 락이 필요 없다)
 *
 * ★ 계좌입금 주문서와 카드결제 주문서는 재고를 나눠 갖지 않는다.
 *   SellerQuickProduct.orderType(ACCOUNT/CARD/ALL)은 '어느 주문서에 보이는가' 일 뿐이고,
 *   재고는 상품 행 하나에만 있다. 그래서 ALL 상품을 양쪽 주문서에서 동시에 주문해도
 *   같은 행을 조건부 UPDATE 하게 되어 별도의 동기화 장치 없이 정합성이 유지된다.
 */
import type { Prisma } from "@/generated/prisma";

/** 재고가 모자란 상품 한 줄 */
export interface QuickStockShortage {
  id: string;
  name: string;
}

/**
 * 재고 선점 실패(동시 주문으로 재고 소진) — 트랜잭션을 롤백시키고 409 로 응답한다.
 *
 * ★ 모자란 상품을 '전부' 담는다.
 *   예전에는 처음 걸린 하나만 알려줘서, 화면이 그 상품을 빼고 다시 제출하면
 *   다음 상품에서 또 걸리고, 팝업이 반복해서 떴다. 한 번에 다 알려주면
 *   구매자는 팝업을 한 번만 보면 된다.
 */
export class QuickStockShortageError extends Error {
  readonly shortages: QuickStockShortage[];

  constructor(shortages: QuickStockShortage[]) {
    const names = shortages.map((s) => s.name).join(", ");
    super(`${names} 상품의 재고가 부족합니다.`);
    this.name = "QuickStockShortageError";
    this.shortages = shortages;
  }

  /** (하위 호환) 예전 응답이 쓰던 단일 상품명 */
  get productName(): string {
    return this.shortages[0]?.name ?? "";
  }
}

/** 선점·복원 대상 한 줄. 주문서에 저장된 스냅샷에서 그대로 만들 수 있다. */
export interface QuickStockOp {
  /** SellerQuickProduct.id */
  id: string;
  /** 오류 문구에 그대로 쓰는 상품명 */
  name: string;
  quantity: number;
}

type Tx = Prisma.TransactionClient;

/** 스냅샷 항목에서 선점 대상만 추린다 (id 가 없거나 수량이 0 이하인 항목은 버린다). */
export function toQuickStockOps(
  items: { id: string; name: string; quantity: number }[],
): QuickStockOp[] {
  return items
    .filter((it) => it.id && it.quantity > 0)
    .map((it) => ({ id: it.id, name: it.name, quantity: it.quantity }));
}

/**
 * 트랜잭션 안에서 재고를 선점한다.
 * 한 건이라도 부족하면 QuickStockShortageError 를 던져 주문서 생성까지 통째로 롤백시킨다.
 *
 * useStock=false 인 상품은 조건에 걸리지 않아 count 가 0 이 되므로,
 * 재고를 쓰는 상품인지 먼저 확인한 뒤 부족 여부를 판단한다.
 */
export async function reserveQuickStockInTx(tx: Tx, ops: QuickStockOp[]): Promise<void> {
  const shortages: QuickStockShortage[] = [];

  // 고른 순서가 달라도 같은 순서로 재고를 잡아야 동시 주문이 서로 꼬이지 않는다.
  for (const op of [...ops].sort((a, b) => a.id.localeCompare(b.id))) {
    const updated = await tx.sellerQuickProduct.updateMany({
      where: { id: op.id, useStock: true, stock: { gte: op.quantity } },
      data: { stock: { decrement: op.quantity } },
    });
    if (updated.count === 1) continue;

    // 차감되지 않았다 — 재고를 쓰지 않는 상품이면 정상(무제한 판매), 그 외에는 부족이다.
    const row = await tx.sellerQuickProduct.findUnique({
      where: { id: op.id },
      select: { useStock: true },
    });
    // 상품이 그 사이 삭제됐어도 주문서는 스냅샷으로 남으므로 막지 않는다.
    if (!row || !row.useStock) continue;

    // 여기서 바로 던지지 않는다 — 나머지도 끝까지 확인해 모자란 것을 전부 모은다.
    // 이미 차감된 것들은 던지는 순간 트랜잭션이 롤백되므로 되돌릴 필요가 없다.
    shortages.push({ id: op.id, name: op.name });
  }

  if (shortages.length > 0) throw new QuickStockShortageError(shortages);
}

/**
 * 선점했던 재고를 되돌리고, 실제로 복원된 상품 id 를 돌려준다.
 * (돌려받은 id 로 대기자 알림을 보낸다 — lib/quickProductWaiting.ts)
 *
 * updateMany 를 쓰는 이유 — 그 사이 상품이 삭제됐어도 0건 처리되어 취소 자체는 성공해야 한다.
 *
 * ★ 이 함수는 멱등하지 않다. 반드시 "주문서를 취소·삭제하는 데 성공한 호출"에서만
 *   한 번 불러야 한다. 두 번 부르면 재고가 부풀려진다.
 *   (호출부는 cancelStatus 전이나 delete 를 조건부로 먼저 수행하고 count===1 일 때만 부른다)
 */
export async function releaseQuickStockInTx(tx: Tx, ops: QuickStockOp[]): Promise<string[]> {
  const restored: string[] = [];
  for (const op of ops) {
    const updated = await tx.sellerQuickProduct.updateMany({
      where: { id: op.id, useStock: true },
      data: { stock: { increment: op.quantity } },
    });
    if (updated.count === 1) restored.push(op.id);
  }
  return restored;
}
