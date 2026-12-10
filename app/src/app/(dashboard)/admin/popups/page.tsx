import { redirect } from "next/navigation";
import { auth } from "@/lib/auth";
import { prisma } from "@/lib/prisma";
import PopupManager from "@/components/admin/PopupManager";

export const dynamic = "force-dynamic";

export default async function AdminPopupsPage() {
  const session = await auth();
  if (session?.user?.role !== "SUPER_ADMIN") redirect("/");

  const popups = await prisma.popup.findMany({
    orderBy: [{ order: "asc" }, { createdAt: "desc" }],
  });

  const serialized = popups.map((p) => ({
    id: p.id,
    title: p.title,
    imageUrl: p.imageUrl,
    linkUrl: p.linkUrl,
    isActive: p.isActive,
    order: p.order,
    createdAt: p.createdAt.toISOString(),
  }));

  return (
    <div className="animate-fade-in">
      <PopupManager initialPopups={serialized} />
    </div>
  );
}
