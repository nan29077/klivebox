"use client";

import { useCallback, useEffect, useState } from "react";
import type { BundlePlan } from "@/lib/quickProductShipping";
import type { PendingCheckout } from "@/lib/shippingBundle";

type Quote = BundlePlan & { otherAddress: boolean; discount: number };
type Result = { key: string; quote?: Quote; pending?: PendingCheckout; error?: string };

export function useShippingQuote(payload: string, goods: number, discount: number) {
  const [revision, setRevision] = useState(0);
  const retry = useCallback(() => setRevision(n => n + 1), []);
  const [result, setResult] = useState<Result>();
  // 이전 주소 응답은 effect가 정리되기 전의 렌더에서도 사용하지 않는다.
  const key = JSON.stringify([payload, goods, discount, revision]);
  const current = result?.key === key ? result : undefined;
  useEffect(() => {
    if (!payload) return;
    const controller = new AbortController();
    const timeout = window.setTimeout(() => {
      controller.abort();
      setResult({ key, error: "배송비 조회 시간이 초과됐어요." });
    }, 15000);
    const timer = window.setTimeout(async () => {
      try {
        const response = await fetch("/api/orders", {
          method: "POST", cache: "no-store", signal: controller.signal,
          headers: { "Content-Type": "application/json" }, body: payload,
        });
        const data = await response.json();
        if (controller.signal.aborted) return;
        if (data.code === "PENDING" && data.pending) {
          setResult({ key, pending: data.pending });
          return;
        }
        const quote: Quote = data.quote;
        if (!response.ok || !Number.isFinite(quote?.total)) throw new Error(data.error || "배송비를 확인하지 못했어요.");
        if (quote.productAmount !== goods || quote.discount !== discount) {
          throw new Error("상품 금액이나 쿠폰·할인이 변경됐어요. 새로 조회해 주세요.");
        }
        setResult({ key, quote });
      } catch (error) {
        if (!controller.signal.aborted) setResult({ key, error: error instanceof Error ? error.message : "배송비 조회 실패" });
      } finally {
        window.clearTimeout(timeout);
      }
    }, 220);
    return () => {
      window.clearTimeout(timeout);
      window.clearTimeout(timer);
      controller.abort();
    };
  }, [key, payload, goods, discount]);

  useEffect(() => {
    if (!current?.pending) return;
    const timer = window.setTimeout(retry, 8000);
    return () => window.clearTimeout(timer);
  }, [current, retry]);

  return { quote: current?.quote, pending: current?.pending, error: current?.error, retry };
}

// 응답 유실 후에도 같은 장바구니·배송지의 재전송에는 기존 키를 사용한다.
// 주소와 주문 내용은 스토리지에 남기지 않는다.
export async function checkoutAttempt(payload: string) {
  const bytes = crypto.getRandomValues(new Uint8Array(16));
  const hex = (buffer: Uint8Array) => Array.from(buffer, b => b.toString(16).padStart(2, "0")).join("");
  const digest = crypto.subtle && await crypto.subtle.digest("SHA-256", new TextEncoder().encode(payload));
  const key = "klb:checkout:" + (digest ? hex(new Uint8Array(digest)) : "active");
  let attempt = hex(bytes);
  try {
    attempt = sessionStorage.getItem(key) || attempt;
    sessionStorage.setItem(key, attempt);
  } catch {}
  return { attempt, clear() { try { sessionStorage.removeItem(key); } catch {} } };
}
