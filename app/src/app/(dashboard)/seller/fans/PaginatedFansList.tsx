"use client";

import { useMemo, useState } from "react";
import FanPurchaseHistory from "@/components/shared/FanPurchaseHistory";
import FanMemberInfo from "@/components/shared/FanMemberInfo";
import Pagination, { usePagination } from "@/components/shared/Pagination";
import SignupBadges from "@/components/shared/SignupBadges";
import { pickBuyerAvatar } from "@/lib/defaults";
import { maskEmail, maskPhone, isPlaceholderEmail } from "@/lib/privacy";
import { FilterPill, FilterSearchInput, NoFilterResult } from "@/components/shared/OrderFilterBar";
import { fmtDate } from "@/lib/format";

// 서버(page.tsx)에서 직렬화되어 전달되는 팬 행 데이터
interface FanItem {
  userId: string;
  name: string;
  email: string | null;
  phone: string | null;
  gender: string | null;
  birthday: string | null;
  avatar: string | null;
  joinedAt: string;
  orderCount: number;
  authProviders?: string[];
  isAlert: boolean;
  isReferred: boolean;
  isPrimary: boolean;
  live: number;
  mall: number;
  total: number;
}

type FilterKey = "all" | "primary" | "alert" | "buyer" | "referred";
type SortKey = "default" | "recent" | "orders";

// 목록 검색·필터·정렬 (클라이언트 측). page.tsx 의 기본 정렬(주력팬 → 채널인증 → 최근 가입)을 "기본"으로 둔다.
function filterFans(items: FanItem[], query: string, filter: FilterKey, sort: SortKey): FanItem[] {
  const q = query.trim().toLowerCase();
  // 숫자(와 하이픈·공백)만 입력했을 때만 전화번호 검색으로 본다 — "kim2024@..." 같은 검색어가
  // 전화번호에 2024 가 들어간 다른 팬까지 걸지 않게.
  const qDigits = /^[0-9\-\s]+$/.test(q) ? q.replace(/[^0-9]/g, "") : "";
  let list = items.filter((f) => {
    if (filter === "primary" && !f.isPrimary) return false;
    if (filter === "alert" && !f.isAlert) return false;
    if (filter === "buyer" && f.total <= 0) return false;
    if (filter === "referred" && !f.isReferred) return false;
    if (!q) return true;
    if (f.name?.toLowerCase().includes(q)) return true;
    if (f.email && !isPlaceholderEmail(f.email) && f.email.toLowerCase().includes(q)) return true;
    // 전화번호는 숫자만 비교 (뒷자리 4자리 검색 등)
    if (qDigits.length >= 3 && f.phone && f.phone.replace(/[^0-9]/g, "").includes(qDigits)) return true;
    return false;
  });
  if (sort === "recent") {
    list = [...list].sort((a, b) => new Date(b.joinedAt).getTime() - new Date(a.joinedAt).getTime());
  } else if (sort === "orders") {
    list = [...list].sort((a, b) => b.total - a.total || b.orderCount - a.orderCount);
  }
  return list;
}

const won = (n: number) => `${n.toLocaleString("ko-KR")}원`;

// 크루(K 라이브 박스: 팬) 통합 리스트 — 페이지당 20명씩 클라이언트 페이지네이션.
// 회원별 구독 여부는 보여 주지 않는다(구독을 옮겨도 이전 셀러가 알 수 없게).
export default function PaginatedFansList({ items, crewLabel = "크루", mallName = "폐쇄몰" }: { items: FanItem[]; crewLabel?: string; mallName?: string }) {
  const [query, setQuery] = useState("");
  const [filter, setFilter] = useState<FilterKey>("all");
  const [sort, setSort] = useState<SortKey>("default");

  const filtered = useMemo(() => filterFans(items, query, filter, sort), [items, query, filter, sort]);
  const { pageItems, page, setPage, totalPages } = usePagination(filtered, 20);

  // 현재 "추천 링크 유입" 필터가 걸려 있으면 해당 팬이 0명이 되어도 칩을 남겨 둔다(필터 해제 가능하게)
  const hasReferred = useMemo(() => items.some((f) => f.isReferred), [items]) || filter === "referred";
  const chips: { key: FilterKey; label: string; count: number }[] = [
    { key: "all", label: "전체", count: items.length },
    { key: "primary", label: `주력${crewLabel}`, count: items.filter((f) => f.isPrimary).length },
    { key: "alert", label: "알림 설정", count: items.filter((f) => f.isAlert).length },
    { key: "buyer", label: "구매", count: items.filter((f) => f.total > 0).length },
    ...(hasReferred
      ? [{ key: "referred" as FilterKey, label: "추천 링크 유입", count: items.filter((f) => f.isReferred).length }]
      : []),
  ];

  return (
    <>
      {/* 검색·필터·정렬 — 바뀌면 1페이지로 돌아간다 */}
      <div className="px-4 py-3 border-b border-gray-50 space-y-2.5">
        <div className="flex gap-2">
          <div className="flex-1 min-w-0">
            <FilterSearchInput
              value={query}
              onChange={(v) => {
                setQuery(v);
                setPage(1);
              }}
              placeholder="이름 · 이메일 · 전화번호 뒷자리"
            />
          </div>
          <select
            value={sort}
            onChange={(e) => {
              setSort(e.target.value as SortKey);
              setPage(1);
            }}
            aria-label="정렬"
            className="h-10 rounded-xl border border-gray-200 px-2 text-[13px] bg-white focus:outline-none focus:border-brand-400"
          >
            <option value="default">기본순</option>
            <option value="recent">최근 가입순</option>
            <option value="orders">구매 금액 순</option>
          </select>
        </div>
        <div className="flex flex-wrap gap-1.5" role="group" aria-label={`${crewLabel} 구분 필터`}>
          {chips.map((c) => (
            <FilterPill
              key={c.key}
              active={filter === c.key}
              onClick={() => {
                setFilter(c.key);
                setPage(1);
              }}
            >
              {c.label} {c.count}
            </FilterPill>
          ))}
        </div>
      </div>

      {filtered.length === 0 && (
        <div className="p-4">
          <NoFilterResult
            message="조건에 맞는 회원이 없어요"
            hint="검색어나 필터를 바꿔 보세요"
            onReset={() => {
              setQuery("");
              setFilter("all");
              setSort("default");
              setPage(1);
            }}
          />
        </div>
      )}

      <div className="divide-y divide-gray-50">
        {pageItems.map((fan) => (
          <div key={fan.userId} className="flex flex-wrap items-center gap-x-3 gap-y-2 px-4 py-3 sm:flex-nowrap">
            <div className="w-10 h-10 rounded-full bg-gray-100 flex items-center justify-center overflow-hidden flex-shrink-0">
              <img src={fan.avatar || pickBuyerAvatar(fan.userId, fan.gender)} alt="" className="w-full h-full object-cover" />
            </div>
            <div className="flex-1 min-w-0">
              <div className="flex items-center gap-1.5 flex-wrap">
                <p className="text-sm font-medium text-gray-900">{fan.name}</p>
                {fan.isPrimary && (
                  <span className="text-[11px] px-1.5 py-0.5 rounded-full bg-purple-50 text-purple-600 font-medium">주력{crewLabel}</span>
                )}
                {fan.isAlert && (
                  <span className="text-[11px] px-1.5 py-0.5 rounded-full bg-amber-50 text-amber-700 font-medium">알림</span>
                )}
                {fan.isReferred && (
                  <span className="text-[11px] px-1.5 py-0.5 rounded-full bg-brand-50 text-brand-600 font-medium">추천 링크</span>
                )}
                <SignupBadges providers={fan.authProviders} />
              </div>
              {/* 목록에서는 개인정보를 가린다 (원문은 "회원 정보 확인"에서) */}
              <p className="text-[11px] text-gray-400 truncate">
                {[isPlaceholderEmail(fan.email) ? "" : maskEmail(fan.email), maskPhone(fan.phone)]
                  .filter(Boolean)
                  .join(" · ") || "연락처 미등록"}
              </p>
              <p className="text-[11px] leading-snug text-gray-500 break-keep" data-testid="crew-row-purchase">
                라이브 {won(fan.live)} · {mallName} {won(fan.mall)} · <b className="text-gray-800">합계 {won(fan.total)}</b>
              </p>
            </div>
            <div className="flex w-full items-center justify-between gap-1 pl-[52px] sm:w-auto sm:flex-shrink-0 sm:flex-col sm:items-end sm:pl-0 sm:text-right">
              <p className="text-[11px] text-gray-400">{fmtDate(fan.joinedAt)} 가입</p>
              <div className="flex items-center gap-1.5">
                <FanPurchaseHistory userId={fan.userId} userName={fan.name} orderCount={fan.orderCount} variant="compact" />
                <FanMemberInfo
                  userId={fan.userId}
                  name={fan.name}
                  email={fan.email}
                  phone={fan.phone}
                  joinedAt={new Date(fan.joinedAt).toISOString()}
                  avatar={fan.avatar}
                  gender={fan.gender}
                  birthday={fan.birthday}
                  authProviders={fan.authProviders}
                />
              </div>
            </div>
          </div>
        ))}
      </div>
      <Pagination currentPage={page} totalPages={totalPages} onPageChange={setPage} />
    </>
  );
}
