"use client";

import { useCallback, useEffect, useRef, useState } from "react";
import { cartChangedKey, notifyCartChange, saveCartItem } from "@/lib/cartItemClient";
import { useSession } from "next-auth/react";

export interface LiveCartItem {
  liveStreamId?: string | null;
  session?:import("@/components/shared/CartGroups").CartSession|null;
  sellerName?:string|null;
  id: string; productId: string; sellerId: string; quantity: number;
  product: { id: string; name: string; thumbnail: string | null; basePrice: number; stock:number };
  variant: { id: string; name: string; price: number; stock: number } | null;
  /** 방송에서 담은 상품의 방송 특가(지금 결제하면 적용되는 값) */
  livePrice?: number | null;
}

// 함께 결제하는 회차의 수량만 합산한다. 재고는 주문 시 확보한다.
export function hasCartRoom(items: LiveCartItem[], row: LiveCartItem) {
  const count = items.reduce((sum, item) => sum + (
    item.sellerId===row.sellerId && item.liveStreamId===row.liveStreamId && item.productId === row.productId && item.variant?.id === row.variant?.id ? item.quantity : 0
  ), 0);
  return count < (row.variant?.stock ?? row.product.stock);
}

// 다른 탭에는 변경 시각만 알린다. 실제 수량과 상품은 각 탭의 로그인 세션으로 다시 확인한다.
export function useLiveCart(open: boolean) {
  const user = useSession().data?.user?.id;
  const [state, setState] = useState<{ user: string; count: number; items?: LiveCartItem[] } | null>(null);
  const [fetching, setFetching] = useState(false);
  const [cartItemLoading, setCartItemLoading] = useState<string | null>(null);
  const [expired, setExpired] = useState(false);
  const request = useRef<AbortController | null>(null);
  const fetchCart = useCallback(async (changed = false) => {
    if (changed) notifyCartChange();
    if (!user) return;
    request.current?.abort();
    const current = new AbortController();
    request.current = current;
    setFetching(open);
    try {
      const res = await fetch(open ? "/api/cart" : "/api/cart?count=1", {
        signal: current.signal, cache: "no-store",
      });
      const data = await res.json();
      if (current.signal.aborted) return;
      if (res.status === 401) { setState(null); setExpired(true); return; }
      if (!res.ok) return;
      setExpired(false);
      const items: LiveCartItem[] | undefined = data.items;
      const count = items?.reduce((total, item) => total + item.quantity, 0) ?? data.count ?? 0;
      setState({ user, count, items });
    } catch { /* 일시적 오류 시 현재 수량을 유지한다. */ }
    finally {
      if (request.current === current) { request.current = null; setFetching(false); }
    }
  }, [open, user]);

  useEffect(() => {
    if (!user) { setState(null); setExpired(false); setFetching(false); return; }
    void fetchCart();
    let timer: ReturnType<typeof setTimeout>;
    const refresh = () => {
      clearTimeout(timer);
      timer = setTimeout(() => { void fetchCart(); }, 100);
    };
    const changed = (event: StorageEvent) => { if (event.key === cartChangedKey) refresh(); };
    const visible = () => { if (!document.hidden) refresh(); };
    const poll = open ? window.setInterval(visible,10000) : undefined;
    window.addEventListener("storage", changed);
    window.addEventListener("pageshow", visible);
    window.addEventListener("focus", visible);
    document.addEventListener("visibilitychange", visible);
    return () => {
      window.clearInterval(poll);
      clearTimeout(timer);
      request.current?.abort();
      request.current = null;
      window.removeEventListener("storage", changed);
      window.removeEventListener("pageshow", visible);
      window.removeEventListener("focus", visible);
      document.removeEventListener("visibilitychange", visible);
    };
  }, [fetchCart, user]);
  async function changeCartItem(itemId: string, quantity: number | null, report: (message: string) => void) {
    if (cartItemLoading) return;
    setCartItemLoading(itemId);
    try {
      await saveCartItem(itemId, quantity);
      setState(prev => {
        if (!prev?.items || prev.user !== user) return prev;
        const items = quantity === null ? prev.items.filter(row => row.id !== itemId)
          : prev.items.map(row => row.id === itemId ? { ...row, quantity } : row);
        return { ...prev, items, count: items.reduce((sum, row) => sum + row.quantity, 0) };
      });
    } catch (error) {
      report(error instanceof Error ? error.message : "장바구니를 변경하지 못했어요.");
    } finally {
      setCartItemLoading(null);
      void fetchCart();
    }
  }
  const current = state?.user === user ? state : null;
  return { fetchCart, cartCount: current?.count ?? 0, cartItems: current?.items ?? [],
    changeCartItem, cartItemLoading, cartFetching: fetching && !current?.items, cartNeedLogin: !user || expired };
}
