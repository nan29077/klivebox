"use client";

import Link from "next/link";
import { FOOTER_DEFAULTS, type FooterSettings } from "@/lib/footerDefaults";
import { useSupportEmail } from "@/components/shared/useSupportEmail";
import BizInfoLines from "@/components/shared/BizInfoLines";

// 전자상거래법(소비자보호법)상 서비스 초기 화면(로그인/회원가입 등 (public) 레이아웃 밖 화면)
// 하단에 노출해야 하는 사업자 정보 푸터.
// 상호·대표·사업자등록번호·통신판매업 신고번호·전화·이메일·주소 + 이용약관/개인정보처리방침.
export default function BusinessInfoFooter({ settings }: { settings?: FooterSettings }) {
  const f = settings ?? FOOTER_DEFAULTS;
  const supportEmail = useSupportEmail();
  return (
    <footer className="w-full max-w-md mx-auto mt-8 pt-5 border-t border-gray-200 text-[10px] leading-relaxed text-gray-400">
      <div className="space-y-1">
        <BizInfoLines
          labelClass="text-gray-500"
          sepClass="text-gray-300"
          lines={[
            [["상호", f.companyName], ["대표", f.ceoName]],
            [["사업자등록번호", f.bizNum], ["통신판매업 신고번호", f.mailOrderNum]],
            [["전화", f.phone], ["이메일", supportEmail]],
            [["주소", f.address]],
          ]}
        />
        <div className="flex gap-3 pt-1.5">
          <Link href="/support/terms" className="hover:text-gray-600">이용약관</Link>
          <Link href="/support/privacy" className="hover:text-gray-600">개인정보처리방침</Link>
        </div>
        <p className="pt-1">&copy; {f.copyright}</p>
      </div>
    </footer>
  );
}
