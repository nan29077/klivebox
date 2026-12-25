"use client";

import { useEffect, useState } from "react";
import type { Inventory } from "./purchaseStock";
import { CART_CHECKOUT_LIMIT } from "./cartLimits";

// 주문서의 배송지와 선택 상태를 유지한 채 화면에 있는 상품의 재고만 다시 읽는다.
export function usePurchaseStock(ids: string[], immediate = false) {
  const key = JSON.stringify([...new Set(ids)].sort());
  const [values, setValues] = useState<Map<string, Inventory>>(new Map());
  useEffect(() => {
    const keys: string[] = JSON.parse(key);
    setValues(new Map());
    if (!keys.length) return;
    let active: AbortController | undefined;
    async function refresh() {
      if (document.hidden || active) return;
      const controller = new AbortController();
      active = controller;
      const timeout = window.setTimeout(() => controller.abort(), 8000);
      try {
        const next = new Map<string, Inventory>();
        for (let i = 0; i < keys.length; i += CART_CHECKOUT_LIMIT) {
          const params = new URLSearchParams();
          for (const id of keys.slice(i, i + CART_CHECKOUT_LIMIT)) {
            params.append("id", id);
            next.set(id, { id, stock: 0, basePrice: 0, variants: [] });
          }
          const res = await fetch("/api/products/stock?" + params, { cache: "no-store", signal: controller.signal });
          if (!res.ok) return;
          const rows: Inventory[] = await res.json();
          for (const row of rows) next.set(row.id, row);
        }
        if (!controller.signal.aborted) setValues(next);
      } catch {
        /* 일시적인 연결 오류에는 직전 재고를 보이고 주문 API에서 재검사한다. */
      } finally {
        window.clearTimeout(timeout);
        active = undefined;
      }
    }
    if (immediate) void refresh();
    const timer = window.setInterval(refresh, 10000);
    window.addEventListener("focus", refresh);
    window.addEventListener("klb:stock", refresh);
    document.addEventListener("visibilitychange", refresh);
    return () => {
      active?.abort();
      window.clearInterval(timer);
      window.removeEventListener("focus", refresh);
      window.removeEventListener("klb:stock", refresh);
      document.removeEventListener("visibilitychange", refresh);
    };
  }, [key, immediate]);
  return values;
}
