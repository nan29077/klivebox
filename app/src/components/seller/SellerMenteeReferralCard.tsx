"use client";

import { Icon } from "@/components/shared/Icon";
import { useState } from "react";
import { Gift } from "lucide-react";
import { useAppDialog } from "@/components/shared/AppDialog";
import { copyText } from "@/lib/clipboard";
import { Button } from "@/components/ui/Button";

// 새로고침 아이콘 (라인형 SVG)
const RefreshIcon = ({ spinning }: { spinning: boolean }) => (
  <Icon name="RotateCcw" size={12} strokeWidth={1.5} className={spinning ? "animate-spin" : undefined} />
);

interface Props {
  referralCode: string | null;
  referralLink: string | null;
}

export default function SellerMenteeReferralCard({ referralCode: initialCode, referralLink: initialLink }: Props) {
  const [code, setCode] = useState(initialCode);
  const [link, setLink] = useState(initialLink);
  const [copied, setCopied] = useState<string | null>(null);
  const [issuing, setIssuing] = useState(false);
  const { appAlert } = useAppDialog();

  const copy = async (text: string, key: string) => {
    const ok = await copyText(text);
    if (ok) {
      setCopied(key);
      setTimeout(() => setCopied(null), 1500);
    } else {
      appAlert("복사하지 못했습니다. 코드를 길게 눌러 직접 복사해 주세요.");
    }
  };

  const share = async () => {
    const shareText = link
      ? `셀러 추천 코드: ${code}\n가입 링크: ${link}`
      : `셀러 추천 코드: ${code}`;
    const shareUrl = link ?? "";
    if (navigator.share) {
      try {
        await navigator.share({ title: "셀러 가입 추천", text: shareText, url: shareUrl });
        return;
      } catch {}
    }
    await copy(link ?? code ?? "", "share");
  };

  const issueCode = async () => {
    setIssuing(true);
    try {
      const res = await fetch("/api/seller/mentee-referral");
      if (!res.ok) {
        const data = await res.json().catch(() => ({}));
        throw new Error(data.error || "");
      }
      const data = await res.json();
      setCode(data.code);
      setLink(data.referralLink);
    } catch (e: any) {
      appAlert(e?.message || "코드 발급에 실패했습니다. 잠시 후 다시 시도해주세요.");
    } finally {
      setIssuing(false);
    }
  };

  return (
    <div className="bg-gradient-to-br from-gray-900 to-gray-800 rounded-xl p-4 text-white">
      {/* 헤더 */}
      <div className="flex items-center gap-1.5 mb-2">
        <Gift size={15} className="text-brand-400" />
        <p className="text-[12px] font-bold">나의 셀러 추천 코드</p>
      </div>

      {!code ? (
        <div className="text-center py-2">
          <p className="text-xs text-white/40 mb-3">아직 셀러 추천 코드가 없습니다</p>
          <Button onClick={issueCode} disabled={issuing} icon={<RefreshIcon spinning={issuing} />}>
            {issuing ? "발급 중..." : "셀러 추천 코드 발급"}
          </Button>
        </div>
      ) : (
        <div className="space-y-2.5">
          {/* 추천인코드 */}
          <div>
            <p className="text-[11px] font-medium text-white/40 mb-1">셀러 추천 코드</p>
            <div className="flex items-center gap-2">
              <code className="flex-1 text-[19px] font-extrabold tracking-wide bg-white/10 rounded-lg px-3 py-2 truncate">
                {code}
              </code>
              <Button onClick={() => copy(code!, "code")} className="shrink-0">
                {copied === "code" ? "복사됨" : "복사"}
              </Button>
            </div>
          </div>

          {/* 안내 박스 */}
          <div className="bg-white/10 rounded-xl px-3 py-2.5">
            <p className="text-[10.5px] text-white/60 leading-relaxed">
              이 코드로 가입한 셀러가 판매를 시작하면{" "}
              <b className="text-white/80">추천 커미션</b>이 적립됩니다.{" "}
              <a href="/seller/mentees" className="text-brand-400/80 hover:text-brand-400 underline transition-colors">
                멘티셀러 관리 →
              </a>
            </p>
          </div>

          {/* 내 추천인 링크 */}
          {link && (
            <div className="pt-1">
              <div className="flex items-center gap-1.5 mb-1.5">
                <Icon name="LinkShorten" size={12} strokeWidth={1.5} className="text-white/70 flex-shrink-0" />
                <p className="text-[11px] font-medium text-white/40">내 셀러 추천 링크</p>
              </div>
              <div className="flex items-center gap-2 bg-brand-400/10 rounded-lg border border-brand-400/30 px-3 py-2">
                <Icon name="LinkShorten" size={12} strokeWidth={1.5} className="text-brand-500/80 flex-shrink-0" />
                <span className="flex-1 text-[11px] text-brand-400/80 truncate font-mono">{link}</span>
              </div>
            </div>
          )}

          {/* 공유 버튼 그리드 */}
          <div className="grid grid-cols-2 gap-2">
            <Button onClick={share}>
              {copied === "share" ? "복사됨" : "공유하기"}
            </Button>
            <Button
              variant="ghost"
              onClick={() => link && copy(link, "link")}
              disabled={!link}
              className="bg-white/10 text-white hover:bg-white/20"
            >
              {copied === "link" ? "복사됨" : "링크 복사"}
            </Button>
          </div>
        </div>
      )}
    </div>
  );
}
