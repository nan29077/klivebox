"use client";

import { useEffect, useState } from "react";
import { EntryPlayer } from "./LiveEntry";
import IvsPlayer from "@/components/live/IvsPlayer";

/**
 * 대문 자체 송출 미리보기(2026-12-16)
 *  - 소리 없이 자동 재생, 화질은 480p 이하
 *  - 탭이 가려지면 멈추고(플레이어를 내림) 돌아오면 다시 붙인다
 *  - 시청자 수에는 세지 않는다(시청 신호를 보내지 않는다)
 *  - 위의 "지금 시청하기" 버튼이 눌리도록 터치를 받지 않는다
 */
export default function LiveEntrancePreview({ liveId, src, title }: { liveId: string; src: string; title?: string }) {
  const [visible, setVisible] = useState(true);
  useEffect(() => {
    const sync = () => setVisible(document.visibilityState === "visible");
    sync();
    document.addEventListener("visibilitychange", sync);
    return () => document.removeEventListener("visibilitychange", sync);
  }, []);
  return (
    <div className="absolute inset-0 pointer-events-none" aria-hidden="true" data-testid="live-entrance-preview">
      {visible && (
        <EntryPlayer id={liveId + ":ivs:" + src} preview>
          <IvsPlayer key="live" src={src} muted preview title={title} bufferingIndicator={<span />} />
        </EntryPlayer>
      )}
    </div>
  );
}
