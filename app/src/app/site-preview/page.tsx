import SellerLanding from "@/components/klivebox/SellerLanding";
import { getSettingsMap } from "@/lib/settings";
import { landingKey, readLandingImages } from "@/lib/klivebox/siteImagery";

export default async function Page() {
  return <SellerLanding images={readLandingImages((await getSettingsMap())[landingKey])}/>;
}
