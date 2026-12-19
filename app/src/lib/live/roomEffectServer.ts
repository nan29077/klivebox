import { prisma } from "@/lib/prisma";
import { hotCached, invalidateHotCache } from "@/lib/hotCache";
import { currentEffect } from "./roomEffects";
import { notifyRoomEffect } from "./productEvents";

export const roomKey = (id: string) => "live.roomEffect." + id;
export async function readRoomEffect(id: string, status: string) {
  if (!["SCHEDULED", "LIVE"].includes(status)) return null;
  const key = roomKey(id);
  const row = await hotCached(key, 1000, () => prisma.setting.findUnique({ where: { key }, select: { value: true } }));
  return currentEffect(row?.value);
}
export function roomChanged(id: string) {
  invalidateHotCache(roomKey(id));
  notifyRoomEffect(id);
}
export function clearRoomEffect(id: string) {
  void prisma.setting
    .deleteMany({ where: { key: roomKey(id) } })
    .then(() => roomChanged(id))
    .catch(() => {});
}
