import Link from "next/link";
import { ArrowLeft, ArrowUpRight } from "lucide-react";
import LandingAccountActions from "./LandingAccountActions";
import { getLandingAccount } from "@/lib/klivebox/landingAccount";
import BrandLogo from "@/components/shared/BrandLogo";
import css from "./subpage.module.css";

// 건물형 메인에서 들어가는 서브 화면 공통 머리글. 메인과 같은 메뉴·톤(크림 배경, 딥그린 강조, 세리프 층 번호)을 쓴다.
const menu = [
  { href: "/find-sellers/live", label: "라이브 셀러" },
  { href: "/find-sellers/group", label: "공동구매 셀러" },
  { href: "/group", label: "쿠폰 입장" },
  { href: "/products", label: "상품" },
  { href: "/mall", label: "K 브랜드몰" },
];

export default async function SubPageHeader({ floor, title, current }: { floor: string; title: string; current?: string }) {
  const account = await getLandingAccount();
  return <>
    <header className={css.header}>
      <Link href="/" aria-label="K 라이브 박스 홈"><BrandLogo seasonal /></Link>
      <nav aria-label="서비스 메뉴">
        {menu.map((m) => <Link key={m.href} href={m.href} aria-current={current === m.href ? "page" : undefined}>{m.label}</Link>)}
      </nav>
      <LandingAccountActions account={account}/>
    </header>
    <div className={css.trail}>
      <Link href="/"><ArrowLeft size={14} aria-hidden="true" /> 건물로 돌아가기</Link>
      <span><b>{floor}</b>{title}</span>
    </div>
  </>;
}

/** 서브 화면 아래쪽 안내: 단계 3개 + 바로가기 버튼 */
export function SubPageGuide({ eyebrow, title, steps, actions }: {
  eyebrow: string;
  title: string;
  steps: { title: string; text: string }[];
  actions: { href: string; label: string; primary?: boolean }[];
}) {
  return <section className={css.guide} aria-label={title}>
    <div className={css.guideHead}><p>{eyebrow}</p><h2>{title}</h2></div>
    <ol>{steps.map((s, i) => <li key={s.title}><span>{String(i + 1).padStart(2, "0")}</span><b>{s.title}</b><p>{s.text}</p></li>)}</ol>
    <div className={css.guideActions}>{actions.map((a) => <Link key={a.href} href={a.href} className={a.primary ? css.primary : undefined}>{a.label} <ArrowUpRight size={15} aria-hidden="true" /></Link>)}</div>
  </section>;
}
