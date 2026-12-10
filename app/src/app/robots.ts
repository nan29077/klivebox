import type { MetadataRoute } from "next";
export default function robots(): MetadataRoute.Robots {
  return { rules: { userAgent: "*", disallow: "/", allow: ["/$", "/site-preview$", "/building-tour/", "/find-sellers/", "/group$", "/group/*/share/", "/mall$", "/mall/j/", "/mall/coupon/", "/klivebox/site-imagery/"] } };
}
