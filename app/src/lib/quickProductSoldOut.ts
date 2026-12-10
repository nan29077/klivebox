/**
 * 주문서 제출 시 품절 상품을 어떻게 처리할지 정하는 규칙.
 *
 * 화면(ShopOrderForm)에서 바로 쓰지만 판정만 순수 함수로 떼어 둔다.
 * 돈과 재고가 걸린 갈림길이라 조용히 어긋나면 안 되고, 단독으로 시험할 수 있어야 한다.
 *
 * 경우가 셋뿐이다.
 *
 *   품절 없음   → 그대로 제출한다.
 *   전부 품절   → 뺄 것이 없다. "대기로 계속 주문하시겠습니까?" 를 묻는다.
 *                 (대기 주문서는 재고를 잡지 않고 접수만 되며, 재고가 생기면 알림이 간다)
 *   일부 품절   → "품절 상품을 제외하고 제출하시겠습니까?" 를 묻는다.
 *                 남는 상품만으로 정상 주문서를 만든다.
 *
 * 일부 품절인데 그 상품을 기다리고 싶다면, 취소하고 품절 상품만 남겨 다시 제출하면
 * '전부 품절' 이 되어 대기 신청이 된다. 팝업에도 그렇게 안내한다.
 * (앱 공용 팝업이 버튼 두 개까지만 지원해 선택지를 셋으로 늘리지 않았다)
 */

import { sumQuickProductItems, type QuickProductItem } from "@/lib/quickProduct";

export type SoldOutKind = "none" | "all" | "partial";

export interface SoldOutPlan {
  kind: SoldOutKind;
  /** 품절로 판정된 항목 */
  soldOut: QuickProductItem[];
  /** 품절을 뺀 나머지 (제외하고 제출할 때 이 목록으로 제출한다) */
  remain: QuickProductItem[];
  /** 나머지 종수 — 팝업에 "나머지 2종" 으로 보여준다 */
  remainKinds: number;
  /** 나머지 합계 금액 */
  remainTotal: number;
}

/**
 * 담은 항목과 '품절 여부 판단 함수' 를 받아 어느 갈림길인지 정한다.
 *
 * 품절 판단을 함수로 받는 이유 — 근거가 두 가지이기 때문이다.
 *   1) 화면이 들고 있는 재고 수량 (담을 때 이미 0)
 *   2) 제출 순간 서버가 알려준 부족 목록 (다른 구매자가 먼저 가져간 경우)
 * 둘을 합쳐 한 번에 판단해야 팝업이 두 번 뜨지 않는다.
 */
export function planSoldOut(
  items: QuickProductItem[],
  isSoldOutId: (id: string) => boolean,
): SoldOutPlan {
  const list = Array.isArray(items) ? items : [];
  const soldOut = list.filter((it) => isSoldOutId(it.id));
  const remain = list.filter((it) => !isSoldOutId(it.id));

  const kind: SoldOutKind =
    soldOut.length === 0 ? "none" : remain.length === 0 ? "all" : "partial";

  return {
    kind,
    soldOut,
    remain,
    remainKinds: remain.length,
    remainTotal: sumQuickProductItems(remain),
  };
}

/** 팝업에 넣을 상품명 — "A상품, B상품" */
export function soldOutNames(items: QuickProductItem[]): string {
  return (items ?? []).map((it) => it.name).filter(Boolean).join(", ");
}

/** 금액 표기 (팝업·화면 공용) */
export function wonText(n: number): string {
  return (Number(n) || 0).toLocaleString("ko-KR") + "원";
}

/**
 * 서버가 알려준 부족 목록에서 상품 id 만 뽑는다.
 * 옛 응답(productName 하나만 오는 형태)도 받아들여, 배포 시점이 어긋나도 동작한다.
 */
export function shortageIdsFrom(
  data: { products?: { id?: string; name?: string }[]; productName?: string } | null | undefined,
  items: QuickProductItem[],
): string[] {
  const ids = new Set<string>();
  for (const p of data?.products ?? []) {
    if (p?.id) ids.add(String(p.id));
  }
  if (ids.size === 0 && data?.productName) {
    // 이름만 온 경우 — 담은 항목에서 같은 이름을 찾아 id 로 바꾼다
    for (const it of items) {
      if (it.name === data.productName) ids.add(it.id);
    }
  }
  return [...ids];
}
