import type { CSSProperties } from "react";
import { siteImage } from "@/lib/klivebox/siteImagery";
import Link from "next/link";
import { ArrowUpRight, Radio, ShoppingBag } from "lucide-react";
import LandingInquiry from "./LandingInquiry";
import LandingInfoLinks from "./LandingInfoLinks";
import { landingInfoTheme } from "@/lib/klivebox/landingInfoTheme";
import MobileHomeLock from "./MobileHomeLock";
import LandingAccountActions from "./LandingAccountActions";
import type { LandingAccount } from "@/lib/klivebox/landingAccount";
import BrandLogo from "@/components/shared/BrandLogo";
import { SeasonLayer } from "@/components/shared/ThemeEffect";
import type { FooterSettings } from "@/lib/settings";
import { buildingDesigns, facadeHeight, facadeImage, sideImage, type MainConcept } from "@/lib/klivebox/mainConcept";
import BuildingActivity from "./BuildingActivity";
import css from "./building.module.css";

const floors = [
  { number: "7F", title: "셀러·파트너 가입", description: "판매 방식에 맞춰 비즈니스를 시작하세요", href: "/auth/register?for=business" },
  { number: "6F", title: "셀러 쿠폰 입장", description: "받은 쿠폰으로 공동구매가 열기", href: "/group" },
  { number: "5F", title: "K 브랜드몰", description: "본사가 운영하는 공식 몰", href: "/mall" },
  { number: "4F", title: "상품 보기", description: "라이브·공동구매에 소개되는 상품", href: "/products" },
  { number: "3F", title: "공동구매 셀러 찾기", description: "취향에 맞는 셀러의 공동구매 몰", href: "/find-sellers/group" },
  { number: "2F", title: "라이브 셀러 찾기", description: "셀러의 샵과 현재 방송", href: "/find-sellers/live" },
  { number: "1F", title: "K 라이브 박스 소개", description: "라이브 커머스와 공동구매 셀러 플랫폼", href: "/site-preview" },
];

export default function BuildingLanding({ concept, footer, account }: { concept: MainConcept; footer: FooterSettings; account: LandingAccount }) {
  const design = buildingDesigns.find(option => option.id === concept.building) ?? buildingDesigns[0];
  const style = { "--facade-accent": design.color, "--side-image": `url("${sideImage(concept.side)}")`, "--facade-ratio": design.width / facadeHeight } as CSSProperties;
  const business = [footer.companyName, footer.bizNum && `사업자등록번호 ${footer.bizNum}`].filter(Boolean).join(" · ");

  return <main data-home-lock className={css.scene} data-building={design.id} style={style}>
    <MobileHomeLock/>
    <header className={css.header}>
      <Link href="/" aria-label="K 라이브 박스 홈"><BrandLogo seasonal tone={`building-${design.id}`} /></Link>
      <nav aria-label="서비스 메뉴">
        <Link href="/find-sellers/live">라이브 셀러</Link>
        <Link href="/find-sellers/group">공동구매 셀러</Link>
        <Link href="/group">쿠폰 입장</Link>
        <Link href="/products">상품</Link>
        <Link href="/live">라이브</Link>
      </nav>
      <LandingAccountActions account={account}/>
    </header>

    <h1 className="sr-only">K 라이브 박스</h1>
    <div className={css.plaza}>
      <SeasonLayer layout="building" />
      <div className={css.building}>
        <img className={css.facadeImage} src={facadeImage(design.id)} width={design.width} height={facadeHeight} alt={`${design.name} 건물 외관`} fetchPriority="high" />
        {design.activity && <BuildingActivity />}

        {/* 셀러 찾기 바로가기: PC는 건물 왼쪽 여백, 좁은 화면은 건물 아래쪽에 겹쳐 둔다 */}
        <nav className={css.finder} aria-label="셀러 찾기">
          <p className={css.finderTitle}><span>FIND</span>셀러 찾기</p>
          <Link className={css.finderCard} href="/find-sellers/live" data-kind="live">
            <img src={siteImage("live-lane", true)} alt="" loading="lazy" />
            <span className={css.finderIcon}><Radio size={16} aria-hidden="true" /></span>
            <span className={css.finderText}><strong>라이브 셀러 찾기</strong><small>방송 중이면 바로 라이브로</small></span>
            <ArrowUpRight className={css.finderArrow} size={16} aria-hidden="true" />
          </Link>
          <Link className={css.finderCard} href="/find-sellers/group" data-kind="group">
            <img src={siteImage("group-lane", true)} alt="" loading="lazy" />
            <span className={css.finderIcon}><ShoppingBag size={16} aria-hidden="true" /></span>
            <span className={css.finderText}><strong>공구 셀러 찾기</strong><small>셀러의 공구몰로 바로</small></span>
            <ArrowUpRight className={css.finderArrow} size={16} aria-hidden="true" />
          </Link>
        </nav>

        <div className={css.directory}>
          <Link className={css.level} href="/auth/register?for=business&role=SELLER">
            <span className={`${css.sign} ${css.roofSign}`}>
              <span className={css.floorNumber}>RF</span>
              <span className={css.signText}><strong>셀러로 시작하기</strong><small>K 라이브 박스 루프탑</small></span>
              <ArrowUpRight className={css.arrow} size={17} aria-hidden="true" />
            </span>
          </Link>
          <nav aria-label="건물 층별 서비스">
            {floors.map(({ number, title, description, href }) => <Link className={css.level} href={href} key={number}>
              <span className={css.sign}>
                <span className={css.floorNumber}>{number}</span>
                <span className={css.signText}><strong>{title}</strong><small>{description}</small></span>
                <ArrowUpRight className={css.arrow} size={16} aria-hidden="true" />
              </span>
            </Link>)}
          </nav>
        </div>
      </div>
    </div>

    <LandingInquiry className={css.contact}/>
    <footer className={css.legal} id="business">
      <LandingInfoLinks theme={landingInfoTheme(concept)} />
      {business && <span title={business}>{business}</span>}
    </footer>
  </main>;
}
