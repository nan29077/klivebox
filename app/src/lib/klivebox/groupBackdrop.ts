import "server-only";

import { cache } from "react";
import { prisma } from "@/lib/prisma";
import { defaultBackdrop, findBackdrop } from "./storefront";

export const groupBackdropPrefix = "klivebox.groupBackdrop.";
export const groupBackdropKey = (sellerId: string) => groupBackdropPrefix + sellerId;
export const getGroupBackdrop = cache(async (sellerId: string) => {
  const stored = await prisma.setting.findUnique({ where: { key: groupBackdropKey(sellerId) }, select: { value: true } });
  return findBackdrop(stored?.value)?.id ?? defaultBackdrop;
});
