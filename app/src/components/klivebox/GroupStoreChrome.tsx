import Link from "next/link";
import { CalendarDays, Flame, House, LayoutGrid, ShoppingBag, Ticket, UserRound } from "lucide-react";
import { shopPath } from "@/lib/klivebox/group";
import { groupLoginPath } from "@/lib/klivebox/groupAuth";
import { preferredProfileImage } from "@/lib/accountAvatars";
import BrandLogo from "@/components/shared/BrandLogo";
import StoreIdentity from "./StoreIdentity";

type Seller = {
  shopName: string; shopLogo: string | null; slug: string; shopDescription?: string | null;
  user?: { avatar?: string | null; image?: string | null };
};
type StoreNavProps = { seller: Seller; invited: boolean; member: boolean; count: number };

export function storePortrait(seller: Seller) {
  return preferredProfileImage(null, seller.user?.avatar, seller.user?.image) ?? preferredProfileImage(seller.shopLogo);
}

function storeLinks({ seller, invited, member }: StoreNavProps) {
  const path = shopPath(seller.slug);
  const query = invited ? "?via=invite" : "";
  return {
    home: path + query,
    account: member ? path + "/my" + query : groupLoginPath(seller.slug, invited, "my"),
    cart: path + "/cart" + query,
  };
}

export function StoreBrand({ seller, href }: { seller: Seller; href: string }) {
  const image = seller.shopLogo || storePortrait(seller);
  return <Link className="ks-brand" href={href}>
    {image ? <img src={image} alt=""/> : <span aria-hidden="true">{Array.from(seller.shopName.trim())[0] || "몰"}</span>}
    <b>{seller.shopName}</b>
  </Link>;
}

export function StoreHeader(props: StoreNavProps) {
  const links = storeLinks(props);
  return <header className="ks-header">
    <div className="ks-header-inner">
      <div className="ks-header-name"><Link href="/" aria-label="K 라이브 박스 홈"><BrandLogo symbolOnly className="h-7 w-7"/></Link><Link href={links.home} className="ks-header-title">{props.seller.shopName}</Link></div>
      <nav aria-label="분양몰 메뉴">
        <Link href={links.account}><UserRound size={19} aria-hidden="true"/>{props.member ? "마이페이지" : "로그인"}</Link>
        <Link href={links.cart}><ShoppingBag size={19} aria-hidden="true"/>장바구니{props.count > 0 && <b className="ks-bag-count">{props.count}</b>}</Link>
      </nav>
    </div>
  </header>;
}

export function StoreWelcome(props: StoreNavProps) {
  const links = storeLinks(props);
  return <StoreIdentity name={props.seller.shopName} image={storePortrait(props.seller)} description={props.seller.shopDescription}>
    <nav className="ks-identity-actions" aria-label="쇼핑 카테고리 바로가기">
      <a href="#store-today"><CalendarDays size={17} aria-hidden="true"/>오늘의 공구</a>
      <a href="#shop-list"><LayoutGrid size={17} aria-hidden="true"/>전체 상품</a>
      <a href="#store-coupon"><Ticket size={17} aria-hidden="true"/>{props.invited ? "쿠폰 적용 중" : "쿠폰 입장"}</a>
      <Link href={links.account}><UserRound size={17} aria-hidden="true"/>{props.member ? "마이페이지" : "로그인"}</Link>
    </nav>
  </StoreIdentity>;
}

export function StoreQuickMenu(props: StoreNavProps) {
  const links = storeLinks(props);
  const menu = [
    { href: links.home, label: "몰 홈", Icon: House },
    { href: links.home + "#store-today", label: "오늘 공구", Icon: CalendarDays },
    { href: links.home + "#store-week", label: "이번 주 인기", Icon: Flame },
    { href: links.home + "#store-coupon", label: "쿠폰", Icon: Ticket },
    { href: links.cart, label: "장바구니", Icon: ShoppingBag, count: props.count },
    { href: links.account, label: props.member ? "마이페이지" : "로그인", Icon: UserRound },
  ];
  return <nav className="ks-quick-rail" aria-label="공동구매몰 빠른 메뉴">
    {menu.map(({ href, label, Icon, count }) => <Link key={label} href={href}>
      <Icon size={18} aria-hidden="true"/><span>{label}</span>{Boolean(count) && <small>{count}</small>}
    </Link>)}
  </nav>;
}

export function StoreFooter({ seller }: { seller: Seller & { csHours?: string | null } }) {
  return <footer className="ks-footer"><b>{seller.shopName}</b>{seller.csHours && <span>고객센터 {seller.csHours}</span>}<Link href="/support/terms">이용약관</Link><Link href="/support/privacy">개인정보처리방침</Link></footer>;
}
