import { getLandingAccount } from "@/lib/klivebox/landingAccount";
import SellerLanding from "@/components/klivebox/SellerLanding";
import { getSettingsMap } from "@/lib/settings";
import { landingKey, readLandingImages } from "@/lib/klivebox/siteImagery";

export default async function Page() {
  const [settings, account] = await Promise.all([getSettingsMap(), getLandingAccount()]);
  return <SellerLanding account={account} images={readLandingImages(settings[landingKey])}/>;
}
