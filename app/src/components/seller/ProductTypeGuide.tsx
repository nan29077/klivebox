"use client";

import Link from "next/link";
import { useState } from "react";
import { BookOpen } from "lucide-react";
import { Modal } from "@/components/ui/Modal";
import { cn } from "@/lib/utils";

/**
 * [상품 종류 한눈에 보기] 버튼 + 창.
 * 셀러가 만드는·가져오는 상품 5가지를 "어디서 만들고 → 구매자에게 어디에 보이고 → 어떻게 결제되는지" 로 보여 준다.
 * 안내 상자(ProductGuideNote) 안과 상품 관리 화면 위에서 같은 창을 연다.
 */
const TYPES: {
  name: string;
  tag?: string;
  make: React.ReactNode;
  show: React.ReactNode;
  pay: string;
  href: string;
}[] = [
  {
    name: "내 상품",
    tag: "상세 등록",
    make: <>상품 관리 맨 위 <b>[내 상품 등록]</b> (엑셀 대량 등록 포함)</>,
    show: <>셀러샵 &lsquo;일반상품&rsquo; 탭(상품 관리에서 &lsquo;일반상품 탭 노출&rsquo;을 켠 경우), 라이브 방송</>,
    pay: "상품 상세 → 장바구니 → 결제",
    href: "/seller/products",
  },
  {
    name: "신청 상품",
    tag: "브랜드 공급",
    make: <>상품 관리 &gt; <b>상품 신청</b> 탭에서 신청 → 승인 후 판매</>,
    show: <>셀러샵 &lsquo;일반상품&rsquo; 탭(&lsquo;일반상품 탭 노출&rsquo;을 켠 경우), 라이브 방송</>,
    pay: "상품 상세 → 장바구니 → 결제",
    href: "/seller/products",
  },
  {
    name: "간편 상품",
    tag: "마이샵 진열용",
    make: <>상품 관리 &gt; <b>간편 상품</b> 탭 &gt; [간편 상품 등록] (엑셀 대량 등록 포함)</>,
    show: <>셀러샵 &lsquo;일반상품&rsquo; 탭 (일반상품 탭 노출을 켜면 일반 상품과 함께 진열해요. 샵 관리 &gt; 일반상품에서 보일 간편 상품을 고를 수 있어요)</>,
    pay: "상품 1개씩 바로 결제",
    href: "/seller/products?tab=direct",
  },
  {
    name: "간편 상품",
    tag: "주문서 선택용",
    make: <>주문 관리 &gt; <b>[주문서 설정]</b> 또는 평생번호 문자주문 &gt; 구매링크 보내기</>,
    show: <>주문서의 상품 고르기(상품 등록 방식이 &lsquo;간편 상품 선택&rsquo;일 때), 평생번호 구매링크</>,
    pay: "주문서 (계좌이체 · 카드결제)",
    href: "/seller/quick-products",
  },
  {
    name: "패키지 상품",
    make: <>상품 관리 맨 위 <b>[패키지 상품 등록]</b> → 최고관리자 승인</>,
    show: <>셀러샵에는 보이지 않아요</>,
    pay: "패키지 발주서로 처리",
    href: "/seller/package-purchase-orders",
  },
];

export default function ProductTypeGuideButton({
  variant = "button",
  className,
}: {
  /** button: 테두리 있는 작은 버튼 / link: 안내 상자 안의 글자 링크 */
  variant?: "button" | "link";
  className?: string;
}) {
  const [open, setOpen] = useState(false);

  return (
    <>
      <button
        type="button"
        onClick={() => setOpen(true)}
        className={cn(
          variant === "link"
            ? "text-[12px] font-semibold text-sky-700 underline-offset-2 hover:underline"
            : "inline-flex items-center gap-1.5 rounded-lg border border-gray-200 bg-white px-3 py-1.5 text-[12.5px] font-semibold text-gray-700 hover:border-brand-300 hover:bg-brand-50/40 transition-colors",
          className,
        )}
      >
        {variant === "button" && <BookOpen size={14} className="text-brand-600" aria-hidden />}
        상품 종류 한눈에 보기
      </button>

      <Modal
        open={open}
        onClose={() => setOpen(false)}
        title="상품 종류 한눈에 보기"
        description="어디서 등록한 상품이 구매자에게 어디에 보이는지 정리했어요."
        size="lg"
      >
        <ul className="space-y-2.5">
          {TYPES.map((t) => (
            <li key={t.name + (t.tag ?? "")} className="rounded-xl border border-gray-100 bg-white p-3">
              <p className="flex flex-wrap items-center gap-1.5 text-[13.5px] font-bold text-gray-900">
                {t.name}
                {t.tag && (
                  <span className="rounded-full bg-brand-50 border border-brand-200 px-2 py-0.5 text-[11px] font-bold text-brand-800">
                    {t.tag}
                  </span>
                )}
              </p>
              <dl className="mt-1.5 space-y-0.5 text-[12px] leading-relaxed">
                <div className="flex gap-2">
                  <dt className="w-[64px] flex-none font-semibold text-gray-500">만드는 곳</dt>
                  <dd className="min-w-0 text-gray-700">{t.make}</dd>
                </div>
                <div className="flex gap-2">
                  <dt className="w-[64px] flex-none font-semibold text-gray-500">보이는 곳</dt>
                  <dd className="min-w-0 text-gray-700">{t.show}</dd>
                </div>
                <div className="flex gap-2">
                  <dt className="w-[64px] flex-none font-semibold text-gray-500">결제</dt>
                  <dd className="min-w-0 text-gray-700">{t.pay}</dd>
                </div>
              </dl>
              <Link
                href={t.href}
                onClick={() => setOpen(false)}
                className="mt-1.5 inline-block text-[12px] font-semibold text-brand-700 hover:text-brand-800"
              >
                바로 가기 →
              </Link>
            </li>
          ))}
        </ul>
        <p className="mt-3 text-[11.5px] leading-relaxed text-gray-500">
          샵 관리 &gt; 기본 정보의 &lsquo;셀러샵 판매 방식&rsquo;에 따라 주문서나 상품 탭이 구매자에게 숨겨질 수 있어요.
        </p>
      </Modal>
    </>
  );
}
