"use client";

import { Icon } from '@/components/shared/Icon';
import { useState } from "react";
import { copyText } from "@/lib/clipboard";
import { useAppDialog } from "@/components/shared/AppDialog";
import { Button } from "@/components/ui/Button";

interface ShopLinkButtonProps {
  slug: string;
  className?: string;
}

export default function ShopLinkButton({ slug, className = "" }: ShopLinkButtonProps) {
  const [copied, setCopied] = useState(false);
  const { appAlert } = useAppDialog();

  const handleCopy = async () => {
    // 렌더 중이 아니라 복사 시점에 주소를 만든다 (서버/클라이언트 렌더 불일치 방지)
    const shopUrl = `${window.location.origin}/shop/${slug}`;
    const ok = await copyText(shopUrl);
    if (ok) {
      setCopied(true);
      setTimeout(() => setCopied(false), 2000);
    } else {
      appAlert({ type: "warning", message: `링크를 복사하지 못했습니다. 아래 주소를 직접 복사해주세요.\n${shopUrl}` });
    }
  };

  const handleVisit = () => {
    window.open(`/shop/${slug}`, "_blank");
  };

  return (
    <div className={`flex gap-2 ${className}`}>
      <Button onClick={handleVisit} icon={<Icon name="ArrowRight" size={14} strokeWidth={1.5} />}>
        샵 바로가기
      </Button>
      <Button
        variant="secondary"
        onClick={handleCopy}
        icon={copied ? <Icon name="Check" size={14} strokeWidth={2} /> : <Icon name="Copy" size={14} strokeWidth={1.5} />}
      >
        {copied ? "복사됨" : "링크 복사"}
      </Button>
    </div>
  );
}
