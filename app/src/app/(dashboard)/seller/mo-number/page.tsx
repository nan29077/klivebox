import { auth } from "@/lib/auth";
import { redirect } from "next/navigation";
import MoNumberClient from "./MoNumberClient";

export default async function SellerMoNumberPage() {
  const session = await auth();
  if (!session?.user) redirect("/auth/login");
  return <MoNumberClient />;
}
