"use client";

import { useState } from "react";
import { AGENCY_LABEL, AGENCY_MODE, BRAND_ACCOUNTS_ENABLED, CREW_LABEL, HIDE_MAIN_DISTRIBUTOR, MALL_NAME, PARTNER_ENABLED, SELLER_SERVICE_NAME } from "@/lib/accountLabels";
import AdminAgencyList, { type AgencyRow } from "@/components/admin/AdminAgencyList";
import UserListClient from "@/components/admin/UserListClient";
import AdminSellersClient, { type Seller } from "@/components/admin/AdminSellersClient";

interface User {
  id: string;
  name: string;
  email: string;
  phone?: string | null;
  gender?: string | null;
  birthday?: string | null;
  role: string;
  kind?: string;
  isTest?: boolean;
  isActive: boolean;
  orderCount: number;
  reviewCount: number;
  createdAt: string;
  authProviders?: string[];
  sellerId?: string | null;
  commissionRate?: number | null;
  primarySellerName?: string | null;
  affil?: string | null;
}

interface MiddleAdminOption {
  id: string;
  name: string;
}

// 2026-11-26 K 라이브 박스 회원관리: 구매자(K 라이브 박스) / 크루(K 브랜드몰) / 라이브 셀러(K 라이브 박스 가입) / 인플루언서 셀러(K 브랜드몰 가입) / 파트너 / 에이전시 / 관리자
// 총판·브랜드 계정은 K 라이브 박스에서 쓰지 않아 목록에서 뺀다(서버에서 제외). 셀러 구분은 관리자 화면에서만 — 외부에서는 모두 '셀러'.
type TabKey = "all" | "BUYER" | "CREW" | "SELLER" | "GROUP_SELLER" | "INFLUENCER" | "MIDDLE_ADMIN" | "AGENCY" | "SUPER_ADMIN" | "BRAND_ADMIN" | "NODE";

const ALL_TABS: { key: TabKey; label: string; sub?: string; icon: string }[] = [
  { key: "all", label: "전체 회원", icon: "Users" },
  { key: "BUYER", label: "구매자", sub: SELLER_SERVICE_NAME, icon: "SnsProfile_icon" },
  { key: "CREW", label: CREW_LABEL, sub: MALL_NAME, icon: "SnsProfile_icon" },
  { key: "SELLER", label: "라이브 셀러", sub: SELLER_SERVICE_NAME, icon: "Store" },
  { key: "GROUP_SELLER", label: "공동구매 셀러", sub: "공동구매 몰", icon: "Store" },
  { key: "INFLUENCER", label: "인플루언서 셀러", sub: MALL_NAME, icon: "Store" },
  { key: "MIDDLE_ADMIN", label: "파트너", icon: "SnsVerified_icon" },
  { key: "AGENCY", label: AGENCY_LABEL, icon: "Certified" },
  { key: "BRAND_ADMIN", label: "브랜드", icon: "Tag" },
  { key: "NODE", label: "총판", icon: "SnsNetwork_icon" },
  { key: "SUPER_ADMIN", label: "관리자", icon: "EmojiCrown_icon" },
];
const hiddenTab = (k: TabKey) =>
  (k === "NODE" && HIDE_MAIN_DISTRIBUTOR) || (k === "BRAND_ADMIN" && !BRAND_ACCOUNTS_ENABLED) || (k === "MIDDLE_ADMIN" && HIDE_MAIN_DISTRIBUTOR && !PARTNER_ENABLED) || (k === "AGENCY" && !AGENCY_MODE);

export default function AdminUsersTabsClient({
  users,
  sellersLive,
  sellersGroup,
  sellersInfluencer,
  middleAdmins,
  agencies = [],
}: {
  users: User[];
  sellersGroup: Seller[];
  sellersLive: Seller[];
  sellersInfluencer: Seller[];
  middleAdmins: MiddleAdminOption[];
  agencies?: AgencyRow[];
}) {
  const [tab, setTab] = useState<TabKey>("all");
  const kindOf = (u: User) => u.kind ?? u.role;

  const counts: Record<TabKey, number> = {
    all: users.length,
    BUYER: users.filter((u) => kindOf(u) === "BUYER").length,
    CREW: users.filter((u) => kindOf(u) === "CREW").length,
    GROUP_SELLER: sellersGroup.length,
    SELLER: sellersLive.length,
    INFLUENCER: sellersInfluencer.length,
    MIDDLE_ADMIN: users.filter((u) => u.role === "MIDDLE_ADMIN").length,
    AGENCY: agencies.length,
    BRAND_ADMIN: users.filter((u) => u.role === "BRAND_ADMIN").length,
    NODE: users.filter((u) => u.role === "NODE").length,
    SUPER_ADMIN: users.filter((u) => u.role === "SUPER_ADMIN").length,
  };

  return (
    <div className="animate-fade-in">
      {/* 탭 — 2026-11-26 정리: 모바일 3칸 · 태블릿 4칸 · 넓은 PC 한 줄. 아이콘 없이 이름 + (구분 · 인원) */}
      <div className="mb-6 grid grid-cols-3 gap-1 rounded-2xl bg-gray-100 p-1 sm:grid-cols-4 xl:grid-cols-8" role="tablist" aria-label="회원 종류">
        {ALL_TABS.filter(({ key }) => !hiddenTab(key)).map(({ key, label, sub }) => {
          const on = tab === key;
          const unit = key === "AGENCY" ? "곳" : "명";
          return (
            <button
              key={key}
              type="button"
              role="tab"
              aria-selected={on}
              onClick={() => setTab(key)}
              className={`flex min-h-[52px] min-w-0 flex-col items-center justify-center rounded-xl px-1.5 py-1.5 text-center leading-tight transition-colors ${
                on ? "bg-white text-gray-900 shadow-sm ring-1 ring-gray-200" : "text-gray-500 hover:bg-white/60 hover:text-gray-800"
              }`}
              data-testid={`users-tab-${key}`}
            >
              <span className="w-full truncate text-[12.5px] font-semibold tracking-tight sm:text-[13px]">{label}</span>
              <span className={`mt-0.5 w-full truncate text-[10.5px] ${on ? "text-gray-500" : "text-gray-400"}`}>
                {sub ? `${sub} · ` : ""}
                <b className={`font-semibold ${on ? "text-gray-800" : "text-gray-500"}`}>{counts[key].toLocaleString("ko-KR")}</b>
                {unit}
              </span>
            </button>
          );
        })}
      </div>

      {tab === "INFLUENCER" && (
        <div className="mb-4 rounded-xl border border-pink-100 bg-pink-50/60 p-3 text-xs leading-relaxed text-gray-700">
          {MALL_NAME}에서 가입한 셀러예요. {SELLER_SERVICE_NAME} 이용 승인을 받아도 이 탭에 그대로 있어요(손님·셀러 화면에서는 모두 ‘셀러’).{" "}
          <a href="/admin/seller-approvals" className="font-bold text-pink-700 underline">가입·{SELLER_SERVICE_NAME} 이용 승인하기</a>
        </div>
      )}
      {tab === "CREW" && (
        <div className="mb-4 rounded-xl border border-gray-100 bg-gray-50 p-3 text-xs leading-relaxed text-gray-600">
          {MALL_NAME} 몰 회원({CREW_LABEL})이에요. 셀러 쿠폰·코드로 가입해 할인만 받고 출금은 없어요. 몰 회원 상세는 ‘폐쇄몰 관리 › 회원’에서도 볼 수 있어요.
        </div>
      )}
      {tab === "SELLER" ? (
        <AdminSellersClient key="live" sellers={sellersLive} middleAdmins={middleAdmins} title="라이브 셀러" />
      ) : tab === "GROUP_SELLER" ? (
        <AdminSellersClient key="group" sellers={sellersGroup} middleAdmins={middleAdmins} title="공동구매 셀러" />
      ) : tab === "INFLUENCER" ? (
        <AdminSellersClient key="inf" sellers={sellersInfluencer} middleAdmins={middleAdmins} title="인플루언서 셀러" />
      ) : tab === "AGENCY" ? (
        <AdminAgencyList agencies={agencies} />
      ) : (
        // key를 탭에 연동해 UserListClient를 재마운트 → defaultRole 초기화
        <UserListClient key={tab} users={users} defaultRole={tab === "all" ? undefined : tab} />
      )}
    </div>
  );
}
