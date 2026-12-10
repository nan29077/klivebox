import { notFound } from "next/navigation";
import { auth } from "@/lib/auth";
import { landingKey, readLandingImages } from "@/lib/klivebox/siteImagery";
import { getFooterSettings, getSettingsMap } from "@/lib/settings";
import { parseMainConcept } from "@/lib/klivebox/mainConcept";
import BuildingV2Landing from "@/components/klivebox/BuildingV2Landing";
import BuildingLanding from "@/components/klivebox/BuildingLanding";
import SellerLanding from "@/components/klivebox/SellerLanding";

export default async function Page({searchParams}:{searchParams:Record<string,string|undefined>}) {
  const session=await auth();
  if(session?.user.role!=="SUPER_ADMIN" || session.user.mfaRequired) notFound();
  const concept=parseMainConcept(searchParams);
  if (concept.layout === "building-v2") return <BuildingV2Landing id={concept.v2} footer={await getFooterSettings()}/>;
  return concept.layout==="building" ? <BuildingLanding concept={concept} footer={await getFooterSettings()}/> : <SellerLanding images={readLandingImages((await getSettingsMap())[landingKey])}/>;
}
