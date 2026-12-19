import { redirect } from "next/navigation";
import { auth } from "@/lib/auth";
import SellerReviewDesk from "@/components/account/SellerReviewDesk";

export default async function ApprovalPage() {
  const session = await auth();
  if (session?.user?.role !== "SUPER_ADMIN") redirect("/");
  return <SellerReviewDesk admin />;
}
