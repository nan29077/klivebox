"use client";
// 이미 등록된 계정이 쿠폰·코드 링크로 들어와 몰 홈으로 옮겨졌을 때 한 번 띄우는 안내 (2026-11-25)
// 주소의 ?crew=seller|member 를 읽어 보여 주고, 주소에서 그 표시는 지운다(새로고침해도 다시 안 뜸).
import { useEffect, useState } from "react";
import { usePathname, useRouter, useSearchParams } from "next/navigation";
import { Check, X } from "lucide-react";

export default function MallCrewNotice({ memberLabel, discountRate }: { memberLabel: string | null; discountRate: number }) {
  const sp = useSearchParams();
  const router = useRouter();
  const pathname = usePathname() ?? "/mall";
  const kind = sp?.get("crew");
  const [text, setText] = useState<string | null>(null);
  useEffect(() => {
    if (kind !== "seller" && kind !== "member") return;
    setText(
      kind === "seller"
        ? "셀러 계정은 코드 등록 없이 셀러 구매가로 쇼핑할 수 있어요."
        : `이미 ${memberLabel ?? "크루"}로 등록되어 있어요.${discountRate > 0 ? ` 지금 회원가 ${discountRate}%로 쇼핑할 수 있어요.` : ""}`,
    );
    const rest = new URLSearchParams(sp?.toString() ?? "");
    rest.delete("crew");
    const qs = rest.toString();
    router.replace(pathname + (qs ? `?${qs}` : ""), { scroll: false });
    const t = setTimeout(() => setText(null), 6000);
    return () => clearTimeout(t);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [kind]);
  if (!text) return null;
  return (
    <div className="pointer-events-none fixed inset-x-0 top-20 z-[60] flex justify-center px-4" role="status" data-testid="mall-crew-notice">
      <div className="pointer-events-auto flex max-w-md items-start gap-2 rounded-2xl bg-white px-4 py-3 text-sm font-semibold text-gray-900 shadow-[0_12px_32px_-12px_rgba(15,35,80,0.35)] ring-1 ring-gray-200">
        <Check className="mt-0.5 h-4 w-4 shrink-0 text-emerald-600" aria-hidden />
        <span className="leading-relaxed">{text}</span>
        <button type="button" onClick={() => setText(null)} className="ml-1 shrink-0 text-gray-400" aria-label="안내 닫기">
          <X className="h-4 w-4" />
        </button>
      </div>
    </div>
  );
}
