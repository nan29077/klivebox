import { redirect } from "next/navigation";
import { auth } from "@/lib/auth";
import ShortformEditor from "@/components/shortform/ShortformEditor";

export const dynamic = "force-dynamic";

export default async function AdminShortformEditPage({ params }: { params: { id: string } }) {
  const session = await auth();
  if (!session) redirect("/auth/login");
  if ((session.user as any).role !== "SUPER_ADMIN") redirect("/admin");
  return <ShortformEditor id={params.id} scope="admin" />;
}
