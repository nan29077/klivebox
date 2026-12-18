"use client";

import { Icon } from '@/components/shared/Icon';
import { useState } from "react";
import { useRouter } from "next/navigation";
import {Save, Loader2, ToggleLeft, ShoppingBag, Radio, Users, Sparkles, Wand2} from 'lucide-react';
import { FEATURE_META, FEATURE_GROUPS, type FeatureFlags, type FeatureGroupKey } from "@/lib/featureFlags";
import { useAppDialog } from "@/components/shared/AppDialog";
import SavedPopup from "@/components/shared/SavedPopup";

import { seasons } from "@/lib/season";
import SeasonPicker from "./SeasonPicker";

const featureTabs = FEATURE_GROUPS.filter(g => g.key === "theme" || FEATURE_META.some(f => f.group === g.key));

const GROUP_ICONS: Record<FeatureGroupKey, typeof ShoppingBag> = {
  transaction: ShoppingBag,
  content: Radio,
  member: Users,
  appearance: Sparkles,
  theme: Wand2,
};

export default function FeatureSettingsForm({
  initialFlags,
  initialSettlementDays,
  initialMiddleSettleDays = 5,
  initialBrandSettleDays = 5,
  defaultSettlementDays,
}: {
  initialFlags: FeatureFlags;
  initialSettlementDays: number;
  initialMiddleSettleDays?: number;
  initialBrandSettleDays?: number;
  defaultSettlementDays: number;
}) {
  const router = useRouter();
  const { appAlert } = useAppDialog();
  const [flags, setFlags] = useState<FeatureFlags>(initialFlags);
  const [savedFlags, setSavedFlags] = useState(initialFlags);
  const [days, setDays] = useState({
    settlementBusinessDays: String(initialSettlementDays),
    middleSettleDays: String(initialMiddleSettleDays),
    brandSettleDays: String(initialBrandSettleDays),
  });
  const [savedDays, setSavedDays] = useState(days);
  const [saving, setSaving] = useState<"features" | "days" | null>(null);
  const [featureTab, setFeatureTab] = useState<FeatureGroupKey>("transaction");
  const [notice, setNotice] = useState("");

  const changedFlags = Object.fromEntries(Object.entries(flags).filter(([key, value]) =>
    value !== savedFlags[key as keyof FeatureFlags]));
  const changedDays = Object.fromEntries(Object.entries(days).filter(([key, value]) =>
    Number(value) !== Number(savedDays[key as keyof typeof days])));
  const validDays = Object.values(days).every(d => /^\d+$/.test(d) && Number(d) <= 60);
  const toggle = (key: keyof FeatureFlags) => {
    setFlags((prev) => ({ ...prev, [key]: !prev[key] }));
  };

  const handleSave = async (section: "features" | "days") => {
    if (saving) return;
    const isDays = section === "days";
    if (isDays && !validDays) return;
    setSaving(section);
    setNotice("");
    try {
      const res = await fetch("/api/admin/settings", {
        method: "PUT",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify(isDays ? changedDays : { flags: changedFlags }),
      });
      if (!res.ok) {
        const d = await res.json().catch(() => ({}));
        await appAlert(d.error || "저장에 실패했습니다");
        return;
      }
      const data = await res.json();
      if (isDays) {
        const confirmed = {
          settlementBusinessDays: String(data.settlementBusinessDays),
          middleSettleDays: String(data.middleSettleDays),
          brandSettleDays: String(data.brandSettleDays),
        };
        setDays(confirmed);
        setSavedDays(confirmed);
        setNotice("정산 주기를 저장했어요");
      } else {
        setFlags(data.flags);
        setSavedFlags(data.flags);
        setNotice("기능 설정을 저장했어요");
        router.refresh();
      }
    } catch {
      await appAlert("저장 중 오류가 발생했습니다");
    } finally {
      setSaving(null);
    }
  };

  return (
    <div className="space-y-5">
      <SavedPopup show={!!notice} message={notice} onClose={() => setNotice("")} />
      {/* 기능 토글 — 성격별 그룹 (탭) */}
      <section className="bg-white rounded-xl border border-gray-100 p-4">
        <div className="flex items-center gap-2 mb-1">
          <ToggleLeft size={16} className="text-gray-700" />
          <h2 className="text-sm font-bold text-gray-900">기능 설정</h2>
        </div>
        <p className="text-[11px] text-gray-400 mb-3">테마는 선택 즉시 적용됩니다. 그 외 기능은 변경 후 저장해 주세요.</p>

        {/* 그룹 탭 바 */}
        <div className="grid grid-cols-2 gap-1.5 mb-1 sm:flex sm:flex-wrap sm:items-center">
          {featureTabs.map((g) => {
            const GroupIcon = GROUP_ICONS[g.key];
            const active = featureTab === g.key;
            const count = g.key === "theme" ? seasons.length : FEATURE_META.filter((f) => f.group === g.key).length;
            return (
              <button
                key={g.key}
                type="button"
                aria-pressed={active}
                onClick={() => setFeatureTab(g.key)}
                className={`inline-flex min-w-0 items-center justify-center gap-1 px-2 py-2 rounded-full text-[12px] font-semibold border transition-colors sm:justify-start sm:gap-1.5 sm:px-3 sm:py-1.5 sm:whitespace-nowrap ${
                  active
                    ? "bg-brand-50 border-brand-200 text-brand-700"
                    : "bg-white border-gray-200 text-gray-400 hover:text-gray-600 hover:border-gray-300"
                }`}
              >
                <GroupIcon size={13} strokeWidth={active ? 2 : 1.75} className="hidden flex-none sm:block" />
                <span className="min-w-0 break-keep [overflow-wrap:anywhere]">{g.label}</span>
                <span className={`flex-none text-[11px] font-medium ${active ? "text-brand-400" : "text-gray-300"}`}>{count}</span>
              </button>
            );
          })}
        </div>

        {/* 선택된 그룹 설명 */}
        {(() => {
          const g = featureTabs.find((t) => t.key === featureTab);
          return g ? <p className="text-[11px] text-gray-400 mb-2 mt-2">{g.desc}</p> : null;
        })()}

        <SeasonPicker active={featureTab === "theme"} setNotice={setNotice} />
        {featureTab !== "theme" && (
        <div className="divide-y divide-gray-100">
          {FEATURE_META.filter((f) => f.group === featureTab).map((f) => (
            <div key={f.key} className="py-3.5">
              <div className="flex items-start justify-between gap-4">
                <p className="text-sm font-medium text-gray-900">{f.label}</p>
                <button
                  type="button"
                  role="switch"
                  aria-label={f.label}
                  disabled={saving === "features"}
                  aria-checked={flags[f.key]}
                  onClick={() => toggle(f.key)}
                  className={`relative inline-flex h-6 w-11 flex-shrink-0 items-center rounded-full transition-colors ${
                    flags[f.key] ? "bg-brand-500" : "bg-gray-200"
                  }`}
                >
                  <span
                    className={`inline-block h-5 w-5 transform rounded-full bg-white shadow transition-transform ${
                      flags[f.key] ? "translate-x-5" : "translate-x-0.5"
                    }`}
                  />
                </button>
              </div>
              {/* 상세 안내 (회색 소형 텍스트) */}
              <p className="text-xs text-gray-500 mt-1.5 leading-relaxed pr-14">{f.detail}</p>
            </div>
          ))}
          <div className="pt-3">
            <button type="button" disabled={!!saving || !Object.keys(changedFlags).length}
              onClick={() => handleSave("features")}
              className="inline-flex items-center gap-2 rounded-lg bg-brand-600 px-4 py-2 text-sm font-semibold text-white disabled:opacity-40">
              {saving === "features" ? <Loader2 size={16} className="animate-spin" /> : <Save size={16} />}
              기능 설정 저장
            </button>
          </div>
        </div>
        )}
      </section>

      {/* 정산일 설정 — 역할별 정산 주기 */}
      <section className="bg-white rounded-xl border border-gray-100 p-4">
        <div className="flex items-center gap-2 mb-3">
          <Icon name="Calendar" size={16} className="text-gray-700" />
          <h2 className="text-sm font-bold text-gray-900">정산 주기 설정 (영업일 기준)</h2>
        </div>
        <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
          {([
            { label: "라이브 셀러 정산 주기", key: "settlementBusinessDays" },
            { label: "파트너 정산 주기", key: "middleSettleDays" },
            { label: "브랜드사 정산 주기", key: "brandSettleDays" },
          ] as const).map((f) => (
            <div key={f.label} className="rounded-lg border border-gray-100 p-3">
              <label className="block text-[11px] font-medium text-gray-600 mb-1.5">{f.label}</label>
              <div className="flex items-center gap-1.5">
                <span className="text-[11px] text-gray-400">판매완료 후</span>
                <input
                  type="number"
                  min={0}
                  max={60}
                  aria-label={f.label}
                  disabled={saving === "days"}
                  value={days[f.key]}
                  onChange={(e) => setDays({ ...days, [f.key]: e.target.value })}
                  className="w-14 text-center border border-gray-200 rounded-lg px-2 py-1.5 text-sm focus:outline-none focus:ring-2 focus:ring-brand-400/30"
                />
                <span className="text-[11px] text-gray-400">일 후</span>
              </div>
            </div>
          ))}
        </div>
        <p className="text-[11px] text-gray-400 mt-2.5">기본값 각 {defaultSettlementDays}일. 영업일 기준 N일 후 정산 예정일이 산정됩니다.</p>
        {!validDays && <p role="alert" className="mt-1 text-xs text-red-600">정산 주기는 0~60 사이의 정수로 입력해 주세요.</p>}
        <button type="button" onClick={() => handleSave("days")}
          disabled={!!saving || !validDays || !Object.keys(changedDays).length}
          className="mt-3 inline-flex items-center gap-2 rounded-lg bg-brand-600 px-4 py-2 text-sm font-semibold text-white disabled:opacity-40">
          {saving === "days" ? <Loader2 size={16} className="animate-spin" /> : <Save size={16} />}
          정산 주기 저장
        </button>
      </section>
    </div>
  );
}
