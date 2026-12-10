// 외부 연동 준비 상태 확인 (2026-11-27) — 최고관리자 '연동 상태' 화면용(무거운 모듈은 여기서만 불러온다)
import { isIvsConfigured } from "@/lib/ivs";
import { isAligoConfigured } from "@/lib/aligo";
import { isMoProviderConfigured } from "@/lib/moProvider";
import { youtubeApiKey } from "@/lib/youtube/quota";
import { getCooconConfig } from "@/lib/cooconpg";
import { getOpenAiConfig } from "@/lib/openaiSettings";
import { naverShopConfig } from "@/lib/mall/marketPrice";
import { uploadMode } from "@/lib/shortform/config";
import { INTEGRATIONS, type IntegrationKey } from "@/lib/integrations";
import { ongiCallbackGuardReady } from "@/lib/ongi";

const env = (k: string) => (process.env[k] || "").trim();

export async function integrationReady(key: IntegrationKey): Promise<boolean> {
  try {
    switch (key) {
      case "youtube":
        return !!youtubeApiKey();
      case "youtubeLogin":
        return !!(env("GOOGLE_CLIENT_ID") && env("GOOGLE_CLIENT_SECRET"));
      case "facebookLogin":
        return !!(env("FACEBOOK_APP_ID") && env("FACEBOOK_APP_SECRET"));
      case "ivs":
        return isIvsConfigured();
      case "alimtalk":
        return isAligoConfigured();
      case "mt":
        return isMoProviderConfigured();
      case "cardPay":
        return !!(env("SMARTROPAY_MID") && env("SMARTROPAY_MERCHANT_KEY"));
      case "seedpay":
        return !!(env("SEEDPAY_MID") && env("SEEDPAY_MERCHANT_KEY"));
      case "ongi":
        return !!env("ONGI_QR_CODE") && ongiCallbackGuardReady();
      case "payout": {
        const c = await getCooconConfig();
        return !!(c.secrKey && c.trtInstCd && c.wdrwAcctNo);
      }
      case "storage":
        return !!env("AWS_S3_BUCKET");
      case "shortform":
        return uploadMode() !== "none";
      case "openai":
        return !!(await getOpenAiConfig()).apiKey;
      case "naverShop": {
        const n = await naverShopConfig();
        return !!(n.clientId && n.clientSecret);
      }
    }
  } catch {
    return false;
  }
  return false;
}

export async function integrationStatusList() {
  return Promise.all(INTEGRATIONS.map(async (m) => ({ ...m, ready: await integrationReady(m.key) })));
}

