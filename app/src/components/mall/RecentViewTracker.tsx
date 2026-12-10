"use client";
// 상품 상세를 열면 '최근 본 상품'에 기록한다(이 기기에만 저장)
import { useEffect } from "react";
import { pushRecent } from "@/lib/mall/recentViewed";

export default function RecentViewTracker({ item }: { item: { id: string; name: string; image: string | null; price: number } }) {
  useEffect(() => {
    pushRecent(item);
  }, [item.id]); // eslint-disable-line react-hooks/exhaustive-deps
  return null;
}
