import { auth } from "@/lib/auth";
import { redirect } from "next/navigation";
import AdminMoNumbersClient from "./AdminMoNumbersClient";

export default async function AdminMoNumbersPage() {
  const session = await auth();
  if (!session?.user) redirect("/auth/login");
  if ((session.user as any).role !== "SUPER_ADMIN") redirect("/");
  return <AdminMoNumbersClient />;
}
