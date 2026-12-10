"use client";

import Link from "next/link";
import { useEffect, useState } from "react";
import { Info, X } from "lucide-react";
import { cn } from "@/lib/utils";
import ProductTypeGuideButton from "@/components/seller/ProductTypeGuide";

/**
 * 셀러 화면 곳곳의 "여기에 보이는 상품은 어디서 등록한 것인지" 안내 상자.
 *
 * 상품 종류(내 상품 / 신청 상품 / 간편 상품(마이샵 진열용) / 간편 상품(주문서 선택용) / 패키지)가
 * 화면마다 달라 셀러가 헷갈리기 쉬워서, 모든 화면에 같은 모양·같은 말투로 붙인다.
 *
 * 기본은 펼쳐져 있고 [닫기]를 누르면 접힌다. 접은 상태는 이 브라우저에 화면별로 기억하고,
 * 접힌 뒤에는 작은 [상품 안내 보기] 버튼으로 다시 펼칠 수 있다.
 */
export interface ProductGuideRow {
  label: string;
  text: React.ReactNode;
}

const STORAGE_PREFIX = "klb_product_guide_closed:";

export default function ProductGuideNote({
  id,
  title = "이 화면에 보이는 상품",
  rows,
  links,
  showTypeGuide = true,
  className,
}: {
  /** 화면마다 다른 값 — 접은 상태를 기억하는 키 */
  id: string;
  title?: string;
  rows: ProductGuideRow[];
  links?: { href: string; label: string }[];
  showTypeGuide?: boolean;
  className?: string;
}) {
  // 서버 렌더와 첫 화면은 항상 "펼침" — 기억된 값은 화면이 뜬 뒤에 읽는다(깜빡임·불일치 방지)
  const [closed, setClosed] = useState(false);

  useEffect(() => {
    try {
      if (window.localStorage.getItem(STORAGE_PREFIX + id) === "1") setClosed(true);
    } catch {
      // 사생활 보호 모드 등 저장소를 못 쓰면 늘 펼쳐 둔다
    }
  }, [id]);

  const remember = (value: boolean) => {
    setClosed(value);
    try {
      if (value) window.localStorage.setItem(STORAGE_PREFIX + id, "1");
      else window.localStorage.removeItem(STORAGE_PREFIX + id);
    } catch {
      // 기억하지 못해도 지금 화면에서는 동작한다
    }
  };

  if (closed) {
    return (
      <div className={cn("flex justify-end", className)}>
        <button
          type="button"
          onClick={() => remember(false)}
          className="inline-flex items-center gap-1 rounded-full border border-brand-100 bg-brand-50 px-2.5 py-1 text-[11.5px] font-semibold text-brand-700 hover:bg-brand-100 transition-colors"
        >
          <Info size={12} aria-hidden /> 상품 안내 보기
        </button>
      </div>
    );
  }

  return (
    <div
      className={cn("rounded-xl border border-brand-100 bg-brand-50/70 px-3.5 py-3 sm:px-4", className)}
      role="note"
      aria-label={title}
    >
      <div className="flex items-start gap-2">
        <Info size={16} className="mt-0.5 flex-none text-brand-600" aria-hidden />
        <p className="min-w-0 flex-1 text-[13px] font-bold text-brand-900">{title}</p>
        <button
          type="button"
          onClick={() => remember(true)}
          className="-mr-1 -mt-1 inline-flex flex-none items-center gap-0.5 rounded-lg px-1.5 py-1 text-[11.5px] font-semibold text-brand-700 hover:bg-brand-100 transition-colors"
          aria-label="상품 안내 닫기"
        >
          닫기 <X size={12} aria-hidden />
        </button>
      </div>
      <div className="mt-1.5 sm:pl-6">
          <dl className="space-y-1.5 sm:space-y-1">
            {rows.map((row) => (
              <div key={row.label} className="text-[12px] leading-relaxed sm:flex sm:gap-2">
                <dt className="font-semibold text-brand-800 sm:w-[96px] sm:flex-none">{row.label}</dt>
                <dd className="min-w-0 text-gray-700">{row.text}</dd>
              </div>
            ))}
          </dl>
          {(links?.length || showTypeGuide) && (
            <div className="mt-2 flex flex-wrap items-center gap-x-3 gap-y-1.5">
              {links?.map((l) => (
                <Link
                  key={l.href + l.label}
                  href={l.href}
                  className="text-[12px] font-semibold text-brand-700 underline-offset-2 hover:underline"
                >
                  {l.label} →
                </Link>
              ))}
              {showTypeGuide && <ProductTypeGuideButton variant="link" />}
            </div>
          )}
      </div>
    </div>
  );
}
