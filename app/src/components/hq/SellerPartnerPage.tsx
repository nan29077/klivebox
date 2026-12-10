"use client";

import Link from "next/link";
import { Package, Video, MessageSquareText, Check } from "lucide-react";
import { useHq } from "./HqShell";
import { siteImage } from "@/lib/klivebox/siteImagery";
import ShowroomLinks from "@/components/klivebox/ShowroomLinks";
import "./seller-partner.css";

const benefits = [
  {
    Icon: Package,
    title: "방송할 상품을 한 곳에서",
    description:
      "뷰티부터 패션, 식품까지. 내 채널과 어울리는 브랜드 상품을 만나보세요.",
    href: "/products",
    label: "브랜드 상품 둘러보기",
  },
  {
    Icon: Video,
    title: "공간까지 함께 준비",
    description: "상품을 살펴보고 방송을 준비할 쇼룸과 공간을 확인하세요.",
    href: "/showroom",
    label: "쇼룸 둘러보기",
  },
  {
    Icon: MessageSquareText,
    title: "방송 이후도 더 간편하게",
    description:
      "셀러 고유번호 문자주문, 동시 송출과 주문·정산까지 이어집니다.",
    href: "/about",
    label: "플랫폼 알아보기",
  },
];
const steps = [
  {
    title: "셀러 가입",
    description: "계정 정보를 등록하고 셀러 가입을 신청하세요.",
  },
  {
    title: "브랜드 상품 선택",
    description: "내 채널과 고객에게 맞는 상품을 살펴보세요.",
  },
  {
    title: "라이브 방송 준비",
    description: "상품과 방송할 공간, 채널을 준비하세요.",
  },
  {
    title: "주문 확인·정산",
    description: "방송 후 주문과 정산을 한 곳에서 확인하세요.",
  },
];
export default function SellerPartnerPage({
  title,
  description,
  primaryHref,
}: {
  title: string;
  description: string;
  primaryHref: string;
}) {
  const { design } = useHq();
  return (
    <main className="sub-main hq-seller-partner">
      <nav className="sp-breadcrumb" aria-label="현재 위치">
        <Link href="/">홈</Link>
        <span aria-hidden="true">/</span>
        <Link href="/partners">파트너 가입</Link>
        <span aria-hidden="true">/</span>
        <span aria-current="page">셀러</span>
      </nav>
      <section className="sp-hero" aria-labelledby="seller-partner-title">
        <div className="sp-hero-copy">
          <p className="sp-eyebrow">SELLER PARTNERSHIP</p>
          <h1 id="seller-partner-title">
            {title} 파트너,
            <br />
            <span>
              라이브와 공동구매를
              <br className="sp-title-break" /> 시작하세요.
            </span>
          </h1>
          <p className="sp-lead">{description}</p>
          <div className="sp-hero-actions">
            <Link className="sp-button sp-primary" href={primaryHref}>
              셀러로 시작하기
            </Link>
            <Link className="sp-button sp-secondary" href="/products">
              브랜드 상품 보기
            </Link>
          </div>
          <p className="sp-login">
            이미 계정이 있으신가요?{" "}
            <Link href={`/auth/login?design=${design}`}>로그인</Link>
          </p>
          <div className="sp-keywords" aria-label="플랫폼 제공 영역">
            <span>BRAND PRODUCTS</span>
            <span>LIVE SPACE</span>
            <span>ORDER &amp; SETTLEMENT</span>
          </div>
        </div>
        <figure className="sp-hero-visual">
          <img
            src={siteImage("live-room")}
            alt="브랜드 상품을 소개하며 라이브 방송을 진행하는 셀러"
            width={1920}
            height={1080}
          />
          <figcaption>
            <span>YOUR CHANNEL, YOUR BUSINESS</span>
            <strong>
              당신의 라이브에,
              <br />더 많은 가능성을.
            </strong>
          </figcaption>
        </figure>
      </section>
      <section className="sp-benefits" aria-labelledby="seller-benefits-title">
        <div className="sp-section-heading">
          <p className="sp-eyebrow">READY FOR YOUR LIVE</p>
          <h2 id="seller-benefits-title">
            라이브를 위한 준비,
            <br className="sp-mobile-break" /> 더 간편하게.
          </h2>
          <p>고르고, 준비하고, 방송하는 일에 집중하세요.</p>
        </div>
        <div className="sp-benefit-grid">
          {benefits.map(({ Icon, ...item }) => (
            <article className="sp-benefit-card" key={item.title}>
              <div className="sp-icon">
                <Icon size={23} strokeWidth={1.5} aria-hidden="true" />
              </div>
              <h3>{item.title}</h3>
              <p>{item.description}</p>
              <Link href={item.href}>{item.label}</Link>
            </article>
          ))}
        </div>
      </section>
      <section className="sp-start" aria-labelledby="seller-start-title">
        <div className="sp-section-heading">
          <p className="sp-eyebrow">HOW TO START</p>
          <h2 id="seller-start-title">시작은 어렵지 않아요.</h2>
          <p>가입부터 다음 라이브까지, 차근차근 준비해 보세요.</p>
        </div>
        <ol className="sp-steps">
          {steps.map((step, index) => (
            <li key={step.title}>
              <span className="sp-step-number">
                {String(index + 1).padStart(2, "0")}
              </span>
              <h3>{step.title}</h3>
              <p>{step.description}</p>
            </li>
          ))}
        </ol>
      </section>
      <section className="sp-ready" aria-labelledby="seller-ready-title">
        <div>
          <p className="sp-eyebrow">BEFORE YOU JOIN</p>
          <h2 id="seller-ready-title">가입 전, 이것만 준비해 주세요.</h2>
          <ul>
            <li>
              <Check size={17} aria-hidden="true" />
              운영 중인 SNS·라이브 방송 채널
            </li>
            <li>
              <Check size={17} aria-hidden="true" />
              주로 다루거나 관심 있는 상품 카테고리
            </li>
          </ul>
        </div>
        <div className="sp-ready-action">
          <p>
            내 채널의 다음 라이브,
            <br />
            <strong>K 라이브 박스에서 함께 준비하세요.</strong>
          </p>
          <Link className="sp-button sp-primary" href={primaryHref}>
            셀러로 시작하기
          </Link>
        </div>
      </section>
      <ShowroomLinks/>
    </main>
  );
}
