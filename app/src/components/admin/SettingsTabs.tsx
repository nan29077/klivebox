"use client";

import { useEffect, useState } from "react";
import { Percent, SlidersHorizontal, ClipboardList, Sparkles, ShieldCheck } from "lucide-react";

type TabKey = "fee" | "feature" | "register" | "ai" | "security";

const TABS: { key: TabKey; label: string; icon: typeof Percent }[] = [
  { key: "fee", label: "플랫폼 수수료", icon: Percent },
  { key: "feature", label: "기능·정산 설정", icon: SlidersHorizontal },
  { key: "register", label: "회원가입 항목", icon: ClipboardList },
  { key: "ai", label: "AI 설정", icon: Sparkles },
  { key: "security", label: "보안 (OTP)", icon: ShieldCheck },
];

export default function SettingsTabs({
  feeForm,
  featureForm,
  registerForm,
  aiForm,
  securityForm,
}: {
  feeForm: React.ReactNode;
  featureForm: React.ReactNode;
  registerForm: React.ReactNode;
  aiForm: React.ReactNode;
  securityForm: React.ReactNode;
}) {
  // ?tab=ai 처럼 주소로 바로 열 수 있다(2026-11-27 연동 안내의 [설정하기] 링크용)
  const [tab, setTab] = useState<TabKey>("fee");
  useEffect(() => {
    const t = new URLSearchParams(window.location.search).get("tab") as TabKey | null;
    if (t && TABS.some((x) => x.key === t)) setTab(t);
  }, []);

  return (
    <div>
      {/* 탭 바 (border-b 방식 — 대시보드 톤) */}
      <div className="flex items-center gap-1 border-b border-gray-200 mb-5 overflow-x-auto scrollbar-hide">
        {TABS.map((t) => {
          const Icon = t.icon;
          const active = tab === t.key;
          return (
            <button
              key={t.key}
              type="button"
              onClick={() => setTab(t.key)}
              className={`inline-flex flex-none whitespace-nowrap items-center gap-1.5 px-4 py-2.5 text-[13px] font-semibold border-b-2 -mb-px transition-colors ${
                active
                  ? "border-brand-500 text-brand-700"
                  : "border-transparent text-gray-400 hover:text-gray-600"
              }`}
            >
              <Icon size={15} strokeWidth={active ? 2 : 1.75} />
              {t.label}
            </button>
          );
        })}
      </div>

      {/* 선택된 탭 콘텐츠 */}
      <div>{tab === "fee" ? feeForm : tab === "feature" ? featureForm : tab === "register" ? registerForm : tab === "ai" ? aiForm : securityForm}</div>
    </div>
  );
}
