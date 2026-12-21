import { roomAuth as auth } from "@/lib/live/hostRoom";
import { prisma } from "@/lib/prisma";
import { channelMemberIds } from "@/lib/liveChannel";
import { influencerApiBlock } from "@/lib/influencerApiGuard";
import { controlGame, gameError } from "@/lib/gameControl";
import { readObj } from "./gameStudio";

export async function gameSeller() {
  const session = await auth();
  if (session?.user?.role !== "SELLER" || (await influencerApiBlock(session))) return null;
  const profile = await prisma.sellerProfile.findUnique({
    where: { userId: session.user.id, isApproved: true },
    select: { id: true },
  });
  return profile ? { ...profile, operator: session.user.channelBack || session.user.id } : null;
}
export const denied = () => Response.json({ error: "판매자 권한이 필요합니다." }, { status: 403 });
export async function command(
  req: Request,
  { params }: { params: Promise<{ id: string }> },
  override?: string,
) {
  try {
    const seller = await gameSeller();
    if (!seller) return denied();
    const { id } = await params,
      body = await req.json().catch(() => ({}));
    const action = override || body.action;
    if (!override && action === "delete") return denied();
    const game = await controlGame(seller.id, await channelMemberIds(seller.id), id, action, body);
    return Response.json({ success: true, game, result: game?.result ? readObj(game.result) : null });
  } catch (e) {
    return gameError(e);
  }
}
