import "server-only";

import type { Metadata } from "next";
import { shareCard } from "@/lib/klivebox/shareMetadata";
import { channelLiveInfo } from "@/lib/liveChannel";
import { parseLiveSiteSettings } from "@/lib/liveSiteSettings";
import { prisma } from "@/lib/prisma";
import { readRoomTitle } from "./room";
import { liveShareCard, liveSharePath, liveShareTitle, type LiveShareKind } from "./share";

export async function liveShareMetadata(code: string | null, kind: LiveShareKind, path?: string, roomName?: string): Promise<Metadata> {
  const live = code ? await prisma.liveStream.findUnique({
    where: { shareCode: code },
    select: {
      id: true, sellerId: true, title: true, shareSlogan: true,
      seller: { select: { shopName: true, liveSiteSettings: true } },
    },
  }).catch(() => null) : null;

  // 대문에서 쓰는 사이트 제목과 채널 대표 샵 이름을 우선한다.
  const { siteTitle } = parseLiveSiteSettings(live?.seller.liveSiteSettings ?? null);
  const roomTitle = live ? await readRoomTitle(live.sellerId) : "";
  let name = roomTitle || (typeof siteTitle === "string" ? siteTitle.trim() : "");
  if (live && !name) {
    const info = await channelLiveInfo([live]).catch(() => null);
    name = info?.get(live.id)?.root.shopName || live.seller.shopName;
  }
  const title = liveShareTitle(kind, name || roomName, live?.title);
  const card = liveShareCard(kind, code ?? "", live?.shareSlogan);
  return {
    title,
    ...shareCard(title, card.description, card.image, "K 라이브 박스", {
      path: path ?? liveSharePath(code ?? "", kind), alt: `${card.alt} — ${card.slogan}`,
    }),
  };
}
