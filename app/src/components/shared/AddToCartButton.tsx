"use client";

import { useState } from "react";
import { useRouter } from "next/navigation";
import { useSession } from "next-auth/react";
import { liveCartQuestion } from "@/lib/live/cartQuestion";
import { useAppDialog } from "@/components/shared/AppDialog";

interface AddToCartButtonProps {
  productId: string;
  liveSelection?: { name: string; option?: string };
  quantity?: number;
  variantId?: string | null;
  sellerId: string;
  /** 방송 화면에서 담는 경우 그 방송 id — 장바구니로 살 때도 방송 특가가 이어진다 */
  liveStreamId?: string | null;
  className?: string;
  label?: string;
  disabled?: boolean;
  hideIcon?: boolean;
}

export default function AddToCartButton({
  productId,
  liveSelection,
  variantId,
  quantity = 1,
  sellerId,
  liveStreamId = null,
  className = "btn-primary w-full py-3.5",
  label = "장바구니 담기",
  disabled = false,
  hideIcon = false,
}: AddToCartButtonProps) {
  const { appConfirm, appAlert } = useAppDialog();
  const router = useRouter();
  const { data: session } = useSession();
  const [loading, setLoading] = useState(false);
  const [added, setAdded] = useState(false);

  const handleAddToCart = async () => {
    if (disabled) return;
    if (!session) {
      router.push("/auth/login");
      return;
    }

    setLoading(true);
    try {
      if (liveSelection && !await appConfirm(liveCartQuestion(liveSelection.name, quantity, liveSelection.option))) return;
      const res = await fetch("/api/cart", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          productId,
          variantId: variantId || null,
          sellerId,
          quantity,
          ...(liveStreamId ? { liveStreamId } : {}),
        }),
      });
      if (res.ok) {
        // 라이브 구매 창(방송 화면 안에 끼워 넣은 상품 화면)이면 방송 화면에 알려 장바구니 숫자를 바로 올린다(2026-12-20)
        try {
          if (window.parent !== window) window.parent.postMessage({ type: "klb:cart-added", productId }, window.location.origin);
        } catch {}
        setAdded(true);
        setTimeout(() => setAdded(false), 2000);
        router.refresh();
      } else {
        const data = await res.json();
        window.dispatchEvent(new Event("klb:stock"));
        await appAlert(data.error || "장바구니 추가에 실패했습니다.");
      }
    } catch {
      appAlert("오류가 발생했습니다.");
    } finally {
      setLoading(false);
    }
  };

  return (
    <button
      onClick={handleAddToCart}
      disabled={loading || added || disabled}
      className={`${className} disabled:opacity-80 flex items-center justify-center gap-2`}
    >
      {loading ? (
        <>
          <span className="w-4 h-4 border-2 border-white border-t-transparent rounded-full animate-spin" />
          추가 중...
        </>
      ) : added ? (
        <>담기 완료!</>
      ) : (
        <>{label}</>
      )}
    </button>
  );
}
