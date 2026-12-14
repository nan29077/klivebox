import Link from "next/link";
import { ArrowUpRight } from "lucide-react";
import { siteImage, type SiteImage } from "@/lib/klivebox/siteImagery";
import css from "./showroom-links.module.css";

const links = [
  { href: "/find-sellers/live", label: "라이브 셀러", description: "지금 방송 중인 셀러와 판매 상품을 찾아요.", image: "live-lane" },
  { href: "/find-sellers/group", label: "공동구매 셀러", description: "셀러마다 다른 공동구매 상품과 마감 일정을 확인해요.", image: "group-lane" },
  { href: "/group", label: "셀러 쿠폰 입장", description: "받은 코드로 셀러 몰에 들어가 공동구매가를 확인해요.", image: "ticket" },
  { href: "/mall", label: "K 브랜드몰", description: "본사가 고른 뷰티·리빙·푸드 상품을 둘러봐요.", image: "brand-house" },
] as const;

export function ShowroomIntro({ image, title, detail }: { image: SiteImage; title: string; detail: string }) {
  return <section className={css.intro}>
    <img src={siteImage(image)} alt="" width={1440} height={810} fetchPriority="high"/>
    <div><h1>{title}</h1><p>{detail}</p></div>
  </section>;
}

export default function ShowroomLinks({ current, imageFor }: { current?: string; imageFor?: (href:string)=>string | undefined }) {
  return <section className={css.section}>
    <h2>다른 쇼룸 둘러보기</h2>
    <div className={css.grid}>{links.filter(link => link.href !== current).map(link =>
      <Link className={css.card} key={link.href} href={link.href}>
        <img src={imageFor?.(link.href) ?? siteImage(link.image, true)} loading="lazy" alt="" width={336} height={189}/>
        <span><strong>{link.label} <ArrowUpRight size={16} aria-hidden="true"/></strong><small>{link.description}</small></span>
      </Link>
    )}</div>
  </section>;
}
