import { redirect } from "next/navigation";
import { auth } from "@/lib/auth";
import ShortformStudio from "@/components/shortform/ShortformStudio";

export const dynamic = "force-dynamic";

export default async function SellerShortformPage() {
  const session = await auth();
  if ((session?.user as any)?.role !== "SELLER") redirect("/");
  return <ShortformStudio scope="seller" />;
}
