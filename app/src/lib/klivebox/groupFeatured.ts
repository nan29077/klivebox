import "server-only";

import { prisma } from "@/lib/prisma";
import { groupFeaturedPrefix } from "./storefront";

export const groupFeaturedKey = (sellerId: string) => groupFeaturedPrefix + sellerId;

export async function getGroupFeatured(sellerId: string) {
  return (await prisma.setting.findUnique({ where: { key: groupFeaturedKey(sellerId) }, select: { value: true } }))?.value ?? "";
}
