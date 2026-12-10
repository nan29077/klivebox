"use client";

import { useState } from "react";
import { useRouter } from "next/navigation";
import { Save, Loader2, Eye, EyeOff, PlugZap, Trash2, KeyRound, Sparkles } from "lucide-react";
import { Icon } from "@/components/shared/Icon";
import { useAppDialog } from "@/components/shared/AppDialog";
import SavedPopup from "@/components/shared/SavedPopup";

export interface AiKeySettingsInitial {
  configured: boolean;
  fromDb: boolean;
  apiKeyMasked: string;
  model: string;
  modelSuggestions: string[];
  updatedAt: string | null;
}

/**
 * GPT(OpenAI) API 키 설정 — 최고관리자 전용.
 * 여기 등록된 키를 이후 AI 기능(상품 설명 생성, 챗봇 등)이 공통으로 사용한다.
 * 키는 서버에서 암호화해 저장하고, 화면에는 마스킹된 값만 보여준다.
 */
export default function AiKeySettingsForm({ initial }: { initial: AiKeySettingsInitial }) {
  const router = useRouter();
  const { appAlert, appConfirm } = useAppDialog();
  const [state, setState] = useState<AiKeySettingsInitial>(initial);
  const [apiKey, setApiKey] = useState("");
  const [showKey, setShowKey] = useState(false);
  const [model, setModel] = useState(initial.model);
  const [saving, setSaving] = useState(false);
  const [testing, setTesting] = useState(false);
  const [deleting, setDeleting] = useState(false);
  const [showSavedPopup, setShowSavedPopup] = useState(false);
  const [testResult, setTestResult] = useState<{ ok: boolean; message: string } | null>(null);

  const modelDirty = model.trim() !== state.model;
  const canSave = Boolean(apiKey.trim()) || modelDirty;

  const handleSave = async () => {
    if (!canSave) return;
    setSaving(true);
    setTestResult(null);
    try {
      const body: Record<string, string> = {};
      if (apiKey.trim()) body.apiKey = apiKey.trim();
      if (modelDirty) body.model = model.trim();
      const res = await fetch("/api/admin/ai-settings", {
        method: "PUT",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify(body),
      });
      const data = await res.json().catch(() => ({}));
      if (!res.ok) {
        await appAlert(data.error || "저장에 실패했습니다");
        return;
      }
      setState(data);
      setModel(data.model);
      setApiKey("");
      setShowKey(false);
      setShowSavedPopup(true);
      router.refresh();
    } catch {
      await appAlert("저장 중 오류가 발생했습니다");
    } finally {
      setSaving(false);
    }
  };

  const handleTest = async () => {
    setTesting(true);
    setTestResult(null);
    try {
      const res = await fetch("/api/admin/ai-settings", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ apiKey: apiKey.trim() || undefined, model: model.trim() || undefined }),
      });
      const data = await res.json().catch(() => ({}));
      setTestResult({ ok: Boolean(data.ok), message: data.message || data.error || (res.ok ? "연결 성공" : "연결 실패") });
    } catch {
      setTestResult({ ok: false, message: "테스트 중 오류가 발생했습니다" });
    } finally {
      setTesting(false);
    }
  };

  const handleDelete = async () => {
    const ok = await appConfirm("저장된 GPT API 키를 삭제할까요?\n삭제하면 AI 기능이 동작하지 않습니다.");
    if (!ok) return;
    setDeleting(true);
    setTestResult(null);
    try {
      const res = await fetch("/api/admin/ai-settings", { method: "DELETE" });
      const data = await res.json().catch(() => ({}));
      if (!res.ok) {
        await appAlert(data.error || "삭제에 실패했습니다");
        return;
      }
      setState(data);
      setApiKey("");
      router.refresh();
    } catch {
      await appAlert("삭제 중 오류가 발생했습니다");
    } finally {
      setDeleting(false);
    }
  };

  const updatedLabel = state.updatedAt
    ? new Date(state.updatedAt).toLocaleString("ko-KR", { dateStyle: "medium", timeStyle: "short" })
    : null;

  return (
    <section className="bg-white rounded-xl border border-gray-100 p-4">
      <SavedPopup show={showSavedPopup} onClose={() => setShowSavedPopup(false)} />
      <div className="flex items-center gap-2 mb-1">
        <Sparkles size={16} className="text-gray-700" />
        <h2 className="text-sm font-bold text-gray-900">GPT (OpenAI) API 키</h2>
      </div>
      <p className="text-[11px] text-gray-400 mb-3">
        여기 등록한 키를 앞으로 추가되는 AI 기능이 공통으로 사용합니다. 키는 서버에서 암호화해 저장되며 화면에는 일부만 표시됩니다.
        키는 OpenAI 대시보드(platform.openai.com → API keys)에서 발급받습니다.
      </p>

      {/* 현재 상태 */}
      <div
        className={`rounded-lg border px-3 py-2.5 mb-4 flex items-start gap-2 ${
          state.configured ? "border-emerald-100 bg-emerald-50/60" : "border-brand-100 bg-brand-50/60"
        }`}
      >
        <KeyRound size={14} className={`mt-0.5 flex-shrink-0 ${state.configured ? "text-emerald-600" : "text-brand-600"}`} />
        <div className="text-xs leading-relaxed">
          {state.configured ? (
            <>
              <p className="font-medium text-gray-800">
                등록된 키: <span className="font-mono">{state.apiKeyMasked}</span>
                {!state.fromDb && <span className="ml-1.5 text-[10px] text-gray-400">(서버 환경변수 OPENAI_API_KEY)</span>}
              </p>
              <p className="text-gray-500">
                사용 모델 <span className="font-mono">{state.model}</span>
                {updatedLabel && <> · 키 등록 {updatedLabel}</>}
              </p>
            </>
          ) : (
            <p className="font-medium text-gray-800">등록된 키가 없습니다. AI 기능을 쓰려면 아래에 키를 입력하고 저장하세요.</p>
          )}
        </div>
      </div>

      <div className="grid grid-cols-1 md:grid-cols-[1fr_260px] gap-3">
        <div>
          <label className="block text-[11px] font-medium text-gray-700 mb-1.5">
            API 키 {state.fromDb && <span className="text-gray-400 font-normal">(새 키를 입력하면 교체됩니다)</span>}
          </label>
          <div className="relative">
            <input
              type={showKey ? "text" : "password"}
              value={apiKey}
              onChange={(e) => {
                setApiKey(e.target.value);
                setTestResult(null);
              }}
              placeholder="sk-..."
              autoComplete="off"
              spellCheck={false}
              className="w-full border border-gray-200 rounded-lg pl-3 pr-10 py-2 text-sm font-mono focus:outline-none focus:ring-2 focus:ring-brand-400/30"
            />
            <button
              type="button"
              onClick={() => setShowKey((v) => !v)}
              className="absolute right-2 top-1/2 -translate-y-1/2 p-1 text-gray-400 hover:text-gray-600"
              aria-label={showKey ? "키 숨기기" : "키 보기"}
            >
              {showKey ? <EyeOff size={15} /> : <Eye size={15} />}
            </button>
          </div>
        </div>
        <div>
          <label className="block text-[11px] font-medium text-gray-700 mb-1.5">기본 모델</label>
          <input
            list="openai-model-suggestions"
            value={model}
            onChange={(e) => {
              setModel(e.target.value);
              setTestResult(null);
            }}
            placeholder="gpt-4o-mini"
            spellCheck={false}
            className="w-full border border-gray-200 rounded-lg px-3 py-2 text-sm font-mono focus:outline-none focus:ring-2 focus:ring-brand-400/30"
          />
          <datalist id="openai-model-suggestions">
            {state.modelSuggestions.map((m) => (
              <option key={m} value={m} />
            ))}
          </datalist>
          <p className="text-[10px] text-gray-400 mt-1">AI 기능이 기본으로 호출할 모델. 목록에 없는 모델명도 직접 입력할 수 있습니다.</p>
        </div>
      </div>

      <div className="flex flex-wrap items-center gap-2 mt-4">
        <button
          type="button"
          onClick={handleSave}
          disabled={saving || !canSave}
          className="inline-flex items-center gap-2 bg-gray-900 text-white text-sm font-medium px-4 py-2 rounded-lg hover:bg-gray-800 disabled:opacity-60 transition-colors"
        >
          {saving ? <Loader2 size={16} className="animate-spin" /> : <Save size={16} />}
          저장
        </button>
        <button
          type="button"
          onClick={handleTest}
          disabled={testing || (!apiKey.trim() && !state.configured)}
          className="inline-flex items-center gap-2 border border-gray-200 text-gray-700 text-sm font-medium px-4 py-2 rounded-lg hover:bg-gray-50 disabled:opacity-60 transition-colors"
        >
          {testing ? <Loader2 size={16} className="animate-spin" /> : <PlugZap size={16} />}
          연결 테스트
        </button>
        {state.fromDb && (
          <button
            type="button"
            onClick={handleDelete}
            disabled={deleting}
            className="inline-flex items-center gap-1.5 text-xs text-red-500 hover:text-red-600 px-2 py-2 disabled:opacity-60"
          >
            {deleting ? <Loader2 size={14} className="animate-spin" /> : <Trash2 size={14} />}
            저장된 키 삭제
          </button>
        )}
      </div>

      {testResult && (
        <p
          className={`mt-3 inline-flex items-center gap-1.5 text-xs rounded-lg px-3 py-2 ${
            testResult.ok ? "text-emerald-700 bg-emerald-50" : "text-red-600 bg-red-50"
          }`}
        >
          {testResult.ok ? <Icon name="Check" size={14} /> : <Icon name="Warning" size={14} />}
          {testResult.message}
        </p>
      )}
    </section>
  );
}
