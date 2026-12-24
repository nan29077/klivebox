import Link from "next/link";
import { auth } from "@/lib/auth";
import { getHostSettings, requireHost } from "@/lib/liveChannel";
import { prisma } from "@/lib/prisma";
import { hostRoomPath } from "@/lib/live/roomClient";
import { readRoomTitle } from "@/lib/live/room";
import SellerLive from "@/app/(dashboard)/seller/live/page";
import Orders from "@/app/(dashboard)/seller/orders/page";
import Games from "@/app/(dashboard)/seller/games/page";
import Game from "@/app/(dashboard)/seller/games/[id]/page";
import Shop from "@/app/(dashboard)/seller/shop/page";
import ShortformEditor from "@/components/shortform/ShortformEditor";
import ShortformStudio from "@/components/shortform/ShortformStudio";
import AlimtalkClient from "@/app/(dashboard)/seller/alimtalk/AlimtalkClient";
import HostRoomToolbar from "./HostRoomToolbar";

export type RoomQuery = { tab?: string; room?: string; panel?: string; game?: string; short?: string };
type Host = "PARTNER" | "AGENCY";

export default async function HostRoomWorkspace({ hostType, query }: { hostType: Host; query: RoomQuery }) {
  const host = await requireHost(await auth()).catch(() => null);
  const unavailable = (
    <div className="rounded-xl border bg-white p-5 text-sm">
      이 방송실을 열 수 없습니다.
      <Link className="ml-3 font-bold text-brand-700" href={hostRoomPath(hostType)}>채널로 돌아가기</Link>
    </div>
  );
  if (!host || host.hostType !== hostType || typeof query.room !== "string") return unavailable;
  const { maxConcurrent } = await getHostSettings(hostType, host.hostId);
  const slots = await prisma.kliveboxLiveChannelSlot.findMany({
    where: { hostType, hostId: host.hostId, slotNo: { gte: 1, lte: maxConcurrent } },
    select: { slotNo: true, sellerId: true }, orderBy: { slotNo: "asc" },
  });
  const slot = slots.find(s => s.sellerId === query.room);
  if (!slot) return unavailable;
  const room = slot.sellerId;
  const panel = typeof query.panel === "string" && ["assistant","vod","channels","overlay","bot","settings","games","orders","shop","shortform","alimtalk"].includes(query.panel) ? query.panel : "live";
  if (slot.slotNo !== 1 && ["shop", "shortform", "alimtalk", "settings", "bot", "channels"].includes(panel)) return unavailable;
  return (
    <HostRoomToolbar key={room} hostType={hostType} name={host.name} slot={slot} slots={slots} studioId={slots[0].sellerId}
      title={await readRoomTitle(room)} panel={panel}>
      {panel === "orders" ? <Orders searchParams={{ room }} />
        : panel === "games" ? (query.game && typeof query.game === "string"
          ? <Game params={{ id: query.game }} searchParams={{ room }} /> : <Games searchParams={{ room }} />)
        : panel === "shop" ? <Shop searchParams={{ room }} />
        : panel === "shortform" ? (typeof query.short === "string" && query.short
          ? <ShortformEditor id={query.short} scope="seller" /> : <ShortformStudio scope="seller" />)
        : panel === "alimtalk" ? <AlimtalkClient />
        : <SellerLive />}
    </HostRoomToolbar>
  );
}
