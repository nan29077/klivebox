"use client";

import BrandLogo from "@/components/shared/BrandLogo";


import { Icon } from '@/components/shared/Icon';
import { useState, useEffect } from "react";
import InquiryModal from "@/components/shared/InquiryModal";
import { PLATFORM_INFO, telHref } from "@/lib/platformInfo";

interface SellerShopFooterProps {
  sellerInfo: {
    // 셀러샵 주소 — 도입문의에 "어느 셀러샵 하단에서 왔는지" 남길 때 쓴다
    slug?: string;
    shopName: string;
    businessType: string | null;
    representativeName: string | null;
    businessRegistrationNo: string | null;
    telecomSalesLicenseNo: string | null;
    businessAddress: string | null;
    businessCategory: string | null;
    /** 셀러 고객센터 — 있으면 판매자 정보 맨 위에 전화 버튼으로 크게 */
    csPhone?: string | null;
    csHours?: string | null;
  };
}

export default function SellerShopFooter({ sellerInfo }: SellerShopFooterProps) {
  const [open, setOpen] = useState(false);
  const [usageOpen, setUsageOpen] = useState(false);
  const [usagePolicy, setUsagePolicy] = useState<string | null>(null);
  const [inquiryOpen, setInquiryOpen] = useState(false);

  // 최고관리자 "라이브 셀러샵 정책 > 이용 안내"(usagePolicy)를 불러와 표시
  useEffect(() => {
    fetch("/api/admin/site-config")
      .then((r) => r.json())
      .then((d) => {
        if (d.usagePolicy) setUsagePolicy(d.usagePolicy);
      })
      .catch(() => {});
  }, []);

  const isBusiness = sellerInfo.businessType === "business";

  // 표시할 셀러 사업자 정보 행 (값이 있는 항목만)
  const rows: { label: string; value: string }[] = [
    { label: "상호", value: sellerInfo.shopName },
    ...(sellerInfo.representativeName ? [{ label: "대표자", value: sellerInfo.representativeName }] : []),
    ...(sellerInfo.businessRegistrationNo ? [{ label: "사업자등록번호", value: sellerInfo.businessRegistrationNo }] : []),
    ...(sellerInfo.telecomSalesLicenseNo ? [{ label: "통신판매업신고", value: sellerInfo.telecomSalesLicenseNo }] : []),
    ...(sellerInfo.businessCategory ? [{ label: "업종/업태", value: sellerInfo.businessCategory }] : []),
    ...(sellerInfo.businessAddress ? [{ label: "주소", value: sellerInfo.businessAddress }] : []),
  ];

  return (
    <>
    <footer className="mt-8 border-t border-gray-100 bg-gray-50">
      <div className="px-4 py-5 space-y-3">
        <BrandLogo className="h-8 w-auto" />
        {/* ── 판매자 고객센터 — 주문·배송·환불 문의는 여기로. 가장 먼저, 가장 크게. ── */}
        {sellerInfo.csPhone ? (
          <a
            href={telHref(sellerInfo.csPhone)}
            className="flex items-center gap-3 rounded-xl bg-white border-2 border-brand-300 px-4 py-3 shadow-sm active:bg-brand-50 transition-colors"
          >
            <span className="w-9 h-9 rounded-full bg-brand-500 text-white flex items-center justify-center flex-shrink-0">
              <Icon name="Phone" size={16} />
            </span>
            <span className="min-w-0 flex-1">
              <span className="block text-[10.5px] font-bold text-gray-500">{sellerInfo.shopName} 고객센터</span>
              <span className="block text-[16px] font-extrabold text-gray-900 tabular-nums tracking-tight">
                {sellerInfo.csPhone}
              </span>
              {sellerInfo.csHours && (
                <span className="block text-[10px] text-gray-500 mt-0.5">{sellerInfo.csHours}</span>
              )}
            </span>
            <span className="text-[10.5px] font-bold text-brand-600 flex-shrink-0">전화하기</span>
          </a>
        ) : (
          <p className="text-[10.5px] text-gray-500 leading-relaxed rounded-xl bg-white border border-gray-100 px-3 py-2.5">
            주문·배송·환불 문의는 <b className="text-gray-700">판매자({sellerInfo.shopName})</b>에게 해 주세요.
            K 라이브 박스는 거래의 당사자가 아니어서 개별 주문을 처리해 드릴 수 없습니다.
          </p>
        )}

        {/* ── 판매자(셀러) 사업자 정보 ── */}
        <div>
          <div className="flex items-center gap-1.5 mb-2">
            <Icon name="Store" size={13} className="text-gray-400" />
            <h4 className="text-[11px] font-bold text-gray-500">판매자 정보</h4>
            <span className="text-[9px] text-gray-300">
              {isBusiness ? "사업자 판매자" : "개인 판매자"}
            </span>
          </div>
          <div className="space-y-1">
            {rows.map((r) => (
              <p key={r.label} className="text-[10px] text-gray-500 leading-relaxed">
                <span className="text-gray-400">{r.label}</span>
                <span className="mx-1.5 text-gray-300">·</span>
                <span className="text-gray-600">{r.value}</span>
              </p>
            ))}
          </div>
        </div>

        {/* ── 통신판매중개자(K 라이브 박스) 고지 ── */}
        <div className="rounded-xl bg-white border border-gray-100 overflow-hidden">
          <button
            type="button"
            onClick={() => setOpen((v) => !v)}
            className="w-full flex items-center gap-2 px-3 py-2.5 text-left"
          >
            <Icon name="Info" size={13} className="text-gray-400 flex-shrink-0" />
            <span className="flex-1 text-[10.5px] text-gray-500 leading-snug">
              <b className="text-gray-600 font-semibold">K 라이브 박스는 통신판매중개자</b>이며 거래의 당사자가 아닙니다.
            </span>
            <span className="text-[9px] text-gray-400 flex items-center gap-0.5 flex-shrink-0">
              자세히 보기
              <Icon name="ChevronDown" size={12} className={`transition-transform ${open ? "rotate-180" : ""}`} />
            </span>
          </button>

          {open && (
            <div className="px-3 pb-3 pt-0.5 border-t border-gray-50 animate-fade-in">
              <p className="text-[10px] text-gray-500 leading-relaxed mt-2">
                K 라이브 박스는 통신판매중개자로서 통신판매의 당사자가 아니며, 상품의 주문·배송·환불 등 거래에 대한
                의무와 책임은 판매자(라이브 셀러)에게 있습니다. K LIVE BOX는 거래 시스템(플랫폼)을 제공할 뿐 개별 거래에 대해서는
                책임을 지지 않습니다.
              </p>
              <p className="text-[10px] text-gray-600 leading-relaxed mt-2 rounded-lg bg-brand-50 border border-brand-100 px-2.5 py-2">
                <b>주문·배송·환불 문의는 판매자({sellerInfo.shopName}) 고객센터로</b> 연락해 주세요.
                아래 K LIVE BOX 번호는 결제 시스템·사이트 오류 등 <b>플랫폼 문의 전용</b>이며, 개별 주문은 확인·처리해 드릴 수 없습니다.
              </p>
              <div className="mt-3 pt-3 border-t border-gray-50 space-y-0.5 text-[10px] text-gray-400 leading-relaxed">
                <p className="font-semibold text-gray-500 mb-1">통신판매중개자 정보</p>
                <p><span className="text-gray-400">상호</span> {PLATFORM_INFO.companyName} · <span className="text-gray-400">대표</span> {PLATFORM_INFO.ceoName}</p>
                <p><span className="text-gray-400">사업자등록번호</span> {PLATFORM_INFO.bizNum}</p>
                <p><span className="text-gray-400">통신판매신고번호</span> {PLATFORM_INFO.mailOrderNum}</p>
                <p><span className="text-gray-400">플랫폼 문의(결제 시스템 오류 등)</span> {PLATFORM_INFO.phone}</p>
                <p><span className="text-gray-400">주소</span> {PLATFORM_INFO.address}</p>
              </div>
            </div>
          )}
        </div>

        {/* ── 이용 안내 (usagePolicy) ── */}
        {usagePolicy && (
          <div className="rounded-xl bg-white border border-gray-100 overflow-hidden">
            <button
              type="button"
              onClick={() => setUsageOpen((v) => !v)}
              className="w-full flex items-center gap-2 px-3 py-2.5 text-left"
            >
              <Icon name="File" size={13} className="text-gray-400 flex-shrink-0" />
              <span className="flex-1 text-[10.5px] font-semibold text-gray-600 leading-snug">
                이용 안내
              </span>
              <Icon name="ChevronDown" size={12} className={`text-gray-400 transition-transform flex-shrink-0 ${usageOpen ? "rotate-180" : ""}`} />
            </button>

            {usageOpen && (
              <div className="px-3 pb-3 pt-0.5 border-t border-gray-50 animate-fade-in">
                <div className="text-[10px] text-gray-500 leading-relaxed mt-2 whitespace-pre-line">
                  {usagePolicy}
                </div>
              </div>
            )}
          </div>
        )}

        {/* ── 셀러 도입 안내 — 구매자가 "문의" 버튼으로 오인해 누르지 않도록 작은 링크로만 둔다 ── */}
        <button
          type="button"
          onClick={() => setInquiryOpen(true)}
          className="w-full text-center text-[10.5px] text-gray-400 pt-2 hover:text-gray-600 transition-colors"
        >
          라이브 셀러이신가요?{" "}
          <span className="font-semibold text-gray-500 underline underline-offset-2">K LIVE BOX로 내 샵 만들기 →</span>
        </button>

        <p className="text-[10px] text-gray-400 text-center pt-1">
          &copy; {new Date().getFullYear()} K LIVE BOX. All rights reserved.
        </p>
      </div>
    </footer>

    {inquiryOpen && (
      <InquiryModal
        source="SHOP_FOOTER"
        shopSlug={sellerInfo.slug}
        shopName={sellerInfo.shopName}
        shopCsPhone={sellerInfo.csPhone}
        shopCsHours={sellerInfo.csHours}
        onClose={() => setInquiryOpen(false)}
      />
    )}
    </>
  );
}
