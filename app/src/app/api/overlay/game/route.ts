import { roomView } from "@/lib/gameScene";
import { prisma } from "@/lib/prisma";
import { overlayKeyMatches } from "@/lib/gameSecrets";
export const dynamic = "force-dynamic";
export async function GET(req: Request) {
  const token = new URL(req.url).searchParams.get("k") || "";
  const room = token ? await prisma.gameRoom.findUnique({ where: { token } }) : null;
  if (!room || !overlayKeyMatches(room.token, token)) return Response.json(null, { status: 404 });
  return Response.json(room.visible ? await roomView(room.sellerId) : null, {
    headers: { "Cache-Control": "private, no-store" },
  });
}
