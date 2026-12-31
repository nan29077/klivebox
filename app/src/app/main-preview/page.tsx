import { firstParams } from "@/lib/firstParams";
import { brandIcons, brandTone } from "@/lib/klivebox/brand";
import { notFound } from "next/navigation";
import { auth } from "@/lib/auth";
import { landingKey, readLandingImages } from "@/lib/klivebox/siteImagery";
import { getFooterSettings, getSettingsMap } from "@/lib/settings";
import { mainConceptKey, parseMainConcept } from "@/lib/klivebox/mainConcept";
import BuildingV2Landing from "@/components/klivebox/BuildingV2Landing";
import BuildingLanding from "@/components/klivebox/BuildingLanding";
import SellerLanding from "@/components/klivebox/SellerLanding";
import RegularFrame from "@/components/klivebox/RegularFrame";

export async function generateMetadata({ searchParams }: { searchParams: Record<string, string | undefined> }) {
  const settings = await getSettingsMap();
  return { icons: brandIcons(brandTone(parseMainConcept(searchParams)), settings["site.faviconUrl"]) };
}

export default async function Page({searchParams}:{searchParams:Record<string,string|undefined>}) {
  searchParams = firstParams(searchParams);
  const session=await auth();
  if(session?.user.role!=="SUPER_ADMIN" || session.user.mfaRequired) notFound();
  const concept=parseMainConcept(searchParams);
  const account = { href: "/admin", label: "대시보드", signedIn: true };
  if (concept.layout === "regular") return <RegularFrame account={account} id={concept.regular} preview={concept.regular} footer={await getFooterSettings()}/>;
  if (concept.layout === "building-v2") {
    const motion = searchParams.v2Motion;
    const motionEnabled = motion === "true" || motion === "false"
      ? motion === "true"
      : parseMainConcept((await getSettingsMap())[mainConceptKey]).v2Motion;
    return <BuildingV2Landing account={account} id={concept.v2} motionEnabled={motionEnabled} footer={await getFooterSettings()}/>;
  }
  return concept.layout==="building" ? <BuildingLanding account={account} concept={concept} footer={await getFooterSettings()}/> : <SellerLanding account={account} images={readLandingImages((await getSettingsMap())[landingKey])}/>;
}
