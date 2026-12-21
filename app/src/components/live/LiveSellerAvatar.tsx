"use client";

import { useState } from "react";
import { normalizeProfileAvatar, pickSellerAvatar } from "@/lib/defaults";
import type { AppearSeller } from "./AppearSellerChip";

type Seller = { shopName?: string; slug?: string; shopLogo?: string | null };

export default function LiveSellerAvatar({ seller, appear, className }: { seller?: Seller; appear?: AppearSeller; className: string }) {
  const [failedSource, setFailedSource] = useState("");
  const profile = appear || seller;
  const fallback = pickSellerAvatar(profile?.slug || profile?.shopName || "seller");
  const original = normalizeProfileAvatar((appear ? appear.image : seller?.shopLogo)?.trim());
  const source = original && original !== failedSource ? original : fallback;
  const src = /^(?:https?:|blob:|data:|\/)/i.test(source) ? source : "/" + source;

  return (
    <img
      src={src}
      data-testid="live-seller-avatar"
      alt={profile?.shopName ? profile.shopName + " 프로필" : "셀러 프로필"}
      className={className + " rounded-full bg-white object-cover"}
      onError={() => { if (original && source === original) setFailedSource(original); }}
    />
  );
}
