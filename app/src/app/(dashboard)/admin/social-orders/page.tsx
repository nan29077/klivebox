import { auth } from "@/lib/auth";
import { redirect } from "next/navigation";
import AdminSocialOrdersClient from "./AdminSocialOrdersClient";

export default async function AdminSocialOrdersPage({
  searchParams,
}: {
  searchParams: { [key: string]: string | string[] | undefined };
}) {
  const session = await auth();
  if (!session?.user) redirect("/auth/login");
  if ((session.user as any).role !== "SUPER_ADMIN") redirect("/");
  return (
    <AdminSocialOrdersClient
      initialTab={((searchParams.tab as string) === "ACCOUNT" ? "ACCOUNT" : "CARD")}
      initialQ={(searchParams.q as string) || ""}
      initialPgStatus={(searchParams.pgStatus as string) || ""}
      initialShippingStatus={(searchParams.shippingStatus as string) || ""}
      initialSellerId={(searchParams.seller as string) || ""}
      initialSort={(searchParams.sort as string) || ""}
      initialId={(searchParams.id as string) || ""}
    />
  );
}
