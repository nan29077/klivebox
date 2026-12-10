"use client";

import styles from "./SellerLiveCodeCard.module.css";
import { Icon } from '@/components/shared/Icon';
import { useEffect, useState } from "react";
import { copyText } from "@/lib/clipboard";
import { Button } from "@/components/ui/Button";
import { useToast } from "@/components/ui/Toast";

// 셀러 대시보드: 내 라이브 코드 + 내 라이브 링크 + 공유(카카오톡/링크).
export default function SellerLiveCodeCard({ code, shopName }: { code: string; shopName: string }) {
  const [copied, setCopied] = useState<string | null>(null);
  const toast = useToast();

  // 공유 링크: 방송 여부에 따라 라이브 시청 페이지/외부 라이브/셀러샵으로 서버에서 분기 리다이렉트
  //
  // origin 은 클라이언트에서만 확정된다. 렌더 중에 window 를 읽으면 서버 HTML("")과
  // 클라이언트("https://...")의 텍스트가 달라져 hydration 이 깨지므로 마운트 후에 채운다.
  const [origin, setOrigin] = useState("");
  useEffect(() => setOrigin(window.location.origin), []);
  const liveEntryUrl = `${origin}/live-code/${code}`;
  const message = `[${shopName}] 라이브 코드: ${code}\n아래 링크를 열면 방송 중일 때 라이브로, 방송 전이면 셀러샵으로 바로 이동해요!\n${liveEntryUrl}`;

  const copy = async (text: string, key: string) => {
    const ok = await copyText(text);
    if (!ok) {
      toast.error("복사하지 못했어요. 직접 선택해서 복사해 주세요.");
      return;
    }
    setCopied(key);
    setTimeout(() => setCopied(null), 1500);
  };

  // 통합 공유: 카카오 SDK 로드 시 카카오톡 공유 → 없으면 Web Share API → 둘 다 없으면 클립보드 복사
  const share = (text: string, url: string, title: string, fallbackKey: string) => {
    const w = window as any;
    if (w.Kakao?.Share?.sendDefault) {
      try {
        w.Kakao.Share.sendDefault({
          objectType: "feed",
          content: { title, description: text, link: { webUrl: url, mobileWebUrl: url } },
        });
        return;
      } catch {}
    }
    if (navigator.share) {
      navigator.share({ title, text, url }).catch(() => {});
      return;
    }
    copy(text + "\n" + url, fallbackKey);
  };

  return (
    <div className={`${styles.card} rounded-xl p-4`}>
      {/* 라이브 코드 헤더 */}
      <div className="flex items-center gap-1.5 mb-2">
        <Icon name="Live" size={15} className={styles.signal} />
        <p className={`${styles.title} text-[12px] font-bold`}>내 라이브 코드</p>
      </div>

      {/* 코드 필드 */}
      <div className="flex items-center gap-2">
        <code className={`${styles.code} flex-1 text-[19px] font-extrabold tracking-wide rounded-lg px-3 py-2 truncate`}>{code}</code>
        <Button onClick={() => copy(code, "code")} className="shrink-0">
          {copied === "code" ? "복사됨" : "복사"}
        </Button>
      </div>

      {/* 안내 문구 */}
      <p className={`${styles.support} text-xs mt-2 leading-relaxed`}>
        고객이 이 코드로 공유 링크를 열면 <b>방송 중일 땐 라이브</b>로, 방송 전이면 <b>{shopName} 샵</b>으로 바로 이동해요.
      </p>

      {/* 내 라이브 링크 */}
      <div className={`${styles.rule} mt-3 pt-3 border-t`}>
        <div className="flex items-center gap-1.5 mb-1.5">
          <Icon name="LinkShorten" size={12} strokeWidth={1.5} className={`${styles.caption} flex-shrink-0`} />
          <p className={`${styles.caption} text-xs font-medium`}>내 라이브 링크</p>
        </div>
        <div className={`${styles.url} flex items-center gap-2 rounded-lg border px-3 py-2`}>
          <Icon name="LinkShorten" size={12} strokeWidth={1.5} className="flex-shrink-0" />
          <a
            href={liveEntryUrl}
            target="_blank"
            rel="noopener noreferrer"
            className="flex-1 text-xs truncate transition-colors"
          >
            {liveEntryUrl}
          </a>
        </div>
        {/* 버튼 영역: 링크복사 + 공유하기 */}
        <div className="flex gap-2 mt-2">
          <Button className="flex-1" onClick={() => copy(liveEntryUrl, "link")}>
            {copied === "link" ? "복사됨" : "링크 복사"}
          </Button>
          <Button className="flex-1" onClick={() => share(message, liveEntryUrl, `${shopName} 라이브`, "share")}>
            {copied === "share" ? "복사됨" : "공유하기"}
          </Button>
        </div>
      </div>
    </div>
  );
}
