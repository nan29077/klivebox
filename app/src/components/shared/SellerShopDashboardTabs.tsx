"use client";

import { useEffect, useState } from "react";
import { useSearchParams } from "next/navigation";
import { Store, Radio, Star, Package } from "lucide-react";
import SellerReviewManager from "@/components/shared/SellerReviewManager";
import ShopDirectExposureManager from "@/components/shared/ShopDirectExposureManager";
import { PageHeader } from "@/components/ui/PageHeader";
import { Tabs } from "@/components/ui/Tabs";

const TABS = [
  { key: "basic", label: "기본 정보", icon: Store },
  { key: "live", label: "라이브 설정", icon: Radio },
  { key: "direct", label: "간편 상품", icon: Package },
  { key: "reviews", label: "리뷰 관리", icon: Star },
] as const;

type TabKey = (typeof TABS)[number]["key"];

interface Props {
  basicContent: React.ReactNode;
  liveContent: React.ReactNode;
  /** 개인 방송이 막힌 셀러는 라이브 설정 탭을 숨긴다(2026-12-08 2차) */
  hideLive?: boolean;
}

export default function SellerShopDashboardTabs({ basicContent, liveContent, hideLive = false }: Props) {
  const tabs = hideLive ? TABS.filter((x) => x.key !== "live") : TABS;
  const [activeTab, setActiveTab] = useState<TabKey>("basic");
  // 안내 링크(/seller/shop?tab=direct 등)로 들어오면 그 탭을 연다 — 같은 화면에서 눌러도 바뀌게 주소를 지켜본다
  const searchParams = useSearchParams();
  const tabParam = searchParams?.get("tab") ?? null;
  useEffect(() => {
    if (tabParam && tabs.some((x) => x.key === tabParam)) setActiveTab(tabParam as TabKey);
  }, [tabParam, tabs]);

  return (
    <div>
      <PageHeader title="샵 관리" description="샵 정보, 라이브 설정, 간편 상품 노출, 리뷰를 관리해요" />

      {/* 탭 헤더 — 공용 밑줄형 Tabs (모바일 가로 스크롤 + 넘칠 때 페이드 힌트) */}
      <Tabs
        className="mb-5"
        ariaLabel="샵 관리 메뉴"
        value={activeTab}
        onChange={setActiveTab}
        items={tabs.map(({ key, label, icon: TabIcon }) => ({
          key,
          label,
          icon: <TabIcon size={14} strokeWidth={1.5} />,
        }))}
      />

      {/* 탭 콘텐츠 */}
      {activeTab === "basic" && <div className="animate-fade-in">{basicContent}</div>}
      {activeTab === "live" && !hideLive && <div className="animate-fade-in">{liveContent}</div>}
      {activeTab === "direct" && (
        <div className="animate-fade-in">
          <ShopDirectExposureManager />
        </div>
      )}
      {activeTab === "reviews" && (
        <div className="animate-fade-in">
          <SellerReviewManager />
        </div>
      )}
    </div>
  );
}
