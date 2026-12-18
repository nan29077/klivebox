import Link from "next/link";
import type { CSSProperties } from "react";
import { ArrowUpRight, Smile, Sparkles } from "lucide-react";
import LandingInquiry from "./LandingInquiry";
import LandingInfoLinks from "./LandingInfoLinks";
import { landingInfoTheme } from "@/lib/klivebox/landingInfoTheme";
import MobileHomeLock from "./MobileHomeLock";
import LandingAccountActions from "./LandingAccountActions";
import type { LandingAccount } from "@/lib/klivebox/landingAccount";
import BrandLogo from "@/components/shared/BrandLogo";
import { SeasonLayer } from "@/components/shared/ThemeEffect";
import type { FooterSettings } from "@/lib/settings";
import { buildingV2Designs, buildingV2ExpandedPoints, buildingV2FloorUrl, buildingV2Image, buildingV2MotionPoints, buildingV2PanoramaPoints, buildingV2PortraitPoints, buildingV2RightEdges, findBuildingV2, type BuildingV2Id } from "@/lib/klivebox/buildingV2";
import { buildingV2Floors } from "@/lib/klivebox/buildingV2Floors";
import css from "./building-v2.module.css";

export default function BuildingV2Landing({ id, motionEnabled, footer, account }: { id: BuildingV2Id; motionEnabled: boolean; footer: FooterSettings; account: LandingAccount }) {
  const design = findBuildingV2(id) ?? buildingV2Designs[0];
  const panorama = buildingV2Image(design.id, "panorama");
  const sources = [
    { media: "(max-width: 720px) and (orientation: portrait)", srcSet: buildingV2Image(design.id, "portrait") },
    { media: "(min-width: 721px) and (max-aspect-ratio: 6/5)", srcSet: buildingV2Image(design.id) },
    { media: "(min-aspect-ratio: 3/1)", srcSet: buildingV2Image(design.id, "expanded") },
  ];
  const [portraitEdge, portraitRoof, portraitGround, portraitX, portraitY] = buildingV2PortraitPoints[design.id];
  const rightEdge = buildingV2RightEdges[design.id];
  const [panoramaEdge, panoramaX, panoramaY] = buildingV2PanoramaPoints[design.id];
  const [expandedEdge, roof, ground, expandedX, expandedY] = buildingV2ExpandedPoints[design.id];
  const style = {
    "--v2-paper": design.paper,
    "--v2-accent": design.accent,
    "--v2-portrait-roof": portraitRoof / 100,
    "--v2-portrait-ground": portraitGround / 100,
    "--v2-portrait-edge": (portraitEdge - 50) / 100,
    "--v2-right-offset": (rightEdge - 50) / 100,
    "--v2-panorama-edge": (panoramaEdge - 50) / 100,
    "--v2-expanded-edge": (expandedEdge - 50) / 100,
    "--v2-expanded-roof": roof / 100,
    "--v2-expanded-ground": ground / 100,
  } as CSSProperties;
  const [x, y] = buildingV2MotionPoints[design.id];
  const motionStyle = {
    "--face-x": `${x}%`, "--face-y": `${y}%`,
    "--panorama-face-x": `${panoramaX}%`, "--panorama-face-y": `${panoramaY}%`,
    "--expanded-face-x": `${expandedX}%`, "--expanded-face-y": `${expandedY}%`,
    "--portrait-face-x": `${portraitX}%`, "--portrait-face-y": `${portraitY}%`,
  } as CSSProperties;
  const business = [footer.companyName, footer.bizNum && `사업자등록번호 ${footer.bizNum}`].filter(Boolean).join(" · ");
  return <main data-home-lock className={css.home} data-building-v2={design.id} style={style}>
    <MobileHomeLock/>
    <header className={css.homeHeader}>
      <Link href="/" aria-label="K 라이브 박스 홈"><BrandLogo seasonal tone={`v2-${design.id}`} /></Link>
      <LandingAccountActions account={account}/>
    </header>
    <h1 className="sr-only">K 라이브 박스 층별 쇼룸</h1>
    <div className={css.stage}>
      <div className={css.artwork}>
        <picture className={css.scene}>
          {sources.map(source => <source key={source.media} {...source}/>)}
          <img src={panorama} alt={design.name + " 미니어처 건물과 주변 풍경"} width={2172} height={724} fetchPriority="high"/>
        </picture>
        {motionEnabled && <div className={css.interiorEffects} style={motionStyle} aria-hidden="true">
          <picture className={css.sceneMotion} data-interior-motion>
            {sources.map(source => <source key={source.media} {...source}/>)}
            <img src={panorama} alt="" width={2172} height={724}/>
          </picture>
          <span className={css.smile} data-interior-reaction><Smile size={15}/></span>
          <span className={css.sparkle}><Sparkles size={12}/></span>
        </div>}
      </div>
      <SeasonLayer layout="building-v2" />
      <nav className={css.levels} aria-label="버전 2 건물 층별 소개">
        {buildingV2Floors.map(floor=><Link className={css.level} data-floor={floor.id} key={floor.id} href={buildingV2FloorUrl(floor.id,design.id)}>
          <span className={css.sign}><b>{floor.number}</b><strong>{floor.label}</strong><ArrowUpRight size={14} aria-hidden="true"/></span>
        </Link>)}
      </nav>
      <LandingInquiry className={css.contact}/>
    </div>
    <footer className={css.homeFooter}>
      <LandingInfoLinks theme={landingInfoTheme({ layout: "building-v2", v2: id })} />
      {business && <span title={business}>{business}</span>}
    </footer>
  </main>;
}
