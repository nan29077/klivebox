import Link from "next/link";
import { ShoppingBag, UserRound } from "lucide-react";
import { shopPath } from "@/lib/klivebox/group";
import { groupLoginPath } from "@/lib/klivebox/groupAuth";

type Seller = { shopName:string; shopLogo:string|null; slug:string };
export function StoreBrand({ seller, href }: { seller:Seller; href:string }) {
  return <Link className="ks-brand" href={href}>
    {seller.shopLogo ? <img src={seller.shopLogo} alt=""/> : <span aria-hidden="true">{Array.from(seller.shopName.trim())[0] || "몰"}</span>}
    <b>{seller.shopName}</b>
  </Link>;
}
export function StoreHeader({ seller, invited, member, count }: {seller:Seller;invited:boolean;member:boolean;count:number}) {
  const path=shopPath(seller.slug);
  const query=invited?"?via=invite":"";
  return <header className="ks-header">
    <div className="ks-header-inner"><StoreBrand seller={seller} href={path+query}/>
      <nav aria-label="분양몰 메뉴">
        <Link href={member ? path+"/my"+query : groupLoginPath(seller.slug,invited,"my")}><UserRound size={19}/>{member ? "마이페이지" : "로그인"}</Link>
        <Link href={path+"/cart"+query}><ShoppingBag size={19}/>장바구니{count>0 && <b className="ks-bag-count">{count}</b>}</Link>
      </nav>
    </div>
  </header>;
}
export function StoreFooter({ seller }: {seller:Seller & {csHours?:string|null}}) {
  return <footer className="ks-footer"><b>{seller.shopName}</b>{seller.csHours && <span>고객센터 {seller.csHours}</span>}<Link href="/support/terms">이용약관</Link><Link href="/support/privacy">개인정보처리방침</Link></footer>;
}
