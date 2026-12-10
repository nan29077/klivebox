import type { Metadata } from "next";
import Link from "next/link";
import { ArrowRight, Ticket } from "lucide-react";
import BrandLogo from "@/components/shared/BrandLogo";
import { shareSlogan } from "@/lib/klivebox/storefrontDisplay";
import { redeemCoupon } from "./actions";
import css from "./coupon-entry.module.css";

export const metadata:Metadata={title:"셀러 쿠폰 입장",description:"셀러에게 받은 쿠폰을 입력해 공동구매 몰에 입장하세요."};

export default function CouponEntry({searchParams}:{searchParams:{error?:string}}) {
  return <div className={css.page}>
    <header className={css.header}><Link href="/" aria-label="K 라이브 박스 홈"><BrandLogo/></Link><Link href="/find-sellers/group">공동구매 셀러 찾기 <ArrowRight size={16}/></Link></header>
    <main className={css.main}>
      <div className={css.art}><img src="/klivebox/coupon-market.webp" alt="" fetchPriority="high"/><p>{shareSlogan}</p></div>
      <section className={css.sheet}><div className={css.icon}><Ticket size={24}/></div><h1>셀러 쿠폰 입장</h1>
        <p className={css.hint}>셀러가 보내 준 코드를 입력하면 해당 몰의 공동구매가를 확인할 수 있습니다.</p>
        <form action={redeemCoupon}>
          <label>셀러 쿠폰 코드<input name="code" required maxLength={32} autoCapitalize="characters" autoComplete="off" spellCheck={false} placeholder="받은 쿠폰 코드 입력"/></label>
          {searchParams.error && <p role="alert">사용 가능한 셀러 쿠폰을 확인해 주세요.</p>}
          <button>공동구매 몰로 이동 <ArrowRight size={18}/></button>
        </form>
        <Link className={css.browse} href="/find-sellers/group">공동구매 몰 둘러보기 <ArrowRight size={15}/></Link>
      </section>
    </main>
  </div>;
}
