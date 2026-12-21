import { NextResponse } from "next/server";
import { hotCached } from "@/lib/hotCache";
import { resolveLiveRoom } from "@/lib/live/room";

export const dynamic = "force-dynamic";

export async function GET(_: Request, { params }: { params: { roomId: string } }) {
  const room = await hotCached("live-room:" + params.roomId, 1000, () => resolveLiveRoom(params.roomId));
  return NextResponse.json(room, {
    status: room ? 200 : 404, headers: { "Cache-Control": "no-store" },
  });
}
