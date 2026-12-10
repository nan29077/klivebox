import Link from "next/link";
import SellerPartnerPage from "@/components/izbeau/SellerPartnerPage";
import { notFound, redirect } from "next/navigation";
import { BRAND_ACCOUNTS_ENABLED } from "@/lib/accountLabels";
import { getIzbeauSettings } from "@/lib/izbeau/settings";
import { auth } from "@/lib/auth";
export default async function Partner({
  params,
}: {
  params: { type: string };
}) {
  if (!["seller", "brand"].includes(params.type)) notFound();
  // 브랜드 입점은 받지 않는다(본사가 상품을 직접·API로 등록) — 2026-11-23
  if (params.type === "brand" && !BRAND_ACCOUNTS_ENABLED) redirect("/partners/seller");
  const [{ config }, session] = await Promise.all([getIzbeauSettings(), auth()]);
  const seller = params.type === "seller";
  // 비로그인 셀러 가입은 /seller-apply 를 거치지 않고 바로 회원가입(셀러) 화면으로 보낸다.
  const sellerLink =
    !session?.user && config.partner.sellerLink === "/seller-apply"
      ? "/auth/register?for=business&role=SELLER"
      : config.partner.sellerLink;
  if (seller) return <SellerPartnerPage title={config.partner.sellerTitle} description={config.partner.sellerDescription} primaryHref={sellerLink} />;
  return (
    <main className="sub-main">
      <div className="detail">
        <img
          src={seller ? "/izbeau/C/phone-0.webp" : "/izbeau/E/phone-2.webp"}
          alt={seller ? "라이브 셀러" : "브랜드 파트너"}
        />
        <div>
          <h1>
            {seller ? config.partner.sellerTitle : config.partner.brandTitle}{" "}
            파트너
          </h1>
          <p className="sub-lead">
            {seller
              ? config.partner.sellerDescription
              : config.partner.brandDescription}
          </p>
          <section className="sub-info">
            <h2>{seller ? "가입 준비" : "입점 준비"}</h2>
            <p>
              {seller
                ? "운영 채널과 주로 다루는 상품 카테고리를 준비해 주세요."
                : "브랜드 소개와 대표 상품, 공급 조건을 준비해 주세요."}
            </p>
          </section>
          <section className="sub-info">
            <h2>참여 과정</h2>
            <p>
              {seller
                ? "셀러 가입 → 브랜드 상품 선택 → 방송 준비 → 주문 확인·정산"
                : "입점 문의 → 상품 등록·승인 → 셀러 연결 → 라이브 판매"}
            </p>
          </section>
          <div className="actions">
            <Link
              className="button primary"
              href={
                seller ? sellerLink : config.partner.brandLink
              }
            >
              {seller ? "가입하기" : "입점 문의"}
            </Link>
            <Link className="button primary" href="/products">
              브랜드 상품 보기
            </Link>
          </div>
        </div>
      </div>
    </main>
  );
}
