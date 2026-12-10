// 숏폼 공유 짧은 주소: /s/코드 → 셀러샵 숏폼(또는 몰 숏폼)으로 이동
import { notFound, redirect } from "next/navigation";
import { prisma } from "@/lib/prisma";
import { shortformReady } from "@/lib/shortform/server";

export const dynamic = "force-dynamic";

export default async function ShortLink({ params }: { params: { code: string } }) {
  const code = String(params.code ?? "").slice(0, 16);
  if (!(await shortformReady())) notFound();
  const sf = await prisma.shortForm.findUnique({ where: { shareCode: code }, select: { sellerId: true, isPublished: true, status: true, mallStatus: true } });
  if (!sf || !sf.isPublished || sf.status !== "READY") notFound();
  if (sf.sellerId) {
    const seller = await prisma.sellerProfile.findUnique({ where: { id: sf.sellerId }, select: { slug: true } });
    if (seller) redirect(`/shop/${seller.slug}?short=${code}`);
  }
  if (sf.mallStatus === "APPROVED") redirect(`/mall/shorts?watch=${code}`);
  notFound();
}
