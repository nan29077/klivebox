import { redirect } from "next/navigation";
import { auth } from "@/lib/auth";
import ShortformEditor from "@/components/shortform/ShortformEditor";

export const dynamic = "force-dynamic";

export default async function SellerShortformEditPage({ params }: { params: { id: string } }) {
  const session = await auth();
  if ((session?.user as any)?.role !== "SELLER") redirect("/");
  return <ShortformEditor id={params.id} scope="seller" />;
}
