"use client";

import { useRouter, useSearchParams } from "next/navigation";
import { ExternalLink, Store } from "lucide-react";
import SiteImageryManager from "@/components/admin/SiteImageryManager";
import type { MallAppearance } from "@/lib/klivebox/siteImagery";
import CategoriesTab from "./CategoriesTab";
import CsTab from "./CsTab";
import DisplayTab from "./DisplayTab";
import { CodesTab, MembersTab, PointsTab, SettlementsTab } from "./MembersTab";
import OrdersTab from "./OrdersTab";
import ProductsTab from "./ProductsTab";
import RatesTab from "./RatesTab";
import SellerRatesTab from "./SellerRatesTab";
import { LivePriceBlockedDialog } from "./shared";
import { MALL_NAME } from "@/lib/accountLabels";

import CouponAnalyticsTab from "./CouponAnalyticsTab";

const TABS = [
  { key: "appearance", label: "화면 디자인", el: null },
  { key: "orders", label: "주문", el: <OrdersTab /> },
  { key: "cs", label: "CS 요청", el: <CsTab /> },
  { key: "products", label: "상품", el: <ProductsTab /> },
  { key: "categories", label: "카테고리", el: <CategoriesTab /> },
  { key: "display", label: "배너·기획전", el: <DisplayTab /> },
  { key: "members", label: "회원·크루", el: <MembersTab /> },
  { key: "codes", label: "셀러 코드", el: <CodesTab /> },
  { key: "coupon-studio", label: "쿠폰·초대 분석", el: <CouponAnalyticsTab /> },
  { key: "points", label: "포인트", el: <PointsTab /> },
  { key: "settlements", label: "셀러 수익 정산", el: <SettlementsTab /> },
  { key: "rates", label: "공통 비율", el: <RatesTab /> },
  { key: "seller-rates", label: "셀러별 비율", el: <SellerRatesTab /> },
];

export default function MallAdmin({
  ready,
  preview,
  appearance,
}: {
  ready: boolean;
  preview: boolean;
  appearance: MallAppearance;
}) {
  const sp = useSearchParams();
  const router = useRouter();
  const tab = TABS.find((t) => t.key === sp?.get("tab")) ?? TABS[0];
  return (
    <div className="space-y-4">
      <div className="flex flex-wrap items-end justify-between gap-2">
        <div>
          <h1 className="text-xl font-bold text-gray-900">{MALL_NAME} 관리</h1>
          <p className="mt-0.5 text-sm text-gray-600">
            셀러 쿠폰·코드와 1인 전용 초대로 운영하는 {MALL_NAME}
          </p>
        </div>
        {/* K 브랜드몰 폐쇄몰 바로가기 — 새 탭으로 몰 화면 확인 (앱 톤에 맞춘 버튼, 2026-11-23) */}
        <a
          href="/mall"
          target="_blank"
          rel="noopener noreferrer"
          className="group relative inline-flex h-14 items-center gap-3 overflow-hidden rounded-2xl bg-white py-2 pl-2 pr-3 text-left text-gray-900 shadow-[0_10px_24px_-14px_rgba(0,80,200,0.55)] ring-1 ring-[#cfe0ff] transition hover:-translate-y-0.5 hover:shadow-[0_16px_30px_-14px_rgba(0,80,200,0.6)] hover:ring-[#0050c8]/50 active:translate-y-0 focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[#0050c8]"
          aria-label="K 브랜드몰 폐쇄몰 새 창으로 바로가기"
          data-testid="mall-open"
        >
          <span className="grid h-10 w-10 shrink-0 place-items-center rounded-xl bg-gradient-to-br from-[#1f66d6] to-[#0050c8] text-white shadow-[inset_0_-2px_0_rgba(0,0,0,0.15)]">
            <Store className="h-5 w-5" aria-hidden />
          </span>
          <span className="flex flex-col leading-tight">
            <span className="text-[11px] font-semibold tracking-wide text-[#0050c8]">새 창으로 열기</span>
            <span className="text-[15px] font-extrabold tracking-tight">K 브랜드몰 폐쇄몰 바로가기</span>
          </span>
          <span className="ml-1 grid h-8 w-8 shrink-0 place-items-center rounded-full bg-[#eef4ff] text-[#0050c8] transition group-hover:bg-[#0050c8] group-hover:text-white">
            <ExternalLink className="h-4 w-4 transition group-hover:translate-x-px group-hover:-translate-y-px" aria-hidden />
          </span>
        </a>
      </div>
      {!ready && (
        <p className="rounded-xl bg-[#fff0f2] px-4 py-3 text-sm text-gray-800">
          <b className="text-[#c2185b]">폐쇄몰 DB 테이블이 아직 없어요.</b> {" "}
          <code className="rounded bg-white px-1">npm run db:local</code>
          로 DB 스키마를 맞추면 이 화면의 모든 기능이 동작해요.
          {preview &&
            " (지금은 운영 DB 읽기 전용 미리보기라 저장이 막혀 있어요.)"}
        </p>
      )}
      {/* 상단 메뉴: 가로 스크롤 대신 여러 줄로 감싸 한 화면에 모두 보이게(모바일 3칸·태블릿 4칸·PC 한 줄 흐름) */}
      <div className="grid grid-cols-3 gap-1.5 sm:grid-cols-4 lg:flex lg:flex-wrap lg:gap-1">
        {TABS.map((t) => (
          <button
            key={t.key}
            onClick={() => router.replace(`/admin/mall?tab=${t.key}`)}
            className={`whitespace-nowrap rounded-full px-2 py-2 text-center text-[13px] font-semibold sm:text-sm lg:px-3.5 ${tab.key === t.key ? "bg-[#0050c8] text-white tone-on" : "border border-gray-200 bg-white text-gray-700"}`}
          >
            {t.label}
          </button>
        ))}
      </div>
      <div key={tab.key}>{tab.key === "appearance" ? <SiteImageryManager kind="mall" initial={appearance}/> : tab.el}</div>
      <LivePriceBlockedDialog />
    </div>
  );
}
