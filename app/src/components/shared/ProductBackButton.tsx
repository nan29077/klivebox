"use client";

import { Icon } from '@/components/shared/Icon';
import { useRouter } from "next/navigation";
import { goBack } from "@/components/shared/BackLink";
import {} from "lucide-react";

interface Props {
  shopSlug?: string | null;
}

export default function ProductBackButton({ shopSlug }: Props) {
  const router = useRouter();

  // 바로 직전 페이지로. 이전 기록이 없을 때만 셀러샵(또는 홈)으로 (2026-11-24)
  const handleBack = () => goBack(router, shopSlug ? `/shop/${shopSlug}` : "/");

  return (
    <button
      onClick={handleBack}
      className="text-gray-900 hover:opacity-60 transition-opacity"
      aria-label="뒤로가기"
    >
      <Icon name="ArrowRight" size={22} strokeWidth={1.5} className="rotate-180" />
    </button>
  );
}
