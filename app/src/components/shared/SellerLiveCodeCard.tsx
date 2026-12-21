"use client";

import styles from "./SellerLiveCodeCard.module.css";
import { Icon } from '@/components/shared/Icon';
import { useEffect, useState } from "react";
import { LIVE_SHARE_CARDS, liveRoomPath, shareLiveChannelOnKakao } from "@/lib/live/share";
import LiveRoomLinks from "@/components/live/LiveRoomLinks";
import { copyText } from "@/lib/clipboard";
import { Button } from "@/components/ui/Button";
import { useToast } from "@/components/ui/Toast";

// 셀러 대시보드: 내 라이브 코드 + 내 라이브 링크 + 공유(카카오톡/링크).
export default function SellerLiveCodeCard({ roomId, code, shopName, linkedLive }: {
  roomId: string;
  code: string;
  shopName: string;
  linkedLive?: { shareCode: string; shareSlogan: string | null };
}) {
  const [copied, setCopied] = useState<string | null>(null);
  const toast = useToast();

  // origin 은 클라이언트에서만 확정된다. 렌더 중에 window 를 읽으면 서버 HTML("")과
  // 클라이언트("https://...")의 텍스트가 달라져 hydration 이 깨지므로 마운트 후에 채운다.
  const [origin, setOrigin] = useState("");
  useEffect(() => setOrigin(window.location.origin), []);
  const liveEntryUrl = origin + liveRoomPath(roomId, "channel");
  const message = `라이브 코드 ${code}\n${linkedLive?.shareSlogan || LIVE_SHARE_CARDS.channel.slogan}`;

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
    if (shareLiveChannelOnKakao(title, url, linkedLive?.shareCode ?? code, linkedLive?.shareSlogan)) return;
    if (navigator.share) {
      navigator.share({ title, text, url }).catch(() => {});
      return;
    }
    copy([title, text, url].join("\n"), fallbackKey);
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
        {shopName}의 대문과 시청 주소는 고정이에요. 새 라이브를 시작하면 같은 주소에서 방송이 바뀝니다.
      </p>

      {/* 내 라이브 링크 */}
      <div className={`${styles.rule} mt-3 pt-3 border-t`}>
        <div className="flex items-center gap-1.5 mb-1.5">
          <Icon name="LinkShorten" size={12} strokeWidth={1.5} className={`${styles.caption} flex-shrink-0`} />
          <p className={`${styles.caption} text-xs font-medium`}>내 방송실 대문</p>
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
        <div className="mt-2 grid gap-2">
          <LiveRoomLinks roomId={roomId} />
          <Button onClick={() => share(message, liveEntryUrl, `${shopName} 라이브`, "share")}>
            {copied === "share" ? "복사됨" : "대문 공유하기"}
          </Button>
        </div>
      </div>
    </div>
  );
}
