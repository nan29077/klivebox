// 공동구매 몰인몰 첫 화면을 채우는 구획들. 모든 숫자는 실제 진열 상품과 몰 설정에서 계산한다.
import Link from "next/link";
import { BadgeCheck, Clock3, PackageCheck, ReceiptText, Store, Ticket, TimerReset, Truck, UsersRound } from "lucide-react";
import type { GroupProduct } from "@/lib/klivebox/groupCatalog";
import { priceText } from "@/lib/klivebox/storefrontDisplay";
import CampaignStatus from "@/components/klivebox/CampaignStatus";

const DAY = 86_400_000;
const won = (n: number) => n.toLocaleString("ko-KR");

export function StoreHighlights({ products, now, freeShipping, invited }: { products: GroupProduct[]; now: number; freeShipping: number; invited: boolean }) {
  const active = products.filter(p => p.available);
  const closing = active.filter(p => p.ends - now < DAY).length;
  const joined = products.reduce((sum, p) => sum + p.reserved, 0);
  const best = active.reduce((max, p) => Math.max(max, discountRate(p)), 0);
  const stats = [
    { label: "진행 중인 공동구매", value: won(active.length) + "개" },
    { label: "24시간 안에 마감", value: won(closing) + "개" },
    { label: "함께 주문한 수량", value: won(joined) + "개" },
    { label: invited ? "최대 할인" : "공동구매가 최대 할인", value: best > 0 ? best + "%" : "쿠폰 입장 시" },
  ];
  const perks = [
    { icon: BadgeCheck, title: "본사 확인 상품", text: "K 브랜드몰 본사가 등록한 공동구매 상품만 진열해요." },
    { icon: ReceiptText, title: "일반가는 인터넷 최저가", text: "본사가 확인한 최저가를 기준으로 공동구매가를 정해요." },
    { icon: TimerReset, title: "마감·수량 실시간 공개", text: "남은 시간과 수량을 모든 몰이 함께 보고 있어요." },
    { icon: Truck, title: freeShipping > 0 ? priceText(freeShipping) + " 이상 무료배송" : "주문 시 배송비 안내", text: "배송비는 결제 전 화면에서 최종 확인할 수 있어요." },
  ];
  return <section className="ks-highlights" aria-label="공동구매 현황과 혜택">
    <dl className="ks-stats">{stats.map(s => <div key={s.label}><dt>{s.label}</dt><dd>{s.value}</dd></div>)}</dl>
    <ul className="ks-perks">{perks.map(({ icon: Icon, title, text }) => <li key={title}><Icon size={22} aria-hidden="true" /><div><b>{title}</b><p>{text}</p></div></li>)}</ul>
  </section>;
}

export function StoreSpotlight({ product, href, now, invited }: { product: GroupProduct; href: string; now: number; invited: boolean }) {
  const price = product.choices[0]?.price;
  return <section className="ks-spotlight" aria-label="셀러 추천">
    <img src={product.image || "/no-image.png"} alt="" loading="lazy"/>
    <div>
      <p className="ks-eyebrow">셀러가 고른 오늘의 상품</p>
      <h2>{product.name}</h2>
      {price !== undefined && <p className="ks-price">{priceText(price)} <small>{invited ? "공동구매가" : "일반가"}</small></p>}
      <CampaignStatus limit={product.limit} reserved={product.reserved} starts={product.starts} ends={product.ends} initialNow={now}/>
      <Link href={href} className="ks-button">상품과 옵션 보기 ↗</Link>
    </div>
  </section>;
}

export function CategoryTiles({ products, href }: { products: GroupProduct[]; href: (category: string) => string }) {
  const counts = new Map<string, { name: string; count: number; image: string | null }>();
  for (const p of products) {
    const row = counts.get(p.category.slug) ?? { name: p.category.name, count: 0, image: p.image };
    row.count += 1;
    counts.set(p.category.slug, row);
  }
  if (counts.size < 2) return null;
  return <section className="ks-section">
    <div className="ks-section-head"><h2>카테고리별 공동구매</h2><p>필요한 상품을 분류별로 모아 봤어요.</p></div>
    <div className="ks-categories">{[...counts.entries()].sort((a, b) => b[1].count - a[1].count).map(([slug, c]) =>
      <Link key={slug} href={href(slug)}>
        <img src={c.image || "/no-image.png"} alt="" loading="lazy" />
        <span><b>{c.name}</b><small>{c.count}개 진행</small></span>
      </Link>)}
    </div>
  </section>;
}

export function discountRate(p: GroupProduct) {
  const c = p.choices[0];
  return c && c.regular > c.price ? Math.floor(((c.regular - c.price) / c.regular) * 100) : 0;
}

export function ProductCard({ product: p, now, href, invited, rank }: { product: GroupProduct; now: number; href: string; invited: boolean; rank?: number }) {
  const choice = p.choices[0];
  const rate = discountRate(p);
  const leftRatio = p.limit ? p.left / p.limit : 1;
  const badge = !p.available ? null : p.ends - now < DAY ? "오늘 마감" : leftRatio <= 0.15 ? "마감 임박" : now - new Date(p.createdAt).getTime() < 2 * DAY ? "새로 열림" : null;
  return <Link className="ks-card" href={href}>
    <div className="ks-card-media">
      <img src={p.image || "/no-image.png"} alt="" loading="lazy" />
      {rank && <span className="ks-rank" aria-label={`인기 ${rank}위`}>{rank}</span>}
      {badge && <span className="ks-badge">{badge}</span>}
      {!p.available && <span className="ks-closed">{p.starts !== null && p.starts > now ? "판매 예정" : p.ends <= now ? "마감" : "준비 수량 소진"}</span>}
    </div>
    <div>
      <small>{p.brand || p.category.name}</small><h3>{p.name}</h3>
      {choice ? <p className="ks-price">
        {invited && rate > 0 && <em>{rate}%</em>}{priceText(choice.price)}
        {invited && rate > 0 && <s>{priceText(choice.regular)}</s>}
        {p.available && !invited && <small>일반가</small>}
      </p> : <p className="ks-price">가격 확인 중</p>}
      {!invited && p.available && <p className="ks-hint"><Ticket size={13} aria-hidden="true" />쿠폰으로 입장하면 공동구매가 적용</p>}
      <CampaignStatus limit={p.limit} reserved={p.reserved} starts={p.starts} ends={p.ends} initialNow={now} />
    </div>
  </Link>;
}

export function HowItWorks({ invited }: { invited: boolean }) {
  const steps = [
    { icon: Ticket, title: "쿠폰·초대 링크로 입장", text: invited ? "지금 공동구매가로 보고 있어요." : "셀러에게 받은 쿠폰 코드나 링크로 들어오면 공동구매가가 열려요." },
    { icon: UsersRound, title: "몰 회원으로 로그인", text: "처음 로그인하면 이 몰의 구매 회원으로 가입돼요." },
    { icon: Clock3, title: "마감 전에 주문", text: "모든 몰이 같은 수량을 나눠 쓰므로 일찍 주문할수록 좋아요." },
    { icon: PackageCheck, title: "주문·배송 확인", text: "마이페이지에서 주문 상태와 배송을 확인해요." },
  ];
  return <section className="ks-section ks-steps-wrap">
    <div className="ks-section-head"><h2>공동구매는 이렇게 진행돼요</h2></div>
    <ol className="ks-steps">{steps.map(({ icon: Icon, title, text }, i) =>
      <li key={title}><span className="ks-step-no">{String(i + 1).padStart(2, "0")}</span><Icon size={24} aria-hidden="true" /><b>{title}</b><p>{text}</p></li>)}
    </ol>
  </section>;
}

export function SellerIntro({ seller, invited, loginHref, member }: { seller: { shopName: string; shopLogo: string | null; shopDescription?: string | null; csHours?: string | null }; invited: boolean; loginHref: string; member: boolean }) {
  return <section className="ks-section">
    <div className="ks-seller">
      <div className="ks-seller-mark">{seller.shopLogo ? <img src={seller.shopLogo} alt="" /> : <Store size={34} aria-hidden="true" />}</div>
      <div>
        <p className="ks-eyebrow">이 몰을 운영하는 셀러</p>
        <h2>{seller.shopName}</h2>
        <p>{seller.shopDescription || `${seller.shopName}에서 고른 공동구매 상품을 이웃과 함께 더 알뜰하게 만나 보세요.`}</p>
        {seller.csHours && <p className="ks-seller-cs">고객센터 {seller.csHours}</p>}
      </div>
      {!member && <Link className="ks-button" href={loginHref}>{invited ? "로그인하고 공동구매 참여" : "구매 회원 로그인"}</Link>}
    </div>
  </section>;
}

export function StoreFaq({ freeShipping }: { freeShipping: number }) {
  const items = [
    { q: "공동구매가는 누구에게 적용되나요?", a: "셀러에게 받은 쿠폰 코드나 초대 링크로 입장한 경우 이 몰에서 공동구매가가 적용돼요. 그 외에는 일반가로 보여요." },
    { q: "마감 시간이 지나거나 수량이 다 팔리면요?", a: "남은 시간이 끝나거나 준비 수량이 모두 주문되면 더 이상 주문할 수 없어요. 다른 몰에서 주문한 수량도 함께 계산돼요." },
    { q: "배송비는 어떻게 되나요?", a: freeShipping > 0 ? `상품 금액이 ${priceText(freeShipping)} 이상이면 무료배송이고, 그보다 적으면 결제 화면에 표시되는 배송비가 붙어요.` : "결제 화면에서 상품별 배송비를 확인할 수 있어요." },
    { q: "다른 몰이나 메인 사이트 계정으로 로그인되나요?", a: "이 몰의 로그인은 메인 사이트와 따로 관리돼요. 처음 로그인하면 이 몰의 구매 회원으로 가입되고 주문·장바구니도 이 몰 안에서만 보여요." },
  ];
  return <section className="ks-section">
    <div className="ks-section-head"><h2>자주 묻는 질문</h2></div>
    <div className="ks-faq">{items.map(i => <details key={i.q}><summary>{i.q}</summary><p>{i.a}</p></details>)}</div>
  </section>;
}

export function EmptyStore({ name }: { name: string }) {
  return <div className="ks-empty ks-empty-rich">
    <PackageCheck size={36} aria-hidden="true" />
    <b>{name}에서 다음 공동구매를 준비하고 있어요</b>
    <p>새 공동구매가 열리면 이곳에 바로 보여요. 셀러에게 받은 쿠폰이 있다면 위에서 먼저 등록해 두세요.</p>
  </div>;
}
