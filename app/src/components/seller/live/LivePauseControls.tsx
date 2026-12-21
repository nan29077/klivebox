"use client";

import { roomFetch } from "@/lib/live/roomClient";
import { useState } from "react";
import { Loader2, Pause, Play } from "lucide-react";
import { buttonClass } from "@/components/ui/Button";
import { useAppDialog } from "@/components/shared/AppDialog";
import { useToast } from "@/components/ui/Toast";

/**
 * 방송 일시정지·재개 버튼(2026-12-16) — 셀러 방송실의 방송 중 카드에서 [라이브 종료] 옆에 둔다.
 * 일시정지는 시청 화면의 영상·소리만 멈추고 휴식 화면을 보여 준다. 채팅·상품 구매·쿠폰은 계속 된다.
 * 실제 송출(OBS·외부 플랫폼)과 녹화는 멈추지 않는다.
 */
export default function LivePauseControls({ liveId, isPaused, isSelfStream, onChanged }: {
  liveId: string;
  isPaused: boolean;
  isSelfStream: boolean;
  onChanged: () => void;
}) {
  const { appConfirm, appAlert } = useAppDialog();
  const toast = useToast();
  const [busy, setBusy] = useState(false);

  const run = async () => {
    if (busy) return;
    const pause = !isPaused;
    if (pause) {
      const ok = await appConfirm({
        title: "방송을 잠시 멈출까요?",
        message:
          "시청 화면의 영상과 소리가 멈추고 \"잠시 쉬어갈게요\" 휴식 화면이 보여요.\n" +
          "채팅·상품 구매·쿠폰은 그대로 쓸 수 있어요.\n\n" +
          "OBS·외부 플랫폼 송출과 녹화는 멈추지 않아요." +
          (isSelfStream ? "\n자체 송출은 송출 중에는 포인트가 계속 차감돼요." : ""),
        type: "confirm",
        confirmText: "일시정지",
      });
      if (!ok) return;
    }
    setBusy(true);
    try {
      const res = await roomFetch("/api/live", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ action: pause ? "pause" : "resume", liveId }),
      });
      const data = await res.json().catch(() => ({}));
      if (!res.ok) {
        appAlert({ message: data.error || "잠시 후 다시 시도해 주세요.", type: "warning" });
      } else {
        toast.success(pause ? "방송을 일시정지했어요." : "방송을 다시 이어요.");
      }
    } catch {
      appAlert({ message: "연결을 확인한 뒤 다시 시도해 주세요.", type: "warning" });
    } finally {
      setBusy(false);
      onChanged();
    }
  };

  return (
    <button
      type="button"
      onClick={run}
      disabled={busy}
      data-testid="live-pause-toggle"
      aria-pressed={isPaused}
      className={buttonClass(isPaused ? "primary" : "secondary", "sm", { className: "h-9 px-3 text-[12px] gap-1" })}
    >
      {busy ? <Loader2 size={12} className="animate-spin" /> : isPaused ? <Play size={12} /> : <Pause size={12} />}
      {isPaused ? "방송 재개" : "일시정지"}
    </button>
  );
}
