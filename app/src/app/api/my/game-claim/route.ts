import { randomBytes } from "node:crypto";
import { auth } from "@/lib/auth";
import { prisma } from "@/lib/prisma";
import { claimHash } from "@/lib/gameControl";

export async function POST(req: Request) {
  const session = await auth();
  if (!session?.user?.id || session.user.role !== "BUYER")
    return Response.json({ error: "구매자 로그인이 필요합니다." }, { status: 401 });
  const userId = session.user.id;
  const { id, agreed } = await req.json().catch(() => ({}));
  if (typeof id !== "string" || !id || agreed !== true)
    return Response.json({ error: "당첨 건과 안내 내용을 확인해주세요." }, { status: 400 });
  const w = await prisma.gameWinner.findFirst({
    where: { id, userId: null, publicAt: { lte: new Date() } },
    select: { id: true },
  });
  if (!w) return Response.json({ error: "확인 대기 중인 당첨 건이 없습니다." }, { status: 404 });
  const code = randomBytes(8).toString("hex").toUpperCase();
  const data = { codeHash: claimHash(id, code), expiresAt: new Date(Date.now() + 600000) };
  await prisma.gameClaim.upsert({ where: { userId }, create: { userId, ...data }, update: data });
  return Response.json({ code }, { headers: { "Cache-Control": "private, no-store" } });
}
