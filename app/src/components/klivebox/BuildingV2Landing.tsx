import Link from "next/link";
import type { CSSProperties } from "react";
import { ArrowUpRight, Pause, Play } from "lucide-react";
import BrandLogo from "@/components/shared/BrandLogo";
import type { FooterSettings } from "@/lib/settings";
import { buildingV2Designs, buildingV2FloorUrl, buildingV2Image, findBuildingV2, type BuildingV2Id } from "@/lib/klivebox/buildingV2";
import { buildingV2Floors } from "@/lib/klivebox/buildingV2Floors";
import css from "./building-v2.module.css";

export default function BuildingV2Landing({ id, footer }: { id: BuildingV2Id; footer: FooterSettings }) {
  const design = findBuildingV2(id) ?? buildingV2Designs[0];
  const style = { "--v2-paper": design.paper, "--v2-accent": design.accent } as CSSProperties;
  const business = [footer.companyName, footer.bizNum && `사업자등록번호 ${footer.bizNum}`].filter(Boolean).join(" · ");
  return <main className={css.home} data-building-v2={design.id} style={style}>
    <header className={css.homeHeader}>
      <Link href="/" aria-label="K 라이브 박스 홈"><BrandLogo/></Link>
      <Link href="/auth/login">로그인 <ArrowUpRight size={14} aria-hidden="true"/></Link>
    </header>
    <h1 className="sr-only">K 라이브 박스 층별 쇼룸</h1>
    <div className={css.stage}>
      <picture className={css.scene}>
        <source media="(max-width: 720px)" srcSet={buildingV2Image(design.id, "mobile")}/>
        <img src={buildingV2Image(design.id)} alt={design.name + " 미니어처 건물과 주변 풍경"} width={1600} height={900} fetchPriority="high"/>
      </picture>
      <label className={css.motion}>
        <input className="sr-only" type="checkbox" aria-label="실내 움직임 일시정지"/>
        <Pause className={css.pauseIcon} size={13} aria-hidden="true"/><Play className={css.playIcon} size={13} aria-hidden="true"/> 실내 움직임
      </label>
      <nav className={css.levels} aria-label="버전 2 건물 층별 소개">
        {buildingV2Floors.map(floor=><Link className={css.level} data-floor={floor.id} key={floor.id} href={buildingV2FloorUrl(floor.id,design.id)}>
          {"actor" in floor && <span className={css.actor} data-action={floor.actor} aria-hidden="true"><img src={`/klivebox/building-v2/${floor.actor}.webp`} alt=""/></span>}
          <span className={css.sign}><b>{floor.number}</b><strong>{floor.label}</strong><ArrowUpRight size={14} aria-hidden="true"/></span>
        </Link>)}
      </nav>
    </div>
    <footer className={css.homeFooter}>
      <Link href="/support/privacy">개인정보처리방침</Link><Link href="/support/terms">이용약관</Link><Link href="/business-info">사업자 정보</Link>
      {business && <span title={business}>{business}</span>}
    </footer>
  </main>;
}
