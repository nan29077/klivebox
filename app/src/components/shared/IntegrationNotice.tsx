"use client";
// '연동 준비 중' 안내 카드 (2026-11-27) — 키·연동이 없을 때 에러 대신 보여 준다.
// API 가 { code: "INTEGRATION_NOT_READY", error, settingsHref? } 를 주면 그대로 그린다(설정 주소는 최고관리자에게만 온다).
import Link from "next/link";
import { PlugZap } from "lucide-react";

export type IntegrationNotReadyBody = { code?: string; error?: string; serviceName?: string; settingsHref?: string; settingsLabel?: string };
export const isIntegrationNotReady = (j: unknown): j is IntegrationNotReadyBody =>
  !!j && typeof j === "object" && (j as IntegrationNotReadyBody).code === "INTEGRATION_NOT_READY";

export default function IntegrationNotice({
  message,
  title = "연결 준비 중이에요",
  settingsHref,
  settingsLabel,
  compact = false,
  className = "",
}: {
  message: string;
  title?: string;
  settingsHref?: string;
  settingsLabel?: string;
  compact?: boolean;
  className?: string;
}) {
  return (
    <div className={`flex items-start gap-2.5 rounded-xl border border-brand-100 bg-brand-50/70 ${compact ? "p-2.5" : "p-3.5"} ${className}`} data-testid="integration-notice" role="status">
      <span className="mt-0.5 flex h-6 w-6 flex-shrink-0 items-center justify-center rounded-lg bg-white text-brand-600">
        <PlugZap size={14} />
      </span>
      <div className="min-w-0 text-[12px] leading-relaxed text-brand-800">
        {!compact && <p className="font-bold text-brand-900">{title}</p>}
        <p>{message}</p>
        {settingsHref && (
          <Link href={settingsHref} className="mt-1.5 inline-flex items-center rounded-lg bg-brand-600 px-3 py-1.5 text-[11px] font-semibold text-white hover:bg-brand-700" data-testid="integration-settings-link">
            {settingsLabel || "설정하러 가기"} →
          </Link>
        )}
      </div>
    </div>
  );
}
