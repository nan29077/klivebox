"use client";

import { useState } from "react";
import { Icon } from "@/components/shared/Icon";
import { useAppDialog } from "@/components/shared/AppDialog";

// 셀러 자체 송출(IVS) 플랜 ON/OFF — 최고관리자 셀러 목록용
export default function SelfStreamToggleButton({ sellerId, initialEnabled }: { sellerId: string; initialEnabled: boolean }) {
  const { appAlert, appConfirm } = useAppDialog();
  const [enabled, setEnabled] = useState(initialEnabled);
  const [loading, setLoading] = useState(false);

  const handleToggle = async () => {
    const next = !enabled;
    const ok = await appConfirm({
      title: next ? "자체 송출 플랜을 켤까요?" : "자체 송출 플랜을 끌까요?",
      message: next
        ? "이 셀러에게 K LIVE BOX 자체 송출(Amazon IVS) 채널을 준비합니다. 스트림 키는 포인트 잔액이 있을 때 발급되고, 송출·시청 사용량만큼 포인트가 차감됩니다."
        : "스트림 키를 삭제해 더 이상 자체 송출을 할 수 없게 됩니다. 진행 중인 송출은 끊깁니다.",
      type: next ? "confirm" : "warning",
      confirmText: next ? "켜기" : "끄기",
    });
    if (!ok) return;
    setLoading(true);
    try {
      const res = await fetch("/api/admin/sellers/self-stream", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ sellerId, enabled: next }),
      });
      const data = await res.json().catch(() => ({}));
      if (res.ok) {
        setEnabled(Boolean(data.selfStreamEnabled));
        if (data.channelError) appAlert({ message: `플랜이 ${next ? "켜졌" : "꺼졌"}습니다.\n${data.channelError}`, type: "warning" });
      } else {
        appAlert({ message: data?.error || "처리에 실패했습니다.", type: "warning" });
      }
    } finally {
      setLoading(false);
    }
  };

  return (
    <button
      onClick={handleToggle}
      disabled={loading}
      className={`flex items-center gap-1 text-[10px] font-medium px-2.5 py-1.5 rounded-full transition-all ${
        enabled ? "bg-brand-500 text-white shadow-sm tone-on" : "bg-gray-100 text-gray-500 hover:bg-gray-200"
      } ${loading ? "opacity-50 cursor-wait" : ""}`}
      title={enabled ? "자체 송출 플랜 끄기" : "자체 송출 플랜 켜기 (유료)"}
    >
      <Icon name="Broadcast_icon" size={12} />
      {enabled ? "자체송출 ON" : "자체송출 OFF"}
    </button>
  );
}
