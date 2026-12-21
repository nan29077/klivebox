import { cache } from "react";
import { notFound, redirect } from "next/navigation";
import { auth } from "@/lib/auth";
import { resolveLiveRoom } from "@/lib/live/room";
import { liveRoomPath } from "@/lib/live/share";
import { liveShareMetadata } from "@/lib/live/shareMetadata";
import LiveRoom from "./LiveRoom";

export const dynamic = "force-dynamic";
type Params = { roomId: string; view?: string[] };

const getRoom = cache(async (roomId: string) => (await resolveLiveRoom(roomId)) ?? notFound());

function roomView({ view }: Params) {
  if (!view) return "channel";
  if (view.length === 1 && view[0] === "watch") return "watch";
  notFound();
}

export async function generateMetadata({ params, searchParams }: {
  params: Params; searchParams: { login?: string };
}) {
  const view = roomView(params);
  const kind = searchParams.login === "watch" ? "watch" : view;
  const room = await getRoom(params.roomId);
  return liveShareMetadata(room.code, kind, liveRoomPath(params.roomId, kind), room.title || room.name);
}

export default async function Page({ params }: { params: Params }) {
  const view = roomView(params);
  const { roomId } = params;
  if (view === "watch" && !(await auth())?.user) redirect(liveRoomPath(roomId, "channel") + "?login=watch");
  const room = await getRoom(roomId);
  return <LiveRoom key={roomId} roomId={roomId} view={view} initial={room} />;
}
