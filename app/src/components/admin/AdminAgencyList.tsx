"use client";
// 회원관리 › 에이전시 탭 (2026-11-26, K 라이브 박스)
// 에이전시는 로그인 계정이 아니라 셀러에 붙는 꼬리표예요. 여기서는 목록·소속 셀러 수·수수료·정산 계좌를 확인하고,
// 등록·수정·월 정산은 '셀러·에이전시 관리'에서 한다.
import Link from "next/link";
import { useMemo, useState } from "react";
import { AGENCY_LABEL, MALL_NAME, SELLER_SERVICE_NAME } from "@/lib/accountLabels";

export type AgencyRow = {
  id: string;
  name: string;
  code: string;
  managerName: string | null;
  phone: string | null;
  email: string | null;
  kliveboxRate: number | null;
  mallRate: number | null;
  isActive: boolean;
  sellerCount: number;
  bankName: string | null;
  accountMasked: string | null;
  settleMethod: string;
  /** 2026-12-04 파트너 소속 에이전시면 소속 파트너 이름 */
  partnerName?: string | null;
  /** 2026-12-09 직접 가입 신청 상태(PENDING·APPROVED·REJECTED). 대리 등록 에이전시는 null */
  signupStatus?: string | null;
};
/** 꺼진 에이전시의 배지 — 승인 전·반려·관리자가 끈 경우를 구분한다 */
export function agencyOffBadge(isActive: boolean, signupStatus?: string | null): { label: string; tone: string } | null {
  if (signupStatus === "PENDING") return { label: "승인 대기", tone: "bg-amber-50 text-amber-700" };
  if (signupStatus === "REJECTED") return { label: "반려", tone: "bg-rose-50 text-rose-600" };
  return isActive ? null : { label: "쉬는 중", tone: "bg-gray-100 text-gray-500" };
}
const SETTLE: Record<string, string> = { INVOICE: "계산서 발행", DONATION: "기부 처리", OTHER: "기타" };

export default function AdminAgencyList({ agencies }: { agencies: AgencyRow[] }) {
  const [q, setQ] = useState("");
  const list = useMemo(() => {
    const s = q.trim().toLowerCase();
    return s ? agencies.filter((a) => `${a.name} ${a.code} ${a.managerName ?? ""} ${a.phone ?? ""} ${a.email ?? ""}`.toLowerCase().includes(s)) : agencies;
  }, [agencies, q]);
  return (
    <section className="space-y-3" data-testid="admin-agency-list">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <p className="text-xs leading-relaxed text-gray-500">
          {AGENCY_LABEL}는 셀러를 소개하고 소속 셀러 매출의 수수료를 받아요. 직접 가입 신청 승인·대리 등록·로그인 계정 연결·월 정산은 ‘셀러·{AGENCY_LABEL} 관리’에서 해요.
        </p>
        <Link href="/admin/accounts?tab=agency" className="rounded-lg border border-gray-300 px-3 py-1.5 text-xs font-semibold text-gray-700 hover:bg-gray-50">
          {AGENCY_LABEL} 승인·등록·수정하기
        </Link>
      </div>
      <input value={q} onChange={(e) => setQ(e.target.value)} placeholder={`${AGENCY_LABEL} 이름 · 코드 · 담당자 검색`} className="h-9 w-full rounded-lg border border-gray-200 bg-white px-3 text-sm" />
      {list.length === 0 ? (
        <p className="rounded-xl border border-gray-100 bg-white py-10 text-center text-sm text-gray-400">{q ? "검색 결과가 없어요." : `등록된 ${AGENCY_LABEL}가 없어요.`}</p>
      ) : (
        <ul className="space-y-2">
          {list.map((a) => (
            <li key={a.id} className={`rounded-xl border border-gray-100 bg-white p-3 ${a.isActive ? "" : "opacity-60"}`} data-testid="agency-row">
              <div className="flex flex-wrap items-center gap-2">
                <b className="text-sm text-gray-900">{a.name}</b>
                <span className="rounded bg-amber-50 px-1.5 py-0.5 font-mono text-[11px] font-semibold text-amber-800">{a.code}</span>
                {(() => {
                  const b = agencyOffBadge(a.isActive, a.signupStatus);
                  return b ? <span className={`rounded px-1.5 py-0.5 text-[10px] font-semibold ${b.tone}`} data-testid="agency-state-badge">{b.label}</span> : null;
                })()}
                {a.partnerName && <span className="rounded bg-violet-50 px-1.5 py-0.5 text-[10px] text-violet-700">파트너 소속 · {a.partnerName}</span>}
                <span className="ml-auto text-xs text-gray-600">
                  소속 셀러 <b>{a.sellerCount}</b>명
                </span>
              </div>
              <p className="mt-1 text-xs text-gray-500">{[a.managerName, a.phone, a.email].filter(Boolean).join(" · ") || "담당자 정보 없음"}</p>
              <p className="mt-1 text-xs text-gray-600">
                {a.partnerName ? "수수료 파트너가 정함(소속 파트너 정산 몫에서 지급)" : <>수수료 {SELLER_SERVICE_NAME} {a.kliveboxRate ?? "기본"}{a.kliveboxRate != null ? "%" : ""} · {MALL_NAME} {a.mallRate ?? "기본"}{a.mallRate != null ? "%" : ""}</>} · {SETTLE[a.settleMethod] ?? a.settleMethod} ·{" "}
                {a.accountMasked ? `${a.bankName ?? ""} ${a.accountMasked}` : <span className="text-amber-700">계좌 없음</span>}
              </p>
            </li>
          ))}
        </ul>
      )}
    </section>
  );
}
