// 폐쇄몰 마이페이지 — 계정 유형별 바로가기 (인플루언서·셀러·바이어·총판·파트너·최고관리자) (2026-11-23)
import Link from "next/link";
import { BRAND_LABEL, DISTRIBUTOR_LABEL, MALL_NAME, PARTNER_LABEL, SELLER_SERVICE_NAME, SELLER_UNIFIED } from "@/lib/accountLabels";
import MallLogoutButton from "./MallLogoutButton";

type Item = { href: string; title: string; desc: string };
export type MallAccountKind = "INFLUENCER" | "SELLER" | "BRAND" | "DISTRIBUTOR" | "PARTNER" | "ADMIN" | "MEMBER";

function itemsFor(kind: MallAccountKind, sellerRequested: boolean): { label: string; items: Item[] } | null {
  switch (kind) {
    case "INFLUENCER":
      return {
        label: SELLER_UNIFIED ? "셀러" : "인플루언서",
        items: [
          { href: "/seller/mall", title: "쿠폰·추천 링크", desc: "내 쿠폰을 만들고 나눠 회원을 모아요" },
          { href: "/seller/mall#members", title: "내 회원·수익", desc: "내 쿠폰으로 가입한 회원과 적립 예정 수익" },
          { href: "/seller/mall#coupon-studio", title: "나만의 쿠폰 디자인", desc: "한 분 전용 쿠폰 이미지를 만들어 보내요" },
          { href: "/seller/mall#seller-request", title: sellerRequested ? "셀러 신청 현황" : `${SELLER_SERVICE_NAME} 셀러 신청`, desc: "승인되면 같은 아이디로 라이브·셀러샵 운영" },
          { href: "/seller/settings", title: "계정 설정", desc: "프로필·연락처 관리" },
        ],
      };
    case "SELLER":
      return {
        label: "셀러",
        items: [
          { href: "/seller", title: "셀러 대시보드", desc: "라이브·셀러샵·주문 관리" },
          { href: "/seller/mall", title: "폐쇄몰 쿠폰·회원", desc: "쿠폰으로 모은 회원과 적립 예정 수익" },
        ],
      };
    case "BRAND":
      return {
        label: BRAND_LABEL,
        items: [
          { href: "/brand/mall", title: `${MALL_NAME} 공급·정산`, desc: "공급 상품 판매량과 정산 예정 금액" },
          { href: "/brand", title: `${BRAND_LABEL} 대시보드`, desc: "상품·주문 관리" },
        ],
      };
    case "DISTRIBUTOR":
      return { label: DISTRIBUTOR_LABEL, items: [{ href: "/node/mall", title: `${DISTRIBUTOR_LABEL} 관리`, desc: "소속 구조·가입 승인·수익률별 실적" }] };
    case "PARTNER":
      return { label: PARTNER_LABEL, items: [{ href: "/middle/mall", title: `${PARTNER_LABEL} 소속·수익`, desc: "내 아래 계정과 매출·수익" }] };
    case "ADMIN":
      return {
        label: "최고관리자",
        items: [
          { href: "/admin/mall", title: `${MALL_NAME} 관리`, desc: "상품·주문·쿠폰·초대 분석" },
          { href: "/admin/accounts", title: "가입 승인·소속 구조", desc: "총판·파트너·바이어·인플루언서 관리" },
        ],
      };
    default:
      return null;
  }
}

export default function MallAccountCard({ kind, sellerRequested = false }: { kind: MallAccountKind; sellerRequested?: boolean }) {
  const conf = itemsFor(kind, sellerRequested);
  return (
    <section className="mall-account-card mb-6 rounded-2xl border border-gray-100 bg-white p-4 shadow-sm" data-testid="mall-account-card">
      <div className="flex items-center justify-between gap-2">
        <p className="text-sm font-bold text-gray-900">{conf ? `${conf.label} 계정 바로가기` : "내 계정"}</p>
        <MallLogoutButton className="rounded-full border border-gray-200 px-3 py-1.5 text-xs font-semibold text-gray-600 hover:border-gray-400 hover:text-gray-900" />
      </div>
      {conf && (
        <ul className="mt-3 grid gap-2 sm:grid-cols-2">
          {conf.items.map((it) => (
            <li key={it.href}>
              <Link href={it.href} className="flex h-full flex-col rounded-xl border border-gray-100 bg-gray-50/60 px-3.5 py-3 transition hover:border-gray-300 hover:bg-white">
                <span className="text-sm font-semibold text-gray-900">{it.title}</span>
                <span className="mt-0.5 text-xs text-gray-500">{it.desc}</span>
              </Link>
            </li>
          ))}
        </ul>
      )}
    </section>
  );
}
