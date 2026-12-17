import Link from "next/link";
import type { CSSProperties, ReactNode } from "react";
import { House, Radio, ShoppingBag, Store, Ticket } from "lucide-react";
import type { FooterSettings } from "@/lib/settings";
import type { LandingAccount } from "@/lib/klivebox/landingAccount";
import { regularDesign, regularUrl, previewUrl, type RegularId } from "@/lib/klivebox/regular";
import LandingInquiry from "./LandingInquiry";
import LandingInfoLinks from "./LandingInfoLinks";
import { landingInfoTheme } from "@/lib/klivebox/landingInfoTheme";
import { RegularHeader, RegularSlides } from "./RegularSlides";
import css from "./regular.module.css";

const shortcuts = [
  { label: "홈", page: "", Icon: House },
  { label: "라이브 셀러", page: "live-sellers", Icon: Radio },
  { label: "공동구매 셀러", page: "group-sellers", Icon: ShoppingBag },
  { label: "K 브랜드몰", page: "brand-mall", Icon: Store },
  { label: "쿠폰 입장", page: "coupon", Icon: Ticket },
];

type Props = {
  id: RegularId;
  preview?: RegularId;
  account: LandingAccount;
  footer: FooterSettings;
  current?: string;
  children?: ReactNode;
};

export default function RegularFrame({ id, preview, account, footer, current = "", children }: Props) {
  const design = regularDesign(id)!;
  const home = preview ? previewUrl(preview) : "/";
  const style = {
    "--paper": design.paper,
    "--ink": design.ink,
    "--accent": design.accent,
    "--radius": design.radius + "px",
  } as CSSProperties;
  const business = [footer.companyName, footer.bizNum && "사업자등록번호 " + footer.bizNum]
    .filter(Boolean)
    .join(" · ");
  const legal = (
    <footer className={css.legal}>
      <LandingInfoLinks theme={landingInfoTheme({ layout: "regular", regular: id })} />
      {business && <span>{business}</span>}
    </footer>
  );
  return (
    <main className={css.frame} style={style} data-regular={id} data-home={!current} data-dark={design.dark}>
      <RegularHeader {...{ account, id, home, current, preview }}>{legal}</RegularHeader>
      {current ? (
        <>
          {children}
          {legal}
        </>
      ) : (
        <RegularSlides id={id} preview={preview}>
          {legal}
        </RegularSlides>
      )}
      <LandingInquiry className={css.inquiry} />
      <nav className={css.dock} aria-label="주요 메뉴">
        {shortcuts.map(({ page, Icon, label }) =>
          !page && !current ? (
            <a key={page} href={home} aria-current="page">
              <Icon size={20} strokeWidth={1.8} aria-hidden="true" />
              {label}
            </a>
          ) : (
            <Link
              key={page}
              aria-current={page === current ? "page" : undefined}
              href={page ? regularUrl(page, preview) : home}
            >
              <Icon size={20} strokeWidth={1.8} aria-hidden="true" />
              {label}
            </Link>
          ),
        )}
      </nav>
    </main>
  );
}
