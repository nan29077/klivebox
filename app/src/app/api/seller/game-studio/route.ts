import { gameSeller, denied } from "@/lib/gameSeller";
import { getRoom, confirmClaim, gameError } from "@/lib/gameControl";
import { prisma } from "@/lib/prisma";
import { decryptSecret, encryptSecret } from "@/lib/totp";

export const dynamic = "force-dynamic";
export async function GET(req: Request) {
  const seller = await gameSeller();
  if (!seller) return denied();
  const { searchParams: p } = new URL(req.url);
  const sellerId = seller.id;
  const opts = { headers: { "Cache-Control": "private, no-store" } };
  if (p.has("winner")) {
    const winner = await prisma.gameWinner.findFirst({
      where: { id: p.get("winner")!, sellerId },
      select: { delivery: true },
    });
    if (!winner?.delivery) return denied();
    const data = decryptSecret(winner.delivery);
    return data
      ? Response.json({ delivery: JSON.parse(data) }, opts)
      : Response.json({ error: "배송정보를 확인할 수 없어요." }, { status: 409 });
  }
  if (p.has("awards")) {
    const page = Math.max(0, Math.floor(Number(p.get("page")) || 0));
    const rows = await prisma.gameWinner.findMany({
      where: {
        sellerId,
        publicAt: { lte: new Date() },
        ...(p.get("gameId") ? { gameId: p.get("gameId")! } : {}),
      },
      orderBy: [{ createdAt: "desc" }, { id: "desc" }],
      skip: page * 20,
      take: 21,
      select: {
        id: true,
        gameId: true,
        roundId: true,
        userId: true,
        title: true,
        nickname: true,
        prize: true,
        place: true,
        coupons: true,
        fulfilledAt: true,
        createdAt: true,
        note: true,
        confirmedAt: true,
      },
    });
    return Response.json(
      {
        rows: rows.slice(0, 20).map((w) => ({ ...w, note: w.note ? (decryptSecret(w.note) ?? "") : "" })),
        more: rows.length > 20,
      },
      opts,
    );
  }
  const room = await getRoom(sellerId);
  return Response.json({ room }, opts);
}
export async function PATCH(req: Request) {
  const seller = await gameSeller();
  if (!seller) return denied();
  const { id, code, done, note } = await req.json().catch(() => ({}));
  if (typeof id !== "string") return denied();
  if (typeof code === "string") {
    try {
      await confirmClaim(seller.id, seller.operator, id, code);
      return Response.json({ ok: true });
    } catch (e) {
      return gameError(e);
    }
  }
  if (typeof note !== "string" || (done !== undefined && typeof done !== "boolean")) return denied();
  const res = await prisma.gameWinner.updateMany({
    where: {
      id,
      sellerId: seller.id,
      publicAt: { lte: new Date() },
      ...(done !== undefined ? { userId: { not: null } } : {}),
    },
    data: {
      note: note ? encryptSecret(note.slice(0, 90)) : null,
      ...(done !== undefined ? { fulfilledAt: done ? new Date() : null } : {}),
    },
  });
  return res.count ? Response.json({ ok: true }) : denied();
}
