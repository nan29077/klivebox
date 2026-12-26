"use client";

import { useCallback, useEffect, useRef, useState } from "react";
import { useSession } from "next-auth/react";

interface CartItem {
  liveStreamId?: string | null;
  id: string; productId: string; sellerId: string; quantity: number;
  product: { id: string; name: string; thumbnail: string | null; basePrice: number; stock:number };
  variant: { id: string; name: string; price: number; stock: number } | null;
  /** 방송에서 담은 상품의 방송 특가(지금 결제하면 적용되는 값) */
  livePrice?: number | null;
}

const changedKey = "klb:live-cart-changed";

// 다른 탭에는 변경 시각만 알린다. 실제 수량과 상품은 각 탭의 로그인 세션으로 다시 확인한다.
export function useLiveCart(open: boolean) {
  const user = useSession().data?.user?.id;
  const [state, setState] = useState<{ user: string; count: number; items?: CartItem[] } | null>(null);
  const [fetching, setFetching] = useState(false);
  const [expired, setExpired] = useState(false);
  const request = useRef<AbortController | null>(null);
  const fetchCart = useCallback(async (changed = false) => {
    if (changed) {
      try { localStorage.setItem(changedKey, String(Date.now())); } catch {}
    }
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
      const items: CartItem[] | undefined = data.items;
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
    const changed = (event: StorageEvent) => { if (event.key === changedKey) refresh(); };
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
  const current = state?.user === user ? state : null;
  return { fetchCart, cartCount: current?.count ?? 0, cartItems: current?.items ?? [],
    cartFetching: fetching, cartNeedLogin: !user || expired };
}
