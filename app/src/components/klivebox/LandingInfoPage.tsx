import { brandTone } from "@/lib/klivebox/brand";
import Link from "next/link";
import { ArrowLeft } from "lucide-react";
import BackLink from "@/components/shared/BackLink";
import BrandLogo from "@/components/shared/BrandLogo";
import { buildingV2Image } from "@/lib/klivebox/buildingV2";
import { infoStyles, infoTitle, type InfoSlug } from "@/lib/klivebox/landingInfo";
import { landingInfoTheme } from "@/lib/klivebox/landingInfoTheme";
import { facadeImage, mainConceptKey, parseMainConcept, sideImage } from "@/lib/klivebox/mainConcept";
import { readLandingInfo } from "@/lib/klivebox/readLandingInfo";
import { regularImage } from "@/lib/klivebox/regular";
import { landingKey, readLandingImages, siteImage } from "@/lib/klivebox/siteImagery";
import { getSettingsMap } from "@/lib/settings";
import LandingInfoBody from "./LandingInfoBody";
import LandingInfoLinks from "./LandingInfoLinks";
import css from "./landing-info.module.css";

export default async function LandingInfoPage({
  slug,
  searchParams,
}: {
  slug: InfoSlug;
  searchParams: { layout?: string };
}) {
  const [settings, info] = await Promise.all([getSettingsMap(), readLandingInfo(slug)]);
  const concept = parseMainConcept(searchParams.layout ? searchParams : settings[mainConceptKey]);
  const theme = landingInfoTheme(concept);
  const cover = concept.layout === "regular" ? regularImage(concept.regular, "thumb")
    : concept.layout === "building-v2" ? buildingV2Image(concept.v2, "thumb")
    : concept.layout === "building" ? facadeImage(concept.building, "thumb")
    : siteImage(readLandingImages(settings[landingKey]).start, true);
  return (
    <main className={css.page} style={infoStyles(theme)} data-regular={theme.regular}>
      <header className={css.header}>
        <Link href="/" aria-label="K 라이브 박스 홈">
          <BrandLogo seasonal tone={brandTone(concept)} variant={theme.dark ? "dark" : "light"} />
        </Link>
        <BackLink className={css.back}>
          <ArrowLeft size={17} aria-hidden="true" /> 뒤로 가기
        </BackLink>
      </header>
      <div className={css.layout}>
        <aside className={css.sidebar}>
          <div className={css.cover} style={concept.layout === "building" ? { backgroundImage: `url(${sideImage(concept.side)})` } : undefined}>
            <img src={cover} alt="" />
          </div>
          <nav aria-label="이용 안내">
            <LandingInfoLinks theme={theme} current={slug} />
          </nav>
        </aside>
        <article>
          <h1 className={css.title}>{infoTitle(info)}</h1>
          <LandingInfoBody info={info} />
        </article>
      </div>
    </main>
  );
}
