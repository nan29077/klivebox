import type { Metadata } from "next";
import Link from "next/link";
import { ArrowRight, Ticket } from "lucide-react";
import SubPageHeader, { SubPageGuide } from "@/components/klivebox/SubPageHeader";
import ShowroomLinks from "@/components/klivebox/ShowroomLinks";
import { siteImage } from "@/lib/klivebox/siteImagery";
import { shareCard } from "@/lib/klivebox/shareMetadata";
import { shareImage, shareSlogan } from "@/lib/klivebox/storefrontDisplay";
import { redeemCoupon } from "./actions";
import css from "./coupon-entry.module.css";

export function generateMetadata(): Metadata {
  const title = "셀러 쿠폰 입장";
  return { title, ...shareCard(title, "셀러에게 받은 쿠폰으로 작은 공동구매 상점에 입장해요.", shareImage) };
}

export default function CouponEntry({searchParams}:{searchParams:{error?:string}}) {
  return <div className={css.page}>
    <SubPageHeader floor="6F" title="셀러 쿠폰 입장" current="/group"/>
    <main className={css.main}>
      <div className={css.art}><img src={siteImage("ticket")} alt="" fetchPriority="high"/><p>{shareSlogan}</p></div>
      <section className={css.sheet}><div className={css.icon}><Ticket size={24}/></div><h1>셀러 쿠폰 입장</h1>
        <p className={css.hint}>셀러가 보내 준 코드를 입력하면 해당 몰의 공동구매가를 확인할 수 있습니다.</p>
        <form action={redeemCoupon}>
          <label>셀러 쿠폰 코드<input name="code" required maxLength={32} autoCapitalize="characters" autoComplete="off" spellCheck={false} placeholder="받은 쿠폰 코드 입력"/></label>
          {searchParams.error && <p role="alert">사용 가능한 셀러 쿠폰을 확인해 주세요.</p>}
          <button>공동구매 몰로 이동 <ArrowRight size={18}/></button>
        </form>
        <Link className={css.browse} href="/find-sellers/group">쿠폰이 없다면 공동구매 몰 둘러보기 <ArrowRight size={15}/></Link>
        <ul className={css.notes}>
          <li>쿠폰 코드는 영문·숫자 18자리이고, 대소문자는 구분하지 않아요.</li>
          <li>몰에서 처음 로그인하면 그 셀러 몰의 회원이 돼요. 다른 셀러 몰은 따로 입장해요.</li>
          <li>코드가 맞지 않으면 쿠폰을 보낸 셀러에게 다시 확인해 주세요.</li>
        </ul>
      </section>
    </main>
    <div className={css.guideWrap}>
      <SubPageGuide eyebrow="Coupon guide" title="쿠폰 하나로 셀러의 공동구매가를 열어요"
        steps={[
          {title:"셀러에게 쿠폰 받기",text:"라이브 방송, SNS, 문자로 셀러가 보내 준 쿠폰 코드를 확인해요."},
          {title:"코드 입력하고 입장",text:"위 칸에 코드를 넣으면 그 셀러의 공동구매 몰로 바로 이동해요."},
          {title:"공동구매가로 주문",text:"몰 회원으로 로그인하면 일반 가격보다 낮은 공동구매가로 주문할 수 있어요."},
        ]}
        actions={[{href:"/find-sellers/group",label:"공동구매 셀러 찾기",primary:true},{href:"/products",label:"상품 둘러보기"},{href:"/auth/register?for=business&role=SELLER",label:"공동구매 셀러로 입점"}]}/>
      <ShowroomLinks current="/group"/>
    </div>
  </div>;
}
