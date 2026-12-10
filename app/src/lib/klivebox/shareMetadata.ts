import "server-only";

import type { Metadata } from "next";
import { headers } from "next/headers";
import { mallShareOrigin } from "@/lib/mall/share";

export const platformShareImage = "/klivebox/site-imagery/platform-share.jpg";
export const platformShareSlogan = "라이브에서 만나고, 작은 상점에서 함께 담아요.";

export function shareCard(title: string, description = platformShareSlogan, image = platformShareImage, siteName = "K 라이브 박스"): Metadata {
  const request = headers();
  const base = mallShareOrigin({
    host: request.get("host"), forwardedHost: request.get("x-forwarded-host"),
    forwardedProto: request.get("x-forwarded-proto"),
    configuredUrl: process.env.NEXT_PUBLIC_APP_URL,
    production: process.env.NODE_ENV === "production",
  });
  const url = new URL(image, base);
  const preview = { url, width: 1200, height: 630, type: "image/jpeg", alt: title };
  return {
    description,
    openGraph: { type: "website", locale: "ko_KR", siteName, title, description, images: [preview] },
    twitter: { card: "summary_large_image", title, description, images: [{ url, alt: title }] },
  };
}
