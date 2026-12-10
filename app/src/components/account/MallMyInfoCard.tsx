// 인플루언서·셀러 폐쇄몰 화면 상단 — 내 소속·적립률·정산 계좌·몰 바로가기 (2026-11-23)
import Link from "next/link";
import { AGENCY_MODE, DISTRIBUTOR_LABEL, MALL_NAME, PARTNER_LABEL } from "@/lib/accountLabels";

export type MallMyInfo = {
  kindLabel: string; // 인플루언서 / 셀러
  parent: { name: string; type: "DISTRIBUTOR" | "PARTNER" } | null;
  commissionRate: number | null;
  discountRate: number | null;
  payout: { bankName: string; accountMasked: string } | null;
};

export default function MallMyInfoCard({ info }: { info: MallMyInfo }) {
  const parentLabel = info.parent ? `${info.parent.type === "DISTRIBUTOR" ? DISTRIBUTOR_LABEL : PARTNER_LABEL} · ${info.parent.name}` : "본사 직속";
  return (
    <section className="grid gap-3 rounded-2xl border border-gray-200 bg-white p-4 sm:grid-cols-[1fr_auto] sm:items-center" data-testid="mall-my-info">
      <dl className="grid grid-cols-2 gap-x-4 gap-y-2 text-sm sm:grid-cols-4">
        <div>
          <dt className="text-xs text-gray-500">내 계정</dt>
          <dd className="font-semibold text-gray-900">{info.kindLabel}</dd>
        </div>
        {/* 2026-11-24 에이전시 방식: 소속(에이전시)은 관리자만 본다 */}
        {!AGENCY_MODE && (
          <div>
            <dt className="text-xs text-gray-500">소속</dt>
            <dd className="font-semibold text-gray-900">{parentLabel}</dd>
          </div>
        )}
        <div>
          <dt className="text-xs text-gray-500">내 적립률 · 회원 할인</dt>
          <dd className="font-semibold text-gray-900">
            {info.commissionRate == null ? "-" : `${info.commissionRate}%`} · {info.discountRate == null ? "-" : `${info.discountRate}%`}
          </dd>
        </div>
        <div>
          <dt className="text-xs text-gray-500">정산 계좌</dt>
          <dd className={`font-semibold ${info.payout ? "text-gray-900" : "text-amber-700"}`}>
            {info.payout ? `${info.payout.bankName} ${info.payout.accountMasked}` : "관리자 등록 대기"}
          </dd>
        </div>
      </dl>
      <Link href="/mall" target="_blank" rel="noopener noreferrer" className="inline-flex h-10 items-center justify-center rounded-xl bg-gray-900 px-4 text-sm font-semibold text-white hover:bg-gray-700">
        {MALL_NAME} 바로가기
      </Link>
    </section>
  );
}
