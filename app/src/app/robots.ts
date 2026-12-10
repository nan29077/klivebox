import type { MetadataRoute } from "next";
export default function robots(): MetadataRoute.Robots {
  return { rules: { userAgent: "*", disallow: "/", allow: ["/group/*/share/", "/klivebox/group-share.jpg"] } };
}
