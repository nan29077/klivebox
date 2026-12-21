import { channelMemberIds } from "@/lib/liveChannel";
import { prisma } from "@/lib/prisma";
import { scene } from "@/lib/gameScene";
import { gameSeller } from "@/lib/gameSeller";
export const dynamic = "force-dynamic";
export async function GET(req: Request, { params }: { params: Promise<{ id: string }> }) {
  const p = new URL(req.url).searchParams;
  const seller = p.has("seller") ? await gameSeller() : null;
  const { id } = await params;
  if (
    seller &&
    !(await prisma.game.findFirst({
      where: { id, archivedAt: null, sellerId: { in: await channelMemberIds(seller.id) } },
      select: { id: true },
    }))
  )
    return Response.json(null, { status: 404 });
  const view = await scene(id, p.get("k"), seller?.id, p.get("round"));
  if (view?.hidden && p.has("k") && !seller)
    return Response.json(null, { headers: { "Cache-Control": "no-store" } });
  return Response.json(view, { status: view ? 200 : 404, headers: { "Cache-Control": "no-store" } });
}
