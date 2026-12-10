"use client";
// 폐쇄몰 장바구니 — 브라우저 저장(로그인 전에도 담을 수 있게). 가격은 담을 때가 아니라 서버에서 매번 다시 계산한다.
import { useCallback, useEffect, useState } from "react";

export type MallCartEntry = { productId: string; optionLabel: string | null; quantity: number };
const KEY = "klivebox-mall-cart-v1";
const EVENT = "klivebox-mall-cart";

function read(): MallCartEntry[] {
  try {
    const v = JSON.parse(localStorage.getItem(KEY) || "[]");
    return Array.isArray(v)
      ? v.filter((e) => e && typeof e.productId === "string").map((e) => ({ productId: e.productId, optionLabel: e.optionLabel ?? null, quantity: Math.max(1, Math.min(999, Number(e.quantity) || 1)) }))
      : [];
  } catch {
    return [];
  }
}
function write(items: MallCartEntry[]) {
  try {
    localStorage.setItem(KEY, JSON.stringify(items.slice(0, 50)));
  } catch {}
  window.dispatchEvent(new Event(EVENT));
}

// 구매 가능한 회원(로그인 + 코드 가입, 또는 셀러 본인)만 담을 수 있다. MallViewerProvider 가 값을 넣는다.
let cartAllowed = false;
export function setMallCartAllowed(v: boolean) {
  cartAllowed = v;
}
export const isMallCartAllowed = () => cartAllowed;

/** 담았으면 true, 구매할 수 없는 사람이면 담지 않고 false */
export function addToMallCart(entry: MallCartEntry): boolean {
  if (!cartAllowed) return false;
  const items = read();
  const found = items.find((i) => i.productId === entry.productId && i.optionLabel === entry.optionLabel);
  if (found) found.quantity = Math.min(999, found.quantity + entry.quantity);
  else items.unshift(entry);
  write(items);
  return true;
}

/** 바로 구매: 장바구니와 별개로 이번 주문만 담아 결제 화면으로 */
export function setMallBuyNow(entries: MallCartEntry[]): boolean {
  if (!cartAllowed) return false;
  try {
    sessionStorage.setItem(KEY + "-now", JSON.stringify(entries));
  } catch {}
  return true;
}
export function readMallBuyNow(): MallCartEntry[] | null {
  try {
    const v = JSON.parse(sessionStorage.getItem(KEY + "-now") || "null");
    return Array.isArray(v) && v.length ? v : null;
  } catch {
    return null;
  }
}
export function clearMallBuyNow() {
  try {
    sessionStorage.removeItem(KEY + "-now");
  } catch {}
}

export function useMallCart() {
  const [items, setItems] = useState<MallCartEntry[]>([]);
  const [ready, setReady] = useState(false);
  useEffect(() => {
    const sync = () => setItems(read());
    sync();
    setReady(true);
    window.addEventListener(EVENT, sync);
    window.addEventListener("storage", sync);
    return () => {
      window.removeEventListener(EVENT, sync);
      window.removeEventListener("storage", sync);
    };
  }, []);
  const update = useCallback((productId: string, optionLabel: string | null, quantity: number) => {
    write(read().map((i) => (i.productId === productId && i.optionLabel === optionLabel ? { ...i, quantity: Math.max(1, Math.min(999, quantity)) } : i)));
  }, []);
  const remove = useCallback((keys: { productId: string; optionLabel: string | null }[]) => {
    write(read().filter((i) => !keys.some((k) => k.productId === i.productId && k.optionLabel === i.optionLabel)));
  }, []);
  const count = items.reduce((s, i) => s + i.quantity, 0);
  return { items, ready, count, update, remove };
}
