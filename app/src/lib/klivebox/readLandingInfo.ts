import { prisma } from "@/lib/prisma";
import { getFooterSettings } from "@/lib/settings";
import type { InfoSlug, LandingInfo } from "./landingInfo";

export async function readSupportContent(slug: string) {
  return prisma.footerContent
    .findUnique({ where: { slug }, select: { slug: true, title: true, content: true } })
    .catch(() => null);
}

export async function readLandingInfo(slug: InfoSlug): Promise<LandingInfo> {
  if (slug === "business-info") return { slug, business: await getFooterSettings() };
  return { slug, content: await readSupportContent(slug) };
}
