"use client";
// 구독한 셀러가 아닌 셀러의 쿠폰·추천 링크를 열었을 때 (2026-11-28)
//  - 바꿀 수 있으면: "B로 구독 바꾸기"(변경 절차 화면 → 끝나면 이 쿠폰 화면으로 돌아옴) / "지금 구독 유지하기"(상시 판매 가격으로 둘러보기)
//  - 30일 제한 중이면: "○월 ○일부터 바꿀 수 있어요" + 확인(상시 판매 가격으로 둘러보기)
//  - 모바일: 아래에서 올라오는 창, 버튼 세로로 크게 / PC: 가운데 작은 창
import Link from "next/link";
import { ArrowRight, Info } from "lucide-react";

export type MismatchInfo = { current: { id: string; shopName: string }; target: { id: string; shopName: string; slug: string }; canChangeNow: boolean; canChangeAt: string };

const monthDay = (iso: string) => {
  const d = new Date(new Date(iso).getTime() + 9 * 3600_000);
  return `${d.getUTCMonth() + 1}월 ${d.getUTCDate()}일`;
};

export default function SubscriptionMismatchView({ info, returnTo, switchBase, browseHref }: { info: MismatchInfo; returnTo: string; switchBase: string; browseHref: string }) {
  const switchHref = `${switchBase}?${new URLSearchParams({ seller: info.target.id, return: returnTo })}`;
  return (
    <div className="fixed inset-0 z-[90] flex items-end justify-center sm:items-center" data-testid="sub-mismatch">
      <div className="absolute inset-0 bg-black/45" />
      <div className="relative w-full rounded-t-3xl bg-white p-6 pb-[calc(env(safe-area-inset-bottom)+20px)] shadow-2xl sm:max-w-[400px] sm:rounded-3xl" role="dialog" aria-modal="true" aria-labelledby="sub-mismatch-title">
        <div className="mx-auto mb-4 h-1 w-10 rounded-full bg-gray-200 sm:hidden" />
        <div className="flex h-11 w-11 items-center justify-center rounded-2xl bg-[#eef4ff] text-[#0050c8]"><Info className="h-5 w-5" /></div>
        <h2 id="sub-mismatch-title" className="mt-3 text-[19px] font-bold tracking-[-0.02em] text-gray-900">내가 구독한 셀러가 아니에요</h2>
        <div className="mt-3 flex items-center gap-2 rounded-2xl bg-gray-50 px-4 py-3 text-[14px]">
          <span className="min-w-0 flex-1 truncate"><span className="block text-[11px] text-gray-400">지금 구독 중</span><b className="text-gray-800">{info.current.shopName}</b></span>
          <ArrowRight className="h-4 w-4 shrink-0 text-gray-300" />
          <span className="min-w-0 flex-1 truncate text-right"><span className="block text-[11px] text-gray-400">이 쿠폰의 셀러</span><b className="text-[#0050c8]">{info.target.shopName}</b></span>
        </div>
        {info.canChangeNow ? (
          <>
            <p className="mt-3 text-[14px] leading-relaxed text-gray-600">
              이 쿠폰은 <b className="text-gray-900">{info.target.shopName}</b> 셀러의 쿠폰이라, {info.target.shopName} 셀러로 구독을 바꿔야 쓸 수 있어요. 바꾸면 다음 주문부터 {info.target.shopName} 셀러에게 연결돼요.
            </p>
            <p className="mt-1.5 text-[12px] text-gray-400">구독은 30일에 한 번 바꿀 수 있어요.</p>
            <div className="mt-5 grid gap-2">
              <Link href={switchHref} className="flex h-[52px] items-center justify-center rounded-2xl bg-gray-900 text-[15px] font-bold text-white" data-strong data-testid="sub-mismatch-switch">
                {info.target.shopName}로 구독 바꾸기
              </Link>
              <Link href={browseHref} className="flex h-12 items-center justify-center rounded-2xl bg-gray-100 text-sm font-semibold text-gray-700" data-testid="sub-mismatch-keep">
                지금 구독 유지하기 <span className="ml-1 font-normal text-gray-400">(상시 판매 가격)</span>
              </Link>
            </div>
          </>
        ) : (
          <>
            <p className="mt-3 text-[14px] leading-relaxed text-gray-600">
              구독은 30일에 한 번 바꿀 수 있어요. <b className="text-gray-900">{monthDay(info.canChangeAt)}</b>부터 {info.target.shopName} 셀러로 바꿀 수 있어요. 그동안은 상시 판매 가격으로 둘러볼 수 있어요.
            </p>
            <div className="mt-5">
              <Link href={browseHref} className="flex h-[52px] items-center justify-center rounded-2xl bg-gray-900 text-[15px] font-bold text-white" data-strong data-testid="sub-mismatch-ok">확인</Link>
            </div>
          </>
        )}
      </div>
    </div>
  );
}
