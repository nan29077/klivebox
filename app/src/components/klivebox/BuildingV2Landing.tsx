import Link from "next/link";
import type { CSSProperties } from "react";
import { ArrowUpRight } from "lucide-react";
import BuildingInquiryLink from "./BuildingInquiryLink";
import LandingAccountActions from "./LandingAccountActions";
import type { LandingAccount } from "@/lib/klivebox/landingAccount";
import BrandLogo from "@/components/shared/BrandLogo";
import type { FooterSettings } from "@/lib/settings";
import { buildingV2Designs, buildingV2FloorUrl, buildingV2Image, buildingV2MotionPoints, findBuildingV2, type BuildingV2Id } from "@/lib/klivebox/buildingV2";
import { buildingV2Floors } from "@/lib/klivebox/buildingV2Floors";
import css from "./building-v2.module.css";

export default function BuildingV2Landing({ id, motionEnabled, footer, account }: { id: BuildingV2Id; motionEnabled: boolean; footer: FooterSettings; account: LandingAccount }) {
  const design = findBuildingV2(id) ?? buildingV2Designs[0];
  const style = { "--v2-paper": design.paper, "--v2-accent": design.accent } as CSSProperties;
  const wide = buildingV2Image(design.id);
  const mobile = buildingV2Image(design.id, "mobile");
  const [x, y, mobileX, mobileY] = buildingV2MotionPoints[design.id];
  const motionStyle = { "--face-x": `${x}%`, "--face-y": `${y}%`, "--mobile-face-x": `${mobileX}%`, "--mobile-face-y": `${mobileY}%` } as CSSProperties;
  const business = [footer.companyName, footer.bizNum && `사업자등록번호 ${footer.bizNum}`].filter(Boolean).join(" · ");
  return <main className={css.home} data-building-v2={design.id} style={style}>
    <header className={css.homeHeader}>
      <Link href="/" aria-label="K 라이브 박스 홈"><BrandLogo/></Link>
      <LandingAccountActions account={account}/>
    </header>
    <h1 className="sr-only">K 라이브 박스 층별 쇼룸</h1>
    <div className={css.stage}>
      <picture className={css.scene}>
        <source media="(max-width: 720px)" srcSet={mobile}/>
        <img src={wide} alt={design.name + " 미니어처 건물과 주변 풍경"} width={1600} height={900} fetchPriority="high"/>
      </picture>
      {motionEnabled && <picture className={css.sceneMotion} data-interior-motion style={motionStyle} aria-hidden="true">
        <source media="(max-width: 720px)" srcSet={mobile}/>
        <img src={wide} alt="" width={1600} height={900}/>
      </picture>}
      <nav className={css.levels} aria-label="버전 2 건물 층별 소개">
        {buildingV2Floors.map(floor=><Link className={css.level} data-floor={floor.id} key={floor.id} href={buildingV2FloorUrl(floor.id,design.id)}>
          <span className={css.sign}><b>{floor.number}</b><strong>{floor.label}</strong><ArrowUpRight size={14} aria-hidden="true"/></span>
        </Link>)}
      </nav>
      <BuildingInquiryLink className={css.contact}/>
    </div>
    <footer className={css.homeFooter}>
      <Link href="/support/privacy">개인정보처리방침</Link><Link href="/support/terms">이용약관</Link><Link href="/business-info">사업자 정보</Link>
      {business && <span title={business}>{business}</span>}
    </footer>
  </main>;
}
