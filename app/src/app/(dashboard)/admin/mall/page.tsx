import { redirect } from "next/navigation";
import { Suspense } from "react";
import { auth } from "@/lib/auth";
import MallAdmin from "@/components/admin/mall/MallAdmin";
import { mallPreview, mallReady } from "@/lib/mall/server";

export const dynamic = "force-dynamic";

export default async function AdminMallPage() {
  const session = await auth();
  if (!session) redirect("/auth/login");
  if ((session.user as any).role !== "SUPER_ADMIN") redirect("/admin");
  return (
    <Suspense>
      <MallAdmin ready={await mallReady()} preview={mallPreview()} />
    </Suspense>
  );
}
