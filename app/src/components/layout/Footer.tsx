"use client";

import BizInfoLines from "@/components/shared/BizInfoLines";
import BrandLogo from "@/components/shared/BrandLogo";


import Link from "next/link";
import { usePathname, useSearchParams } from "next/navigation";
import { Instagram, Youtube, Mail, ChevronDown } from "lucide-react";
import { useEffect, useState } from "react";
import type { FeatureFlags, SocialLinks } from "@/lib/featureFlags";
import { FOOTER_DEFAULTS, type FooterSettings } from "@/lib/footerDefaults";
import { useShopChrome } from "@/components/shared/ShopChromeProvider";
import InquiryModal from "@/components/shared/InquiryModal";

export default function Footer({
  flags,
  socialLinks,
  footerSettings,
}: {
  flags: FeatureFlags;
  socialLinks?: SocialLinks;
  footerSettings?: FooterSettings;
}) {
  const pathname = usePathname() ?? "";
  const { subpageActive } = useShopChrome();
  const [inquiryOpen, setInquiryOpen] = useState(false);
  // 라이브에서 연 구매 화면(?from=live · 끼워 넣은 창)은 큰 회사 정보 대신 접힌 한 줄로(2026-12-16, 인수인계 B10)
  const search = useSearchParams();
  const liveBuy = search?.get("from") === "live" || search?.get("embedded") === "true";
  const [bizOpen, setBizOpen] = useState(false);
  if (/^\/shop\/[^\/]+/.test(pathname) || subpageActive) return null;

  const footer = footerSettings ?? FOOTER_DEFAULTS;

  if (liveBuy) {
    // 상품 상세는 아래에 구매 버튼 막대가 붙어 있어, 펼친 정보가 막대에 가리지 않게 그만큼 띄운다
    const underBuyBar = /^\/products\/[^/]+$/.test(pathname);
    return (
      <footer className="bg-gray-950 text-gray-400" data-testid="live-compact-footer">
        <div className="px-4 py-3">
          <button
            type="button"
            onClick={() => setBizOpen((v) => !v)}
            aria-expanded={bizOpen}
            className="flex w-full items-center justify-between gap-2 text-left text-[11px] font-semibold text-gray-300"
          >
            <span className="truncate">{footer.companyName ? `${footer.companyName} 사업자 정보` : "사업자 정보"}</span>
            <ChevronDown size={14} className={`flex-shrink-0 transition-transform ${bizOpen ? "rotate-180" : ""}`} />
          </button>
          {bizOpen && (
            <div className="mt-2 space-y-2 text-[10px] leading-relaxed text-gray-500">
              <div className="space-y-0.5">
                <BizInfoLines
                  labelClass="text-gray-400"
                  sepClass="text-gray-700"
                  lines={[
                    [["상호", footer.companyName], ["대표", footer.ceoName]],
                    [["사업자등록번호", footer.bizNum], ["통신판매신고번호", footer.mailOrderNum]],
                    [["대표번호", footer.phone]],
                    [["주소", footer.address]],
                  ]}
                />
              </div>
              <div className="flex gap-3">
                <Link href="/support/terms" className="hover:text-gray-300">이용약관</Link>
                <Link href="/support/privacy" className="hover:text-gray-300">개인정보처리방침</Link>
              </div>
              <p>&copy; {footer.copyright}</p>
            </div>
          )}
        </div>
        <div className={underBuyBar ? "h-[calc(10rem+env(safe-area-inset-bottom))]" : "h-[env(safe-area-inset-bottom)]"} />
      </footer>
    );
  }

  // 활성화된 소셜 링크만 렌더
  const activeSocials: { href: string; icon: typeof Instagram; label: string }[] = [];
  if (socialLinks?.instagramEnabled && socialLinks.instagramUrl) {
    activeSocials.push({ href: socialLinks.instagramUrl, icon: Instagram, label: "인스타그램" });
  }
  if (socialLinks?.youtubeEnabled && socialLinks.youtubeUrl) {
    activeSocials.push({ href: socialLinks.youtubeUrl, icon: Youtube, label: "유튜브" });
  }
  if (socialLinks?.emailEnabled && socialLinks.emailUrl) {
    activeSocials.push({ href: socialLinks.emailUrl, icon: Mail, label: "이메일" });
  }

  return (
    <>
    <footer className="bg-gray-950 text-gray-400">
      <div className="px-4 py-5">
        <div className="grid grid-cols-2 gap-6 mb-6">
          {/* 브랜드 */}
          <div className="col-span-2">
            <Link href="/" className="inline-block mb-3">
              <BrandLogo variant="footer-dark" className="h-9 w-auto object-contain" />
            </Link>
            {activeSocials.length > 0 && (
              <div className="flex gap-2">
                {activeSocials.map(({ href, icon: Icon, label }) => (
                  <a
                    key={label}
                    href={href}
                    target="_blank"
                    rel="noopener noreferrer"
                    aria-label={label}
                    className="p-1.5 bg-gray-800 rounded-full hover:bg-gray-700 transition-colors"
                  >
                    <Icon size={14} strokeWidth={1.5} />
                  </a>
                ))}
              </div>
            )}
          </div>

          {/* 서비스 */}
          <div>
            <h4 className="text-xs font-semibold text-white mb-3">서비스</h4>
            <ul className="space-y-2">
              <li><Link href="/auth/register?for=business&role=SELLER" className="text-xs hover:text-white transition-colors">라이브 셀러 신청하기</Link></li>
              <li><Link href="/support/seller-guide" className="text-xs hover:text-white transition-colors">라이브 셀러 신청 안내</Link></li>
              <li><Link href="/support/terms" className="text-xs hover:text-white transition-colors">이용약관</Link></li>
              <li><Link href="/support/privacy" className="text-xs hover:text-white transition-colors">개인정보처리방침</Link></li>
            </ul>
          </div>

          {/* 고객센터 */}
          <div>
            <h4 className="text-xs font-semibold text-white mb-3">고객센터</h4>
            <ul className="space-y-2">
              <li><Link href="/support/contact" className="text-xs hover:text-white transition-colors">1대1 문의</Link></li>
              <li><Link href="/support/faq" className="text-xs hover:text-white transition-colors">자주 묻는 질문</Link></li>
              <li><Link href="/support/shipping" className="text-xs hover:text-white transition-colors">배송 안내</Link></li>
              <li>
                <button
                  onClick={() => setInquiryOpen(true)}
                  className="text-xs hover:text-white transition-colors text-left"
                >
                  상담 신청
                </button>
              </li>
            </ul>
          </div>
        </div>

        <div className="border-t border-gray-800 pt-4">
          <div className="space-y-2 text-[10px] text-gray-500 leading-relaxed">
            <div className="space-y-0.5">
              <BizInfoLines
                labelClass="text-gray-400"
                sepClass="text-gray-700"
                lines={[
                  [["상호", footer.companyName], ["대표", footer.ceoName]],
                  [["사업자등록번호", footer.bizNum], ["통신판매신고번호", footer.mailOrderNum]],
                  [["대표번호", footer.phone]],
                  [["주소", footer.address]],
                ]}
              />
            </div>
            <div className="flex flex-col items-start gap-2 pt-2 border-t border-gray-900">
              <div className="flex gap-3">
                <Link href="/support/terms" className="hover:text-gray-300">이용약관</Link>
                <Link href="/support/privacy" className="hover:text-gray-300">개인정보처리방침</Link>
              </div>
              <p>&copy; {footer.copyright}</p>
            </div>
          </div>
        </div>
      </div>

      {/* 모바일 하단 네비 높이만큼 여백 */}
      <div className="h-16" />
    </footer>

    {inquiryOpen && <InquiryModal source="FOOTER" onClose={() => setInquiryOpen(false)} />}
  </>
  );
}
