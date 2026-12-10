import { notFound } from "next/navigation";
import { auth } from "@/lib/auth";
import { getFooterSettings } from "@/lib/settings";
import { parseMainConcept } from "@/lib/klivebox/mainConcept";
import BuildingLanding from "@/components/klivebox/BuildingLanding";
import SellerLanding from "@/components/klivebox/SellerLanding";

export default async function Page({searchParams}:{searchParams:Record<string,string|undefined>}) {
  const session=await auth();
  if(session?.user.role!=="SUPER_ADMIN" || session.user.mfaRequired) notFound();
  const concept=parseMainConcept(searchParams);
  return concept.layout==="building" ? <BuildingLanding concept={concept} footer={await getFooterSettings()}/> : <SellerLanding/>;
}
