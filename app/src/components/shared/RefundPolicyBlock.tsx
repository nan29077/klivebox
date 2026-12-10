"use client";

import { Icon } from "@/components/shared/Icon";
import { Scale } from "lucide-react";

// 관리자 사이트 관리 > 교환·환불 규정(Setting.refundPolicy) 텍스트를 카드 형태로 그린다.
// 상품 상세의 배송/교환 탭과 셀러샵 주문서 팝업이 같은 규정·같은 모양을 쓴다.

export function stripEmoji(text: string): string {
  return text.replace(/[\u{1F300}-\u{1FFFF}]|[\u{2600}-\u{27BF}]|⚠️|📉|📈|✅|🙏|⚖️/gu, "").trim();
}

export default function RefundPolicyBlock({ text }: { text: string }) {
  const normalizedText = stripEmoji(text).replace(/\s+/g, " ").trim();
  const lines = normalizedText.split(/\s*(?=\d+\.\s|※)/);

  return (
    <div className="rounded-xl border border-gray-200 overflow-hidden text-[12px]">
      <div className="flex items-center gap-2 bg-gray-50 px-3.5 py-2.5 border-b border-gray-100">
        <Icon name="Warning" size={13} className="text-amber-500 flex-shrink-0" />
        <span className="font-bold text-gray-800 text-[13px]">교환 및 환불 규정</span>
      </div>
      <div className="divide-y divide-gray-50">
        {lines.map((line, i) => {
          const cleaned = stripEmoji(line);
          const isNumbered = /^\d+\./.test(cleaned);
          const isFootnote = cleaned.startsWith("※");

          if (isNumbered) {
            const titleMatch = cleaned.match(/^(\d+\.\s[^\s].*?)(?:\s{2,}|\n)([\s\S]*)$/);
            let title = cleaned;
            let body = "";
            if (titleMatch) {
              title = titleMatch[1];
              body = titleMatch[2].trim();
            } else {
              const idx = cleaned.indexOf(" ", 3);
              if (idx > 0) {
                const parenEnd = cleaned.indexOf(")", 3);
                if (parenEnd > 0) {
                  title = cleaned.substring(0, parenEnd + 1);
                  body = cleaned.substring(parenEnd + 1).trim();
                }
              }
            }
            return (
              <div key={i} className="px-3.5 py-3">
                <p className="font-semibold text-gray-800 mb-1">{stripEmoji(title)}</p>
                {body && <p className="text-gray-500 leading-relaxed">{stripEmoji(body)}</p>}
              </div>
            );
          }

          if (isFootnote) {
            return (
              <div key={i} className="px-3.5 py-3 bg-gray-50/60 flex items-start gap-2">
                <Scale size={11} className="text-gray-400 mt-0.5 flex-shrink-0" />
                <p className="text-gray-500 leading-relaxed">{stripEmoji(cleaned.replace(/^※\s*법적\s*안내\s*/, "※ 법적 안내  "))}</p>
              </div>
            );
          }

          return cleaned ? (
            <div key={i} className="px-3.5 py-2.5">
              <p className="text-gray-500 leading-relaxed">{stripEmoji(cleaned)}</p>
            </div>
          ) : null;
        })}
      </div>
    </div>
  );
}
