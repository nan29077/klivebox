import { getLandingAccount } from "@/lib/klivebox/landingAccount";
import SellerLanding from "@/components/klivebox/SellerLanding";
import RegularFrame from "@/components/klivebox/RegularFrame";
import { landingKey, readLandingImages } from "@/lib/klivebox/siteImagery";
import BuildingV2Landing from "@/components/klivebox/BuildingV2Landing";
import BuildingLanding from "@/components/klivebox/BuildingLanding";
import { getFooterSettings,getSettingsMap } from "@/lib/settings";
import { mainConceptKey,parseMainConcept } from "@/lib/klivebox/mainConcept";

export default async function HomePage() {
  const [settings, account] = await Promise.all([getSettingsMap(), getLandingAccount()]);
  const concept=parseMainConcept(settings[mainConceptKey]);
  if (concept.layout === "regular") return <RegularFrame account={account} id={concept.regular} footer={await getFooterSettings()}/>;
  if (concept.layout === "building-v2") return <BuildingV2Landing account={account} id={concept.v2} motionEnabled={concept.v2Motion} footer={await getFooterSettings()}/>;
  return concept.layout==="building" ? <BuildingLanding account={account} concept={concept} footer={await getFooterSettings()}/> : <SellerLanding account={account} images={readLandingImages(settings[landingKey])}/>;
}
