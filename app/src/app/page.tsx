import SellerLanding from "@/components/klivebox/SellerLanding";
import { landingKey, readLandingImages } from "@/lib/klivebox/siteImagery";
import BuildingV2Landing from "@/components/klivebox/BuildingV2Landing";
import BuildingLanding from "@/components/klivebox/BuildingLanding";
import { getFooterSettings,getSettingsMap } from "@/lib/settings";
import { mainConceptKey,parseMainConcept } from "@/lib/klivebox/mainConcept";

export default async function HomePage() {
  const settings=await getSettingsMap();
  const concept=parseMainConcept(settings[mainConceptKey]);
  if (concept.layout === "building-v2") return <BuildingV2Landing id={concept.v2} footer={await getFooterSettings()}/>;
  return concept.layout==="building" ? <BuildingLanding concept={concept} footer={await getFooterSettings()}/> : <SellerLanding images={readLandingImages(settings[landingKey])}/>;
}
