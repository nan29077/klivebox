import { auth } from "@/lib/auth";
import { redirect } from "next/navigation";
import { prisma } from "@/lib/prisma";
import RoomEffectPanel from "@/components/seller/RoomEffectPanel";
export const dynamic = "force-dynamic";
export default async function AdminRoomEffects() {
  const session = await auth();
  if (session?.user?.role !== "SUPER_ADMIN") redirect("/");
  const lives = await prisma.liveStream.findMany({
    where: { status: { in: ["LIVE", "SCHEDULED"] } },
    select: { id: true, title: true, status: true, seller: { select: { shopName: true } } },
    orderBy: [{ status: "asc" }, { createdAt: "desc" }],
  });
  return (
    <section className="mx-auto max-w-5xl">
      <h1 className="mb-4 text-xl font-bold">방송실 효과 관리</h1>
      <RoomEffectPanel
        shows={lives.map((l) => ({ id: l.id, title: l.seller.shopName + " · " + l.title, status: l.status }))}
      />
    </section>
  );
}
