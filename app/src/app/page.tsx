import SellerLanding from "@/components/klivebox/SellerLanding";
import BuildingLanding from "@/components/klivebox/BuildingLanding";
import { getFooterSettings,getSettingsMap } from "@/lib/settings";
import { mainConceptKey,parseMainConcept } from "@/lib/klivebox/mainConcept";

export default async function HomePage() {
  const settings=await getSettingsMap();
  const concept=parseMainConcept(settings[mainConceptKey]);
  return concept.layout==="building" ? <BuildingLanding concept={concept} footer={await getFooterSettings()}/> : <SellerLanding/>;
}
