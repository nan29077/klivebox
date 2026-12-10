import type { Metadata } from "next";
import { getMallShareMetadata } from "@/lib/mall/metadata";
import { Suspense } from "react";
import Link from "next/link";
import MallHeader from "@/components/mall/MallHeader";
import MallLogo from "@/components/mall/MallLogo";
import MallFloatingActions from "@/components/mall/MallFloatingActions";
import MallCrewNotice from "@/components/mall/MallCrewNotice";
import { MallViewerProvider } from "@/components/mall/MallViewerContext";
import { getCategories, getViewer } from "@/lib/mall/server";
import { getFooterSettings } from "@/lib/settings";
import { MALL_ENTRY_LABEL } from "@/lib/mall/orderView";
import "@/components/mall/mall.css";
import "@/components/mall/mall-support.css";
import "@/components/mall/mall-live.css";
import "@/components/mall/mall-sellers.css";
import "@/components/mall/mall-brand-photos.css";
export function generateMetadata(): Metadata {
  return getMallShareMetadata();
}
export default async function MallLayout({
  children,
}: {
  children: React.ReactNode;
}) {
  const [{ categories, demo }, viewer, biz] = await Promise.all([
    getCategories(),
    getViewer(),
    getFooterSettings(),
  ]);
  const memberLabel = viewer.member
    ? viewer.member.entryType === "SELLER"
      ? (viewer.member.captainShopName ?? "셀러") + " 크루"
      : viewer.member.entryType === "CREW"
        ? "초대 크루"
        : viewer.member.entryType === "SELF"
          ? "셀러 본인 구매"
          : MALL_ENTRY_LABEL.NONE + " 회원"
    : null;
  return (
    <MallViewerProvider loggedIn={!!viewer.user} canBuy={!!viewer.member}>
      <div className="mall-site">
        <Suspense fallback={<div className="h-32 border-b border-gray-100" />}>
          <MallHeader
            categories={categories}
            loggedIn={!!viewer.user}
            memberLabel={memberLabel}
            discountRate={viewer.discountRate}
            demo={demo}
            captain={viewer.user?.role === "SELLER"}
          />
        </Suspense>
        <main className="mall-content" id="mall-main">
          {children}
        </main>
        <Suspense fallback={null}>
          <MallCrewNotice memberLabel={memberLabel} discountRate={viewer.discountRate} />
        </Suspense>
        <MallFloatingActions
          user={
            viewer.user
              ? { name: viewer.user.name, email: viewer.user.email }
              : null
          }
        />
        <footer className="mall-footer">
          <div className="mall-container">
            <div className="mall-footer-top">
              <div>
                <h2>고객센터</h2>
                {biz.phone && (
                  <a href={"tel:" + biz.phone.replace(/[^0-9+]/g, "")}>
                    <strong>{biz.phone}</strong>
                  </a>
                )}
                <p>
                  주문·배송·교환·반품 문의는
                  <br />
                  마이페이지에서 접수해 주세요.
                </p>
              </div>
              <div>
                <h2>크루와 함께하는 좋은 선택</h2>
                <p>
                  초대 코드로 만나는 회원 혜택.
                  <br />
                  뷰티부터 일상까지, K 브랜드몰과 함께하세요.
                </p>
                <Link href="/mall/my?tab=cs" className="mall-btn outline mt-3">
                  문의 내역 확인
                </Link>
              </div>
              <Link
                href="/mall"
                className="mall-footer-logo"
                aria-label="K 브랜드몰 홈"
              >
                <MallLogo className="w-auto" />
              </Link>
            </div>
            <nav className="mall-footer-menu" aria-label="몰 이용 안내">
              <Link href="/mall/my">주문·배송 조회</Link>
              <Link href="/mall/my?tab=cs">교환·반품 안내</Link>
              <Link href="/mall/join">크루 혜택 안내</Link>
              <Link href="/service-info/terms">이용약관</Link>
              <Link href="/service-info/privacy">개인정보처리방침</Link>
            </nav>
            <div className="mall-footer-business">
              <p>
                {biz.companyName} · 대표 {biz.ceoName} · 사업자등록번호{" "}
                {biz.bizNum} · 통신판매업 {biz.mailOrderNum}
              </p>
              <p>
                {biz.address} · 고객센터 {biz.phone}
              </p>
              <p>
                상품 배송과 반품은 본사(IZ:BEAU)가 담당하며, K 라이브 박스가 문의를
                접수해 안내해 드립니다.
              </p>
              <p>{biz.copyright}</p>
            </div>
          </div>
        </footer>
      </div>
    </MallViewerProvider>
  );
}
