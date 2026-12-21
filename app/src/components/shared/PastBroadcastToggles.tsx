"use client";

import { roomFetch } from "@/lib/live/roomClient";
import { Icon } from '@/components/shared/Icon';
import { useState } from "react";
import { useRouter } from "next/navigation";
import { NO_IMAGE } from "@/lib/defaults";
import SafeImage from "@/components/shared/SafeImage";
import { Switch } from "@/components/ui/Switch";
import { EmptyState } from "@/components/ui/States";
import { useToast } from "@/components/ui/Toast";
import { fmtDate } from "@/lib/format";

export interface PastBroadcastItem {
  id: string;
  title: string;
  thumbnail: string | null;
  endedAt: string | null;
  startedAt: string | null;
  productCount: number;
  peakViewerCount: number;
  showPastInShop: boolean;
}

function formatDate(d: string | null): string {
  return fmtDate(d, "방송일 미정");
}

// 셀러 "샵 기능 관리"의 지난 방송 상품 노출 스위치.
// 켜면 셀러샵 "지난 방송 상품" 영역에 노출, 끄면 숨김.
export default function PastBroadcastToggles({ initialItems }: { initialItems: PastBroadcastItem[] }) {
  const [items, setItems] = useState(initialItems);
  const [savingId, setSavingId] = useState<string | null>(null);
  const router = useRouter();
  const toast = useToast();

  const toggle = async (id: string) => {
    const target = items.find((i) => i.id === id);
    if (!target) return;
    const next = !target.showPastInShop;
    setItems((prev) => prev.map((i) => (i.id === id ? { ...i, showPastInShop: next } : i)));
    setSavingId(id);
    try {
      const res = await roomFetch("/api/live", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ action: "toggle_past_in_shop", liveId: id, show: next }),
      });
      if (!res.ok) {
        const d = await res.json().catch(() => ({}));
        throw new Error(d.error || "");
      }
      toast.success("저장되었습니다");
      router.refresh();
    } catch (e: any) {
      // 롤백 + 실패 안내 (이전에는 말없이 되돌아가 셀러가 실패를 알 수 없었음)
      setItems((prev) => prev.map((i) => (i.id === id ? { ...i, showPastInShop: !next } : i)));
      toast.error(e?.message || "저장하지 못했어요. 잠시 후 다시 시도해 주세요.");
    } finally {
      setSavingId(null);
    }
  };

  return (
    <div className="bg-white rounded-xl border border-gray-100 p-5 space-y-4">
      <div>
        <h3 className="text-sm font-bold text-gray-900">지난 방송 상품 노출</h3>
        <p className="text-[11px] text-gray-400 mt-0.5">
          켠 방송만 라이브 셀러샵 &quot;지난 방송 상품&quot; 영역에 표시됩니다
        </p>
      </div>

      {items.length === 0 ? (
        <EmptyState compact card={false} className="bg-gray-50 rounded-xl" icon={<Icon name="Live" size={24} strokeWidth={1.5} />} title="종료된 라이브 방송이 아직 없어요" />
      ) : (
        <div className="space-y-2">
          {items.map((item) => (
            <div
              key={item.id}
              className={`flex items-center gap-3 p-3 rounded-xl border transition-all ${
                item.showPastInShop ? "border-gray-200 bg-white ring-1 ring-brand-100" : "border-gray-100 bg-gray-50/50"
              }`}
            >
              <div className="w-12 h-12 rounded-lg overflow-hidden bg-gray-100 flex-shrink-0">
                <SafeImage src={item.thumbnail} placeholder={NO_IMAGE} alt={item.title} width={48} height={48} fallbackText={item.title} className="w-full h-full object-cover" />
              </div>
              <div className="flex-1 min-w-0">
                <p className={`text-[13px] font-medium truncate ${item.showPastInShop ? "text-gray-900" : "text-gray-500"}`}>
                  {item.title}
                </p>
                <div className="flex items-center gap-2 mt-0.5">
                  <span className="text-[10px] text-gray-400 flex items-center gap-0.5">
                    <Icon name="Calendar" size={10} /> {formatDate(item.endedAt || item.startedAt)}
                  </span>
                </div>
                <div className="flex items-center gap-2 mt-0.5">
                  <span className="text-[10px] text-gray-400 flex items-center gap-0.5">
                    <Icon name="Video" size={10} /> 상품 {item.productCount}개
                  </span>
                  <span className="text-[10px] text-gray-300 flex items-center gap-0.5">
                    <Icon name="Eye" size={10} /> {item.peakViewerCount.toLocaleString()}명
                  </span>
                </div>
              </div>
              <Switch
                checked={item.showPastInShop}
                onChange={() => toggle(item.id)}
                loading={savingId === item.id}
                label={`${item.title} 셀러샵 노출`}
                className="flex-shrink-0"
              />
            </div>
          ))}
        </div>
      )}
    </div>
  );
}
