// 셀러 링크로 들어온 셀러 찾기 (2026-12-15, K 라이브 박스) — 서버 전용
//  - 라이브 방송 링크는 방송코드로 셀러를 찾는다. 파트너·에이전시 채널 방송실 방송이면 진행(출연) 셀러로 본다(방송실은 구독 대상이 아님).
//  - 구독할 수 있는 셀러(셀러 고르기 목록에 나오는 셀러)만 돌려준다. 아니면 null → 지금처럼 셀러를 직접 고른다.
import { prisma } from "@/lib/prisma";
import { channelLiveInfo } from "@/lib/liveChannel";
import { pickableSellerByRef, type PickableSeller } from "@/lib/sellerPicker";
import { parseEntrySeller } from "@/lib/entrySellerCookie";
import { resolveLiveRoom } from "@/lib/live/room";

export async function resolveEntrySeller(value: string | null | undefined): Promise<PickableSeller | null> {
  const entry = parseEntrySeller(value);
  if (!entry) return null;
  if (entry.kind === "slug") return pickableSellerByRef(entry.slug);
  const code = entry.kind === "room" ? (await resolveLiveRoom(entry.id))?.code : entry.code;
  if (!code) return entry.kind === "room" ? pickableSellerByRef(entry.id) : null;
  const live = await prisma.liveStream.findUnique({ where: { shareCode: code }, select: { id: true, sellerId: true } });
  if (!live) return null;
  const info = (await channelLiveInfo([{ id: live.id, sellerId: live.sellerId }]).catch(() => new Map())).get(live.id) ?? null;
  const sellerId = info ? info.appear?.id ?? null : live.sellerId;
  return sellerId ? pickableSellerByRef(sellerId) : null;
}
