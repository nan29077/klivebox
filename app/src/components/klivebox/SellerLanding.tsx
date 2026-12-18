"use client";

import Link from "next/link";
import { ArrowDown, ArrowDownRight, ArrowUp, ArrowUpRight, ChevronRight, Radio } from "lucide-react";
import { useEffect, useRef, useState } from "react";
import LandingAccountActions from "./LandingAccountActions";
import LandingInquiry from "./LandingInquiry";
import LandingInfoLinks from "./LandingInfoLinks";
import type { LandingAccount } from "@/lib/klivebox/landingAccount";
import BrandLogo from "@/components/shared/BrandLogo";
import { SeasonLayer } from "@/components/shared/ThemeEffect";
import { siteImage, type LandingImages } from "@/lib/klivebox/siteImagery";
import s from "./landing.module.css";

const business = "/auth/login?for=business";
const join = "/auth/register?for=business&role=SELLER";
const scenes = [
  { id: "intro", label: "플랫폼 소개", category: "SELLER PLATFORM", title: ["라이브로 만나고,", "공구로 이어가다."], detail: "라이브 커머스 셀러와 공동구매 셀러를 위한 판매 플랫폼.", button: "셀러로 시작하기", href: business },
  { id: "live", label: "라이브 커머스", category: "LIVE COMMERCE", title: ["카메라가 켜지면,", "내 샵이 열린다."], detail: "방송할 상품을 고르고 주문을 확인하세요. 셀러 스튜디오에서 라이브 판매의 흐름을 이어가세요.", button: "라이브 셀러로 시작하기", href: join + "&sellerType=live" },
  { id: "group", label: "공동구매", category: "GROUP BUY", title: ["같이 사고 싶은", "이유를 만들다."], detail: "K 브랜드몰에서 고른 상품으로 나만의 몰을 꾸미세요. 추천 링크와 쿠폰으로 찾아온 고객에게 공동구매가를 제공하세요.", button: "공동구매 셀러로 시작하기", href: join + "&sellerType=group" },
  { id: "find-live", label: "라이브 셀러 찾기", category: "LIVE DISCOVERY", title: ["지금 방송 중인", "셀러를 만나세요."], detail: "관심 있는 셀러의 샵을 둘러보고, 방송 중이라면 시청 화면으로 바로 이동하세요.", button: "라이브 셀러 찾기", href: "/find-sellers/live" },
  { id: "find-group", label: "공동구매 셀러 찾기", category: "GROUP BUY DISCOVERY", title: ["우리 동네 장터처럼,", "취향에 맞는 몰."], detail: "셀러와 상품 이름으로 공동구매 몰을 찾아보세요. 몰마다 다른 상품과 진행 일정을 확인할 수 있어요.", button: "공동구매 셀러 찾기", href: "/find-sellers/group" },
  { id: "operations", label: "판매 운영", category: "SELLER OPERATIONS", title: ["주문이 들어온 순간부터", "배송과 정산까지."], detail: "셀러 대시보드에서 본사 상품을 고르고, 주문·송장·회원·정산을 관리하세요.", button: "셀러 대시보드 열기", href: business },
  { id: "partners", label: "파트너", category: "PARTNERS", title: ["좋은 상품 뒤엔,", "함께하는 사람이."], detail: "파트너와 에이전시는 소속 셀러의 활동을 한곳에서 확인하고 다음 판매를 함께 준비할 수 있어요.", button: "파트너로 시작하기", href: "/auth/register?for=business&role=PARTNER" },
  { id: "start", label: "시작하기", category: "GET STARTED", title: ["다음 판매의 주인공은", "바로 당신."], detail: "라이브 방송부터 첫 공동구매까지, 나에게 맞는 판매 방식으로 K 라이브 박스에서 시작하세요.", button: "셀러 가입하기", href: join },
] as const;
const num = (n: number) => String(n + 1).padStart(2, "0");

export default function SellerLanding({ images, account }: { images: LandingImages; account: LandingAccount }) {
  const frame = useRef<HTMLDivElement>(null);
  const [active, setActive] = useState(0);
  const [menu, setMenu] = useState(false);

  useEffect(() => {
    const root = frame.current;
    if (!root) return;
    const observer = new IntersectionObserver(entries => {
      for (const entry of entries) if (entry.isIntersecting) {
        const index = scenes.findIndex(scene => scene.id === entry.target.id);
        if (index >= 0) setActive(index);
      }
    }, { root, threshold: 0.52 });
    root.querySelectorAll("section").forEach(el => observer.observe(el));
    return () => observer.disconnect();
  }, []);

  function go(index: number) {
    setMenu(false);
    document.getElementById(scenes[index].id)?.scrollIntoView({
      behavior: window.matchMedia("(prefers-reduced-motion: reduce)").matches ? "instant" : "smooth"
    });
  }

  return (
    <main className={s.stage} onKeyDown={e => {
      if (e.key === "Escape") { setMenu(false); return; }
      if (e.altKey || e.ctrlKey || e.metaKey || e.shiftKey) return;
      const next = ["PageDown", "ArrowDown"].includes(e.key) ? Math.min(active + 1, scenes.length - 1)
        : ["PageUp", "ArrowUp"].includes(e.key) ? Math.max(active - 1, 0)
        : e.key === "Home" ? 0 : e.key === "End" ? scenes.length - 1 : null;
      if (next !== null) { e.preventDefault(); go(next); }
    }}>
      <header className={s.header}>
        <a href="#intro" aria-label="K 라이브 박스 첫 화면" onClick={e => { e.preventDefault(); go(0); }}>
          <BrandLogo seasonal tone="scroll" variant="dark" className={s.logo} />
        </a>
        <nav className={s.topnav} aria-label="서비스 메뉴">
          <Link href="/find-sellers/live">라이브 셀러 찾기</Link><Link href="/find-sellers/group">공동구매 셀러 찾기</Link>
          <Link href="/group">쿠폰 입장</Link><Link href="/mall">K 브랜드몰</Link>
        </nav>
        <div className={s.headerActions}>
          <button className={s.menuToggle} aria-expanded={menu} aria-controls="klb-menu" onClick={() => setMenu(!menu)}>메뉴</button>
          <LandingAccountActions account={account} dark/>
        </div>
        {menu && <nav className={s.mobileMenu} id="klb-menu" aria-label="섹션 선택">
          {scenes.map((scene, i) => <button key={scene.id} onClick={() => go(i)}>{scene.label}<ChevronRight size={16}/></button>)}
          <Link href="/find-sellers/live">라이브 셀러 찾기 ↗</Link><Link href="/find-sellers/group">공동구매 셀러 찾기 ↗</Link>
          <Link href="/group" style={{padding: 10}}>쿠폰 입장</Link><Link href="/mall" style={{padding: 10}}>K 브랜드몰</Link>
        </nav>}
      </header>
      <div ref={frame} className={s.scroll} tabIndex={0} aria-label="K 라이브 박스 서비스 소개">
        {scenes.map((scene, i) => {
          const Title = i === 0 ? "h1" : "h2";
          return <section id={scene.id} key={scene.id} className={s.panel} data-active={i === active} aria-labelledby={scene.id + "-title"}>
            <img className={s.photo} src={siteImage(images[scene.id])} alt="" fetchPriority={i === 0 ? "high" : "auto"} loading={i > 1 ? "lazy" : "eager"}/>
            <div className={s.wash}/>
            <div className={s.copy}>
              <p className={s.category}><Radio size={18} strokeWidth={2}/> {scene.category}</p>
              <Title id={scene.id + "-title"}>{scene.title[0]}<br/>{scene.title[1]}</Title>
              <p className={s.detail}>{scene.detail}</p>
              <div className={s.ctas}>
                <Link className={s.primary} href={account.signedIn && scene.href === business ? account.href : scene.href}>{scene.button}<ArrowUpRight size={20}/></Link>
                {i === 0 && <button className={s.explore} onClick={() => go(1)}>플랫폼 둘러보기 <ArrowDownRight size={16}/></button>}
              </div>
            </div>
            {scene.id === "start" && <footer className={s.legal}><LandingInfoLinks /></footer>}
          </section>;
        })}
      </div>
      <SeasonLayer layout="scroll" />
      <div className={s.dock}>
        <div className={s.counter} aria-hidden="true"><b key={active}>{num(active)}</b><span>/</span>{num(scenes.length - 1)}</div>
        <nav className={s.track} aria-label="페이지 바로가기">{scenes.map((scene, i) =>
          <button key={scene.id} className={active === i ? s.selected : undefined} aria-current={active === i ? "step" : undefined}
            aria-label={num(i) + " " + scene.label} onClick={() => go(i)}><i/><span>{scene.label}</span></button>
        )}</nav>
        <div className={s.arrows}>
          <button aria-label="이전 페이지" disabled={active === 0} onClick={() => go(active - 1)}><ArrowUp size={18}/></button>
          <button aria-label="다음 페이지" disabled={active === scenes.length - 1} onClick={() => go(active + 1)}><ArrowDown size={18}/></button>
        </div>
      </div>
      <LandingInquiry className={s.contact}/>
    </main>
  );
}
