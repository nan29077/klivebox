"use client";

import React from "react";
import { SessionProvider } from "next-auth/react";
import { AppDialogProvider } from "@/components/shared/AppDialog";
import { ToastProvider } from "@/components/ui/Toast";
import { FeatureFlagsProvider } from "@/components/shared/FeatureFlagsProvider";
import { FEATURE_DEFAULTS, type FeatureFlags } from "@/lib/featureFlags";
import BuyerSellerGate from "@/components/buyer/BuyerSellerGate";

export default function Providers({
  children,
  flags = FEATURE_DEFAULTS,
}: {
  children: React.ReactNode;
  flags?: FeatureFlags;
}) {
  return (
    <SessionProvider>
      <FeatureFlagsProvider flags={flags}>
        <AppDialogProvider>
          <ToastProvider>
            {/* 2026-11-28 메인 셀러 없는 구매 회원 → 셀러 선택 가입 단계 */}
            <BuyerSellerGate />
            {children}
          </ToastProvider>
        </AppDialogProvider>
      </FeatureFlagsProvider>
    </SessionProvider>
  );
}
