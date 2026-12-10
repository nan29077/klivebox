import { redirect } from "next/navigation";
import { Suspense } from "react";
import { auth } from "@/lib/auth";
import AdminShortform from "@/components/shortform/AdminShortform";

export const dynamic = "force-dynamic";

export default async function AdminShortformPage() {
  const session = await auth();
  if (!session) redirect("/auth/login");
  if ((session.user as any).role !== "SUPER_ADMIN") redirect("/admin");
  return (
    <Suspense>
      <AdminShortform />
    </Suspense>
  );
}
