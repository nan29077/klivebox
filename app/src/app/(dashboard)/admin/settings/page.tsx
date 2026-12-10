import { redirect } from "next/navigation";
import { auth } from "@/lib/auth";
import {
  getFeatureFlags, getSettlementBusinessDays, getMiddleSettleDays, getBrandSettleDays,
  getRegisterFieldSettings,
  DEFAULT_SETTLEMENT_BUSINESS_DAYS,
} from "@/lib/settings";
import FeatureSettingsForm from "@/components/admin/FeatureSettingsForm";
import PlatformFeeSettingsForm from "@/components/admin/PlatformFeeSettingsForm";
import ForeignPayRateForm from "@/components/admin/ForeignPayRateForm";
import { aronConfig, getAronRates } from "@/lib/aron";
import RegisterFieldSettingsForm from "@/components/admin/RegisterFieldSettingsForm";
import SettingsTabs from "@/components/admin/SettingsTabs";
import AiKeySettingsForm from "@/components/admin/AiKeySettingsForm";
import OtpQrReveal from "@/components/admin/OtpQrReveal";
import { getOpenAiSettingsMasked } from "@/lib/openaiSettings";
import { getPlatformFees } from "@/lib/settlement";

export const dynamic = "force-dynamic";

export default async function AdminSettingsPage() {
  const session = await auth();
  if (!session?.user) redirect("/auth/login");
  if (session.user.role !== "SUPER_ADMIN") redirect("/");

  const [flags, settlementBusinessDays, middleSettleDays, brandSettleDays, fees, registerFields, aiSettings, aronRates] = await Promise.all([
    getFeatureFlags(),
    getSettlementBusinessDays(),
    getMiddleSettleDays(),
    getBrandSettleDays(),
    getPlatformFees(),
    getRegisterFieldSettings(),
    getOpenAiSettingsMasked(),
    getAronRates(),
  ]);
  // 서버 .env 에 키와 해당 통화 SID 가 들어 있는 통화
  const aronConfigured = aronConfig.secretKey ? aronConfig.currenciesWithSid : [];

  return (
    <div className="animate-fade-in">
      <div className="mb-5">
        <h1 className="text-lg font-bold text-gray-900">권한 설정</h1>
        <p className="text-xs text-gray-400 mt-0.5">주요 기능을 켜고 끄거나 정산일·AI 키를 설정합니다. (최고관리자 전용)</p>
      </div>
      <SettingsTabs
        feeForm={
          <>
            <PlatformFeeSettingsForm initialFees={fees} />
            <ForeignPayRateForm initialRates={aronRates} configured={aronConfigured} />
          </>
        }
        featureForm={
          <FeatureSettingsForm
            initialFlags={flags}
            initialSettlementDays={settlementBusinessDays}
            initialMiddleSettleDays={middleSettleDays}
            initialBrandSettleDays={brandSettleDays}
            defaultSettlementDays={DEFAULT_SETTLEMENT_BUSINESS_DAYS}
          />
        }
        registerForm={<RegisterFieldSettingsForm initialFields={registerFields} />}
        aiForm={<AiKeySettingsForm initial={aiSettings} />}
        securityForm={<OtpQrReveal />}
      />
    </div>
  );
}
