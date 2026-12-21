"use client";

import { roomFetch } from "@/lib/live/roomClient";
import { useState } from "react";
import { useRouter } from "next/navigation";
import {Sparkles, Radio} from 'lucide-react';
import { useAppDialog } from "@/components/shared/AppDialog";
import { Switch } from "@/components/ui/Switch";
import { useToast } from "@/components/ui/Toast";

interface ShopFeatureTogglesProps {
  initialFeatures: {
    content: boolean;
    liveCommerce: boolean;
  };
  // 최고관리자 권한설정(Phase1) 전역 토글. OFF인 기능은 셀러 샵기능관리에서도 숨긴다(토글 존중).
  adminFlags?: {
    content: boolean;
    liveCommerce: boolean;
  };
}

export default function ShopFeatureToggles({ initialFeatures, adminFlags }: ShopFeatureTogglesProps) {
  const admin = adminFlags ?? { content: true, liveCommerce: true };
  const [features, setFeatures] = useState(initialFeatures);
  // 저장 중인 기능 키 (그 스위치에만 스피너, 저장 중엔 전체 연타 방지)
  const [savingKey, setSavingKey] = useState<keyof ShopFeatureTogglesProps["initialFeatures"] | null>(null);
  const saving = savingKey !== null;
  const router = useRouter();
  const { appAlert } = useAppDialog();
  const toast = useToast();

  const toggleFeature = async (feature: keyof typeof features) => {
    if (saving) return; // 저장 중 연타로 상태가 꼬이지 않게
    const prevFeatures = features;
    const newFeatures = { ...features, [feature]: !features[feature] };
    setFeatures(newFeatures);
    setSavingKey(feature);
    try {
      const res = await roomFetch("/api/seller/shop-features", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify(newFeatures),
      });
      if (!res.ok) {
        const data = await res.json().catch(() => ({}));
        throw new Error(data.error || "설정을 저장하지 못했습니다. 잠시 후 다시 시도해주세요.");
      }
      toast.success("저장되었습니다");
      router.refresh();
    } catch (e: any) {
      // 실패 시 이전 상태로 되돌림
      setFeatures(prevFeatures);
      appAlert({ type: "error", message: e?.message || "설정을 저장하지 못했습니다. 잠시 후 다시 시도해주세요." });
    } finally {
      setSavingKey(null);
    }
  };

  const featureList = [
    {
      key: "content" as const,
      label: "콘텐츠",
      description: "스타일링, 룩북 콘텐츠 관리",
      icon: Sparkles,
      color: "text-brand-500",
      bgColor: "bg-brand-50",
      activeRing: "ring-brand-200",
    },
    {
      key: "liveCommerce" as const,
      label: "라이브 커머스",
      description: "실시간 라이브 방송으로 판매",
      icon: Radio,
      color: "text-red-500",
      bgColor: "bg-red-50",
      activeRing: "ring-red-200",
    },
  ];

  // 최고관리자가 끈 기능은 셀러 화면에서도 숨긴다(토글 존중)
  const visibleList = featureList.filter((f) => admin[f.key]);
  const hiddenByAdmin = featureList.filter((f) => !admin[f.key]);

  // Determine active combination for display
  const activeFeatures = visibleList.filter(f => features[f.key]);
  const activeCount = activeFeatures.length;

  return (
    <div className="bg-white rounded-xl border border-gray-100 p-5 space-y-4">
      <div>
        <h3 className="text-sm font-bold text-gray-900">샵 기능 관리</h3>
        <p className="text-[11px] text-gray-400 mt-0.5">
          켠 기능만 샵에 표시됩니다
        </p>
      </div>

      <div className="space-y-2">
        {visibleList.map((feature) => {
          const isActive = features[feature.key];
          const FeatureIcon = feature.icon;
          // 행 전체가 label 이라 어디를 눌러도 스위치가 눌린다 (공용 Switch 사용)
          return (
            <label
              key={feature.key}
              className={`w-full flex items-center gap-3 p-3 rounded-xl border transition-all text-left cursor-pointer ${
                isActive
                  ? `border-gray-200 bg-white ring-1 ${feature.activeRing}`
                  : "border-gray-100 bg-gray-50/50"
              }`}
            >
              <div className={`w-9 h-9 rounded-lg ${isActive ? feature.bgColor : "bg-gray-100"} flex items-center justify-center flex-shrink-0`}>
                <FeatureIcon size={16} className={isActive ? feature.color : "text-gray-400"} />
              </div>
              <div className="flex-1 min-w-0">
                <p className={`text-[13px] font-medium ${isActive ? "text-gray-900" : "text-gray-500"}`}>
                  {feature.label}
                </p>
                <p className="text-[10px] text-gray-400">{feature.description}</p>
                {feature.key === "liveCommerce" && (
                  <p className="text-[10px] text-blue-500 mt-0.5">
                    이 스위치를 켜야 현재 라이브 중인 상품이 라이브 셀러샵에 표시됩니다.
                  </p>
                )}
              </div>
              <Switch
                checked={isActive}
                onChange={() => toggleFeature(feature.key)}
                label={`${feature.label} 기능 사용`}
                loading={savingKey === feature.key}
                disabled={saving && savingKey !== feature.key}
                className="flex-shrink-0"
              />
            </label>
          );
        })}
      </div>

      {/* 관리자가 끈 기능 안내 */}
      {hiddenByAdmin.length > 0 && (
        <p className="text-[10px] text-gray-400 bg-gray-50 rounded-lg px-3 py-2">
          {hiddenByAdmin.map((f) => f.label).join(", ")} 기능은 현재 운영 정책으로 비활성화되어 있어 샵에 표시되지 않습니다.
        </p>
      )}

      {/* Active Features Summary */}
      {activeCount > 0 && (
        <div className="bg-gray-50 rounded-lg p-3">
              <p className="text-[11px] text-gray-500 font-medium">
            활성 기능: {activeFeatures.map((f) => f.label).join(", ")}
          </p>
        </div>
      )}
    </div>
  );
}
