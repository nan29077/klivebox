import "server-only";

import { prisma } from "@/lib/prisma";

export const groupFeaturedPrefix = "klivebox.groupFeatured.";
export const groupFeaturedKey = (sellerId: string) => groupFeaturedPrefix + sellerId;

export async function getGroupFeatured(sellerId: string) {
  return (await prisma.setting.findUnique({ where: { key: groupFeaturedKey(sellerId) }, select: { value: true } }))?.value ?? "";
}
