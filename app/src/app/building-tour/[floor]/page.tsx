import { firstParams } from "@/lib/firstParams";
import Link from "next/link";
import type { Metadata } from "next";
import type { CSSProperties } from "react";
import { notFound } from "next/navigation";
import { ArrowLeft, ArrowUpRight } from "lucide-react";
import LandingAccountActions from "@/components/klivebox/LandingAccountActions";
import { getLandingAccount } from "@/lib/klivebox/landingAccount";
import BrandLogo from "@/components/shared/BrandLogo";
import ShowroomLinks from "@/components/klivebox/ShowroomLinks";
import { buildingV2Designs, buildingV2FloorUrl, buildingV2Image, findBuildingV2 } from "@/lib/klivebox/buildingV2";
import { buildingV2Floors, floorQuestions } from "@/lib/klivebox/buildingV2Floors";
import { getFooterSettings, getSettingsMap } from "@/lib/settings";
import { auth } from "@/lib/auth";
import { regularDesign, regularUrl } from "@/lib/klivebox/regular";
import RegularFrame from "@/components/klivebox/RegularFrame";
import LandingInfoLinks from "@/components/klivebox/LandingInfoLinks";
import { landingInfoTheme } from "@/lib/klivebox/landingInfoTheme";
import RegularDetail from "@/components/klivebox/RegularDetail";
import { mainConceptKey, parseMainConcept } from "@/lib/klivebox/mainConcept";
import { siteImage } from "@/lib/klivebox/siteImagery";
import { shareCard } from "@/lib/klivebox/shareMetadata";
import SellerFinder, { readFinderQuery } from "@/components/klivebox/SellerFinder";
import css from "@/components/klivebox/building-v2.module.css";

export function generateMetadata({ params }: { params: { floor: string } }): Metadata {
  const floor = buildingV2Floors.find(item=>item.id===params.floor);
  return floor ? { title: floor.label, ...shareCard(floor.label, floor.lead) } : {};
}

export default async function BuildingFloorPage({ params, searchParams }: { params: { floor: string }; searchParams: { design?: string; preview?: string; q?: string; on?: string; page?: string } }) {
  searchParams = firstParams(searchParams);
  const floor = buildingV2Floors.find(item=>item.id===params.floor);
  if (!floor) notFound();
  const [settings, account] = await Promise.all([getSettingsMap(), getLandingAccount()]);
  const saved = parseMainConcept(settings[mainConceptKey]);
  const preview = regularDesign(searchParams.preview)?.id;
  if (searchParams.preview !== undefined) {
    const session = await auth();
    if (!preview || session?.user.role !== "SUPER_ADMIN" || session.user.mfaRequired) notFound();
  }
  const regular = preview ?? (saved.layout==="regular" && !searchParams.design ? saved.regular : null);
  const design = findBuildingV2(searchParams.design) ?? findBuildingV2(saved.v2) ?? buildingV2Designs[0];
  // 2F 라이브 셀러·3F 공동구매 셀러 층은 셀러 검색과 목록을 바로 보여 준다.
  const finderKind = floor.id === "live-sellers" ? "live" : floor.id === "group-sellers" ? "group" : null;
  const finder = finderKind ? await readFinderQuery(finderKind, searchParams) : null;
  const actions = floor.actions.map(action=>account.signedIn && action.href.startsWith("/auth/login") ? { href: account.href, label: `${account.label}로 가기` } : action);
  if (regular) return <RegularFrame id={regular} account={account} current={floor.id} preview={preview} footer={await getFooterSettings()}>
    <RegularDetail id={regular} floor={floor} actions={actions} preview={preview}>
      {finder && <SellerFinder data={finder} path={regularUrl(floor.id)} keep={preview ? {preview} : {}}
        tabHref={kind=>regularUrl(kind==="live"?"live-sellers":"group-sellers",preview)+"#seller-finder"}/>}
    </RegularDetail>
  </RegularFrame>;
  const keep = { design: design.id };
  // 이미 로그인했으면 "셀러 로그인" 대신 내 대시보드로 보낸다(로그인 화면에서 '이미 로그인되어 있어요'만 보게 되지 않게, 2026-12-13)
  const style = { "--v2-paper": design.paper, "--v2-accent": design.accent } as CSSProperties;
  return <main className={css.tour} style={style}>
    <header className={css.homeHeader}><Link href="/" aria-label="K 라이브 박스 홈"><BrandLogo seasonal tone={`v2-${design.id}`}/></Link><LandingAccountActions account={account}/></header>
    <div className={css.tourInner}>
      <Link className={css.backToBuilding} href="/"><ArrowLeft size={15} aria-hidden="true"/> 건물 전체 보기</Link>
      <nav className={css.tourNav} aria-label="다른 층 둘러보기">{buildingV2Floors.map(item=><Link key={item.id} href={buildingV2FloorUrl(item.id, design.id)} aria-current={item===floor ? "page" : undefined}><b>{item.number}</b> {item.label}</Link>)}</nav>
      <section className={css.tourHero}>
        <img src={siteImage(floor.image)} alt="" width={1440} height={810} fetchPriority="high"/>
        <div><span className={css.tourTag}>{floor.number} · {floor.label}</span><h1>{floor.title}</h1><p>{floor.lead}</p>
          <div className={css.tourActions}>{actions.map(action=><Link key={action.href} href={action.href}>{action.label} <ArrowUpRight size={16} aria-hidden="true"/></Link>)}</div>
        </div>
      </section>
      {finder && <section className={css.tourFinder} aria-label={floor.label + " 찾기"}>
        <SellerFinder data={finder} path={"/building-tour/" + floor.id} keep={keep}
          tabHref={kind => buildingV2FloorUrl(kind === "live" ? "live-sellers" : "group-sellers", design.id) + "#seller-finder"}/>
      </section>}
      <section className={css.tourGuide}>
        <h2>{floor.label} 이용 안내</h2>
        <div>{floor.features.map(([title, description])=><article key={title}><h3>{title}</h3><p>{description}</p></article>)}</div>
      </section>
      <section className={css.context}>
        <img src={buildingV2Image(design.id, "thumb")} width={400} height={225} alt="" loading="lazy"/>
        <div><h2>{design.name}의 다른 층</h2><p>층을 옮겨 또 다른 판매 채널과 쇼룸을 만나 보세요.</p>
          <nav aria-label="쇼룸 이동">{buildingV2Floors.filter(item=>item!==floor && ["about","live-sellers","group-sellers","brand-mall"].includes(item.id)).map(item=><Link key={item.id} href={buildingV2FloorUrl(item.id,design.id)}>{item.number} {item.label} ↗</Link>)}</nav>
        </div>
      </section>
      <section className={css.tourFaq}>
        <h2>자주 묻는 질문</h2>
        {floorQuestions[floor.id].map(([question,answer])=><details key={question}><summary>{question}</summary><p>{answer}</p></details>)}
      </section>
      <ShowroomLinks current={floor.actions[0].href}/>
    </div>
    <footer className={css.homeFooter}>
      <LandingInfoLinks theme={landingInfoTheme({ layout: "building-v2", v2: design.id })} />
    </footer>
  </main>;
}
