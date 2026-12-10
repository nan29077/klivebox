import { redirect } from "next/navigation";
import { auth } from "@/lib/auth";
import { prisma } from "@/lib/prisma";
import NoticeManager from "@/components/admin/NoticeManager";

export const dynamic = "force-dynamic";

export default async function AdminNoticesPage() {
  const session = await auth();
  if (!session) redirect("/auth/login");
  if ((session.user as any).role !== "SUPER_ADMIN") redirect("/admin");

  const notices = await prisma.notice.findMany({
    orderBy: [{ isPinned: "desc" }, { createdAt: "desc" }],
  });

  const serialized = notices.map((n) => ({
    ...n,
    createdAt: n.createdAt.toISOString(),
    updatedAt: n.updatedAt.toISOString(),
  }));

  return <NoticeManager initialNotices={serialized} />;
}
