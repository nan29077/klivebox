"use client";
import { useEffect, useRef, useState } from "react";
import PurchaseAlertContent from "@/components/shared/PurchaseAlertContent";
import { getPurchaseSticker, GIFT_STICKER } from "@/lib/purchaseOverlayDesign";
import type { Motion } from "@/lib/stickerMotion";

type Alert = { id: string; name: string };
export type ViewerAlerts = Motion & { stickerId: string; items: Alert[] };
export default function ViewerPurchase({ alerts }: { alerts: ViewerAlerts }) {
  const seen = useRef<Set<string> | null>(null);
  const [queue, setQueue] = useState<Alert[]>([]);
  const [alternate, setAlternate] = useState(false);
  useEffect(() => {
    const fresh = alerts.items.filter((item) => !seen.current?.has(item.id));
    if (seen.current && fresh.length && !document.hidden) setQueue((q) => [...q, ...fresh.reverse()].slice(-10));
    seen.current = new Set(alerts.items.map((p) => p.id));
  }, [alerts.items]);
  const current = queue[0];
  useEffect(() => {
    if (!current) return;
    const timer = setTimeout(() => {
      setQueue((q) => q.slice(1));
      setAlternate((a) => !a);
    }, 3400);
    return () => clearTimeout(timer);
  }, [current]);
  if (!current) return null;
  return (
    <div
      key={current.id}
      data-viewer-purchase
      className="pointer-events-none absolute top-[28%] inset-x-0 z-10 mx-auto w-fit max-w-[88%] rounded-2xl border border-white/30 bg-[#11234ceb] px-4 py-2 shadow-xl"
    >
      <PurchaseAlertContent
        sticker={(!alerts.stickerId && alternate ? GIFT_STICKER : getPurchaseSticker(alerts.stickerId)).src}
        settings={alerts}
        purchase={{ name: current.name, product: null }}
        compact
      />
    </div>
  );
}
