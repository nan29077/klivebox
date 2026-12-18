import { brandIcons } from "@/lib/klivebox/brand";
import { getLandingAccount } from "@/lib/klivebox/landingAccount";
import SellerLanding from "@/components/klivebox/SellerLanding";
import { getSettingsMap } from "@/lib/settings";
import { landingKey, readLandingImages } from "@/lib/klivebox/siteImagery";

export async function generateMetadata() {
  return { icons: brandIcons("scroll", (await getSettingsMap())["site.faviconUrl"]) };
}

export default async function Page() {
  const [settings, account] = await Promise.all([getSettingsMap(), getLandingAccount()]);
  return <SellerLanding account={account} images={readLandingImages(settings[landingKey])}/>;
}
