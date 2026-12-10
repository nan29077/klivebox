"use client";

import { useState } from "react";
import { useRouter } from "next/navigation";
import { Check, X } from 'lucide-react';
import { useAppDialog } from "@/components/shared/AppDialog";
import { Button } from "@/components/ui/Button";
import { StatusBadge } from "@/components/ui/StatusBadge";
import { useToast } from "@/components/ui/Toast";
import { getApprovalStatus } from "@/lib/statusLabels";

interface ChannelVerificationActionsProps {
  verificationId: string;
}

// 셀러(팬 관리·SNS구독 승인)와 관리자(채널 인증 관리) 화면에서 함께 쓴다.
// PATCH /api/channel-verification 은 { verificationId, action } 만 받는다(반려 사유 필드 없음).
// 화면 문구는 "반려"로 통일 (API action 값 "reject" 는 그대로).
export default function ChannelVerificationActions({ verificationId }: ChannelVerificationActionsProps) {
  const { appAlert, appConfirm } = useAppDialog();
  const router = useRouter();
  const [loading, setLoading] = useState(false);
  const toast = useToast();
  // 처리 결과 — 목록이 새로 불러와지기 전까지 이 자리에 결과 배지를 보여준다
  const [done, setDone] = useState<"APPROVED" | "REJECTED" | null>(null);

  const handleAction = async (action: "approve" | "reject") => {
    if (action === "reject") {
      const ok = await appConfirm({
        title: "인증 요청을 반려할까요?",
        message: "반려하면 이 구매자의 Pick(팔로우)도 함께 해제되고, 구매자에게 알림이 갑니다. 구매자는 다시 인증을 요청할 수 있어요.",
        type: "warning",
        confirmText: "반려",
        cancelText: "취소",
      });
      if (!ok) return;
    }
    setLoading(true);
    try {
      const res = await fetch("/api/channel-verification", {
        method: "PATCH",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ verificationId, action }),
      });
      if (!res.ok) {
        const data = await res.json().catch(() => ({}));
        await appAlert(data.error || "처리에 실패했습니다. 잠시 후 다시 시도해 주세요.");
        return;
      }
      setDone(action === "approve" ? "APPROVED" : "REJECTED");
      toast.success(action === "approve" ? "승인되었습니다" : "반려되었습니다");
      // 서버 컴포넌트 목록·KPI 를 다시 불러온다 (전체 새로고침 대신)
      router.refresh();
    } catch {
      appAlert("처리에 실패했습니다. 인터넷 연결을 확인해 주세요.");
    } finally {
      setLoading(false);
    }
  };

  if (done) return <StatusBadge {...getApprovalStatus(done)} />;

  return (
    <div className="flex items-center gap-1 flex-shrink-0">
      <Button
        size="sm"
        onClick={() => handleAction("approve")}
        disabled={loading}
        icon={<Check size={14} />}
      >
        승인
      </Button>
      <Button
        variant="danger"
        size="sm"
        onClick={() => handleAction("reject")}
        disabled={loading}
        icon={<X size={14} />}
      >
        반려
      </Button>
    </div>
  );
}
