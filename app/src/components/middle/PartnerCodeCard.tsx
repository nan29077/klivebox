"use client";
// 파트너 코드·셀러 가입 링크 (2026-11-26, K 라이브 박스)
// 셀러가 가입할 때 이 코드를 넣거나 이 링크로 가입하면 내 소속 셀러가 된다. 내 상품은 소속 셀러에게만 보인다.
import { useState } from "react";
import { PARTNER_LABEL } from "@/lib/accountLabels";

export default function PartnerCodeCard({ code }: { code: string | null }) {
  const [copied, setCopied] = useState<string | null>(null);
  if (!code) return null;
  const link = typeof window === "undefined" ? `/auth/register?for=business&role=SELLER&partner=${code}` : `${window.location.origin}/auth/register?for=business&role=SELLER&partner=${code}`;
  const copy = async (v: string, k: string) => {
    try {
      await navigator.clipboard.writeText(v);
      setCopied(k);
      setTimeout(() => setCopied(null), 1500);
    } catch {
      /* 복사 실패 시 무시 */
    }
  };
  return (
    <section className="mb-5 rounded-2xl border border-gray-200 bg-white p-4" data-testid="partner-code-card">
      <p className="text-xs font-semibold text-gray-500">내 {PARTNER_LABEL} 코드</p>
      <div className="mt-1 flex flex-wrap items-center gap-2">
        <b className="font-mono text-xl tracking-wider text-gray-900" data-testid="partner-code">{code}</b>
        <button type="button" onClick={() => copy(code, "code")} className="rounded-lg border border-gray-300 px-2.5 py-1.5 text-xs font-semibold text-gray-700">
          {copied === "code" ? "복사됨" : "코드 복사"}
        </button>
        <button type="button" onClick={() => copy(link, "link")} className="rounded-lg border border-gray-300 px-2.5 py-1.5 text-xs font-semibold text-gray-700" data-testid="partner-link-copy">
          {copied === "link" ? "복사됨" : "셀러 가입 링크 복사"}
        </button>
      </div>
      <p className="mt-2 text-xs leading-relaxed text-gray-500">
        셀러가 가입할 때 이 코드를 넣거나 링크로 가입하면 내 소속 셀러가 돼요. 아래 ‘셀러 등록’으로 직접 등록할 수도 있어요. 내가 등록한 상품은 소속 셀러에게만 보이고 판매돼요.
      </p>
    </section>
  );
}
