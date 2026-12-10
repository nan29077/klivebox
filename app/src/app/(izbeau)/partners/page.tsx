import { redirect } from "next/navigation";
import { BRAND_ACCOUNTS_ENABLED } from "@/lib/accountLabels";
import Link from "next/link";
import { getIzbeauSettings } from "@/lib/izbeau/settings";
import "@/components/izbeau/partners.css";
export const metadata = { title: "파트너 가입" };
export default async function Partners() {
  // 2026-11-23 K 라이브 박스·K 브랜드몰은 브랜드사(바이어) 계정이 없어 파트너 가입은 캡틴(셀러) 하나뿐 → 바로 셀러 안내로
  if (!BRAND_ACCOUNTS_ENABLED) redirect("/partners/seller");
  const { config } = await getIzbeauSettings();
  return (
    <main className="sub-main iz-partner-hub">
      <div className="partner-hub-heading">
        <p className="partner-hub-kicker">GROW WITH K LIVE BOX</p>
        <h1>
          함께 만드는,
          <br />
          라이브의 다음
        </h1>
        <p className="partner-hub-lead">
          좋은 상품과 셀러의 가능성이 만나는 곳.
          <br />
          나에게 맞는 파트너로 시작하세요.
        </p>
      </div>
      <div className="partner-hub-grid" aria-label="파트너 유형 선택">
        {[
          {
            type: "seller",
            title: config.partner.sellerTitle,
            description: config.partner.sellerDescription,
            image: "/izbeau/C/phone-0.webp",
            eyebrow: "FOR SELLERS",
            benefits: ["브랜드 상품 큐레이션", "방송 공간과 운영 도구"],
            action: "셀러로 시작하기",
          },
          {
            type: "brand",
            title: config.partner.brandTitle,
            description: config.partner.brandDescription,
            image: "/izbeau/E/phone-2.webp",
            eyebrow: "FOR BRANDS",
            benefits: ["셀러와 함께하는 라이브", "새로운 고객과의 연결"],
            action: "브랜드 입점 안내",
          },
        ].map((p) => (
          <Link
            key={p.type}
            className="partner-hub-card"
            href={`/partners/${p.type}`}
          >
            <div className="partner-hub-photo">
              <img src={p.image} alt={p.title} width={720} height={1280} />
            </div>
            <div className="partner-hub-copy">
              <p className="partner-hub-kicker">{p.eyebrow}</p>
              <h2>{p.title}</h2>
              <p className="partner-hub-description">{p.description}</p>
              <ul>
                {p.benefits.map((benefit) => (
                  <li key={benefit}>{benefit}</li>
                ))}
              </ul>
              <span className="partner-hub-action">{p.action}</span>
            </div>
          </Link>
        ))}
      </div>
      <p className="partner-hub-footnote">
        상품부터 방송, 주문과 정산까지.
        <br className="partner-hub-mobile-break" /> K 라이브 박스에서 함께
        이어갑니다.
      </p>
    </main>
  );
}
