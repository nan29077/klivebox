import type { CSSProperties } from "react";
import Link from "next/link";
import { ArrowUpRight } from "lucide-react";
import { mallTones, siteImage, type MallAppearance } from "@/lib/klivebox/siteImagery";
import css from "./mall-welcome.module.css";

export default function MallWelcome({ appearance, preview = false }: { appearance: MallAppearance; preview?: boolean }) {
  const theme = mallTones.find(tone => tone.id === appearance.tone) ?? mallTones[0];
  const Title = preview ? "strong" : "h1";
  const themeStyle = { "--welcome-paper": theme.paper, "--welcome-accent": theme.accent } as CSSProperties;
  return <section className={css.hero} style={themeStyle} data-layout={appearance.layout} data-preview={preview}>
    <img src={siteImage(appearance.image)} alt="" width={1440} height={810} fetchPriority={preview ? "auto" : "high"}/>
    <div className={css.copy}>
      <p className={css.label}>K 브랜드몰</p>
      <Title>{appearance.title}</Title>
      <p>{appearance.description}</p>
      {!preview && <nav aria-label="K 브랜드몰 바로가기"><Link href="/mall/products">전체 상품 <ArrowUpRight size={16}/></Link><Link href="/mall/join">초대 코드 등록</Link></nav>}
    </div>
  </section>;
}
