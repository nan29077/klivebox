"use client";

import { createContext, useContext, useEffect, type ComponentProps, type ReactNode } from "react";
import { useRouter } from "next/navigation";
import { brandUrl, type BrandAsset, type BrandTone } from "@/lib/klivebox/brand";

const Tone = createContext<BrandTone>("scroll");
const channel = "klivebox-brand";

// 저장 완료 신호만 보낸다. 다른 탭은 서버에서 검증된 콘셉트와 파비콘을 함께 다시 읽는다.
export function notifyBrandChange() {
  if (typeof BroadcastChannel === "undefined") return;
  const sender = new BroadcastChannel(channel);
  sender.postMessage("saved");
  sender.close();
}

export function BrandProvider({ tone, children }: { tone: BrandTone; children: ReactNode }) {
  const router = useRouter();
  useEffect(() => {
    if (typeof BroadcastChannel === "undefined" || window.self !== window.top) return;
    const receiver = new BroadcastChannel(channel);
    receiver.onmessage = ({ data }) => {
      if (data === "saved" && /^\/(?:admin\/banners)?$/.test(window.location.pathname)) router.refresh();
    };
    return () => receiver.close();
  }, [router]);

  return <Tone.Provider value={tone}>{children}</Tone.Provider>;
}

export function useBrandAsset(asset: BrandAsset, override?: BrandTone) {
  const tone = useContext(Tone);
  return brandUrl(override ?? tone, asset);
}

export function BrandSymbol({ dark, alt = "", ...props }: Omit<ComponentProps<"img">, "src"> & { dark?: boolean }) {
  const src = useBrandAsset(dark ? "mark-dark.svg" : "mark.svg");
  return <img {...props} src={src} alt={alt} />;
}
