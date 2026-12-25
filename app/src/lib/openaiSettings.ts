// OpenAI(GPT) API 키 설정 — 최고관리자 권한 설정에서 등록하고, 이후 AI 기능은 여기서 키를 읽어 쓴다.
// - 키는 Setting 테이블에 AES-256-GCM 으로 암호화해 저장 (키 = sha256(AUTH_SECRET), OTP 시크릿과 같은 방식)
// - DB 에 등록된 키가 없으면 환경변수 OPENAI_API_KEY 로 폴백
// 이 모듈은 prisma 를 import 하므로 서버 컴포넌트 / route handler 에서만 사용하세요.

import { getSettingsMap, setSettings } from "@/lib/settings";
import { encryptSecret, decryptSecret } from "@/lib/totp";
import { prisma } from "@/lib/prisma";

export const OPENAI_API_KEY_SETTING = "ai.openaiApiKey"; // 암호화된 키
export const OPENAI_MODEL_SETTING = "ai.openaiModel";
export const OPENAI_KEY_UPDATED_AT_SETTING = "ai.openaiApiKeyUpdatedAt";

export const DEFAULT_OPENAI_MODEL = "gpt-4o-mini";
// 관리자 화면 추천 목록 (직접 입력도 허용)
export const OPENAI_MODEL_SUGGESTIONS = ["gpt-4o-mini", "gpt-4o", "gpt-4.1-mini", "gpt-4.1", "gpt-5-mini", "gpt-5"];

export interface OpenAiConfig {
  /** 복호화된 실제 키 (없으면 null) */
  apiKey: string | null;
  model: string;
  /** DB 등록 키인지(true) 환경변수 폴백인지(false) */
  fromDb: boolean;
  updatedAt: string | null;
}

export function maskApiKey(key: string | null | undefined): string {
  if (!key) return "";
  if (key.length <= 8) return "****";
  return `${key.slice(0, 7)}${"*".repeat(Math.min(20, key.length - 11))}${key.slice(-4)}`;
}

export function isPlausibleOpenAiKey(key: string): boolean {
  // sk-..., sk-proj-..., sk-svcacct-... 등. 공백 없이 20자 이상
  return /^sk-[A-Za-z0-9_\-]{20,}$/.test(key);
}

/** AI 기능에서 호출: 사용할 키와 모델. 키가 없으면 apiKey=null */
export async function getOpenAiConfig(): Promise<OpenAiConfig> {
  return openAiConfigFromSettings(await getSettingsMap());
}

export function openAiConfigFromSettings(map: Record<string,string>): OpenAiConfig {
  const stored = map[OPENAI_API_KEY_SETTING];
  const model = (map[OPENAI_MODEL_SETTING] || "").trim() || DEFAULT_OPENAI_MODEL;
  const updatedAt = map[OPENAI_KEY_UPDATED_AT_SETTING] || null;

  if (stored) {
    const key = decryptSecret(stored);
    if (key) return { apiKey: key, model, fromDb: true, updatedAt };
    console.error("[openai] 저장된 API 키 복호화 실패 — AUTH_SECRET 이 바뀌었으면 키를 다시 등록해야 합니다.");
  }
  const envKey = (process.env.OPENAI_API_KEY || "").trim();
  return { apiKey: envKey || null, model, fromDb: false, updatedAt: null };
}

/** 관리자 화면용: 키는 마스킹해서 돌려준다 */
export async function getOpenAiSettingsMasked() {
  const cfg = await getOpenAiConfig();
  return {
    configured: Boolean(cfg.apiKey),
    fromDb: cfg.fromDb,
    apiKeyMasked: maskApiKey(cfg.apiKey),
    model: cfg.model,
    modelSuggestions: OPENAI_MODEL_SUGGESTIONS,
    updatedAt: cfg.updatedAt,
  };
}

export async function saveOpenAiApiKey(apiKey: string): Promise<void> {
  await setSettings({
    [OPENAI_API_KEY_SETTING]: encryptSecret(apiKey),
    [OPENAI_KEY_UPDATED_AT_SETTING]: new Date().toISOString(),
  });
}

export async function saveOpenAiModel(model: string): Promise<void> {
  await setSettings({ [OPENAI_MODEL_SETTING]: model });
}

export async function deleteOpenAiApiKey(): Promise<void> {
  await prisma.setting.deleteMany({
    where: { key: { in: [OPENAI_API_KEY_SETTING, OPENAI_KEY_UPDATED_AT_SETTING] } },
  });
}

/** 키가 실제로 동작하는지 OpenAI 모델 목록 API 로 확인 (과금 없음) */
export async function testOpenAiApiKey(apiKey: string, model?: string): Promise<{ ok: boolean; message: string }> {
  const ctrl = new AbortController();
  const timer = setTimeout(() => ctrl.abort(), 10_000);
  try {
    const res = await fetch("https://api.openai.com/v1/models", {
      headers: { Authorization: `Bearer ${apiKey}` },
      signal: ctrl.signal,
      cache: "no-store",
    });
    if (res.status === 401) return { ok: false, message: "API 키가 올바르지 않습니다 (401)." };
    if (res.status === 429) return { ok: false, message: "요청 한도 초과 또는 잔액 부족입니다 (429)." };
    if (!res.ok) return { ok: false, message: `OpenAI 응답 오류 (${res.status}).` };

    const data: any = await res.json().catch(() => ({}));
    const ids: string[] = Array.isArray(data?.data) ? data.data.map((m: any) => String(m?.id || "")) : [];
    if (model && ids.length > 0 && !ids.includes(model)) {
      return { ok: true, message: `키는 정상입니다. 다만 이 계정에서 모델 "${model}" 을 찾지 못했습니다 (사용 가능 모델 ${ids.length}개).` };
    }
    return { ok: true, message: `연결 성공 — 사용 가능 모델 ${ids.length}개.` };
  } catch (e: any) {
    if (e?.name === "AbortError") return { ok: false, message: "OpenAI 응답이 없습니다 (시간 초과)." };
    return { ok: false, message: `연결 실패: ${e?.message || "네트워크 오류"}` };
  } finally {
    clearTimeout(timer);
  }
}
