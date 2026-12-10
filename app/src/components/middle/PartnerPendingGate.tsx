"use client";
// 승인 전 파트너(직접 가입 신청) 화면 가림 (K 라이브 박스 2026-11-28)
// 파트너 화면은 '승인 대기' 안내만 보여 주고, 설정(정산 계좌·회사 정보)은 미리 쓸 수 있게 열어 둔다.
// 서버 쪽 쓰기 API 도 lib/partnerSignup.ts partnerPendingResponse 로 막혀 있다(이 화면은 안내용).
import Link from "next/link";
import { usePathname } from "next/navigation";
import { PARTNER_LABEL } from "@/lib/accountLabels";

const OPEN_PATHS = ["/middle/settings"];

export default function PartnerPendingGate({
  info,
  children,
}: {
  info: { companyName: string | null; name: string; appliedAt: string };
  children: React.ReactNode;
}) {
  const path = usePathname() ?? "";
  if (OPEN_PATHS.some((p) => path === p || path.startsWith(p + "/"))) {
    return (
      <>
        <p className="mb-4 rounded-xl bg-amber-50 px-4 py-3 text-[13px] text-amber-800" data-testid="partner-pending-banner">
          아직 {PARTNER_LABEL} 승인 전이에요. 정산 계좌와 회사 정보는 지금 미리 넣어 둘 수 있어요.
        </p>
        {children}
      </>
    );
  }
  const d = new Date(info.appliedAt);
  const applied = Number.isNaN(d.getTime()) ? "" : `${d.getFullYear()}.${d.getMonth() + 1}.${d.getDate()}`;
  return (
    <div className="mx-auto max-w-lg py-6" data-testid="partner-pending">
      <div className="rounded-2xl border border-gray-100 bg-white p-6 text-center shadow-sm">
        <div className="mx-auto mb-4 flex h-14 w-14 items-center justify-center rounded-full bg-brand-50 text-2xl">⏳</div>
        <h1 className="text-lg font-bold text-gray-900">{PARTNER_LABEL} 승인을 기다리고 있어요</h1>
        <p className="mt-2 text-sm leading-relaxed text-gray-600">
          {info.companyName ? <b className="text-gray-900">{info.companyName}</b> : null}
          {info.companyName ? " · " : ""}
          {info.name}님의 가입 신청{applied ? `(${applied})` : ""}을 최고관리자가 확인하고 있어요.
        </p>
        <div className="my-5 space-y-1 rounded-xl bg-brand-50 p-4 text-left text-[12px] text-brand-700">
          <p>• 승인되면 {PARTNER_LABEL} 코드·셀러 가입 링크, 상품 등록, 소속 셀러 관리, 정산 비율이 열려요</p>
          <p>• 정산 계좌는 지금 설정에서 미리 넣어 둘 수 있어요</p>
          <p>• 보통 1~2 영업일 안에 처리돼요</p>
        </div>
        <Link href="/middle/settings" className="btn-primary inline-block w-full py-3 text-center text-sm" data-strong data-testid="partner-pending-settings">
          설정에서 정산 계좌 넣기
        </Link>
      </div>
    </div>
  );
}
