import { auth } from "@/lib/auth";
import { redirect } from "next/navigation";
import { requireBuyerSession } from "@/lib/buyerGuard";
import { prisma } from "@/lib/prisma";
import GameCouponsClient from "./GameCouponsClient";

export const dynamic = "force-dynamic";

export default async function MyGameCouponsPage({
  searchParams,
}: {
  searchParams?: { claim?: string; page?: string };
}) {
  // 비로그인 → 로그인, 비구매자 → 역할 대시보드로 리다이렉트
  if (typeof searchParams?.claim === "string" && !(await auth())?.user?.id) {
    redirect(
      "/auth/login?callbackUrl=" +
        encodeURIComponent("/my/game-coupons?claim=" + encodeURIComponent(searchParams.claim)),
    );
  }
  const page = Math.min(100000, Math.max(1, Math.trunc(Number(searchParams?.page) || 1)));
  const session = await requireBuyerSession();
  if (!session.user?.id) return null;
  const pending =
    typeof searchParams?.claim === "string"
      ? await prisma.gameWinner.findFirst({
          where: { id: searchParams.claim, userId: null, publicAt: { lte: new Date() } },
          select: { id: true, title: true, sellerId: true },
        })
      : null;
  const seller = pending
    ? await prisma.sellerProfile.findUnique({ where: { id: pending.sellerId }, select: { shopName: true } })
    : null;
  const wins = await prisma.gameWinner.findMany({
    where: { userId: session.user.id, publicAt: { lte: new Date() } },
    select: { id: true, title: true, prize: true, coupons: true, createdAt: true, fulfilledAt: true },
    orderBy: [{ createdAt: "desc" }, { id: "desc" }],
    skip: (page - 1) * 20,
    take: 21,
  });
  return (
    <GameCouponsClient
      page={page}
      more={wins.length > 20}
      claim={pending ? { id: pending.id, title: pending.title, shop: seller?.shopName || "판매자" } : null}
      wins={wins
        .slice(0, 20)
        .map((w) => ({
          id: w.id,
          title: w.title,
          prize: w.prize,
          coupons: w.coupons,
          done: !!w.fulfilledAt,
          date: w.createdAt.toLocaleDateString("ko-KR", { timeZone: "Asia/Seoul" }),
        }))}
    />
  );
}
