import { redirect } from "next/navigation";
import { auth } from "@/lib/auth";
import { landingKey, readLandingImages } from "@/lib/klivebox/siteImagery";
import SiteManager from "@/components/admin/SiteManager";
import { getFooterSettings,getSettingsMap,getSocialLinks } from "@/lib/settings";
import { mainConceptKey,parseMainConcept } from "@/lib/klivebox/mainConcept";
export const dynamic="force-dynamic";
export default async function AdminSitePage() {
  const session=await auth();
  if (session?.user.role!=="SUPER_ADMIN" || session.user.mfaRequired) redirect("/");
  const [settings,social,footer]=await Promise.all([getSettingsMap(),getSocialLinks(),getFooterSettings()]);
  return <SiteManager images={readLandingImages(settings[landingKey])} concept={parseMainConcept(settings[mainConceptKey])} initialSocialLinks={social} initialFooterSettings={footer}/>;
}
