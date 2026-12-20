"use client";

import { useEffect, useState } from "react";
import { Loader2, Send, Users } from "lucide-react";
import { useAppDialog } from "@/components/shared/AppDialog";

type TemplateInfo = {
  code: string;
  name: string;
  inspStatus: string;
  content: string;
  buttons: { name: string; linkType: string; linkMo: string | null }[];
};

type Audience = "MANUAL" | "SELLERS" | "BUYERS";
const AUDIENCE_LABELS: Record<Audience, string> = {
  MANUAL: "번호 직접 입력",
  SELLERS: "승인된 라이브 셀러 전체",
  BUYERS: "구매자 전체 (알림 수신 동의)",
};
const NAME_VARS = ["고객명", "이름"];

/**
 * 자유 발송 — 승인된 템플릿을 골라 변수 값을 채우고 원하는 대상에게 관리자가 직접 보낸다.
 * 플랫폼 명의 발송이라 셀러 크레딧은 차감되지 않고, 발송 내역에 "자유 발송(관리자)" 로 남는다.
 */
export default function AlimtalkFreeSend({
  templates,
  loading,
  onSent,
}: {
  templates: TemplateInfo[];
  loading: boolean;
  onSent?: () => void;
}) {
  const { appConfirm } = useAppDialog();
  const [open, setOpen] = useState(true);
  const [tplCode, setTplCode] = useState("");
  const [variables, setVariables] = useState<string[] | null>(null);
  const [variableError, setVariableError] = useState(false);
  const [values, setValues] = useState<Record<string, string>>({});
  const [audience, setAudience] = useState<Audience>("MANUAL");
  const [phonesText, setPhonesText] = useState("");
  const [count, setCount] = useState<number | null>(null);
  const [sending, setSending] = useState(false);
  const [msg, setMsg] = useState<{ ok: boolean; text: string } | null>(null);

  const tpl = templates.find((t) => t.code === tplCode);

  // 템플릿을 고르면 변수 목록을 서버에서 읽는다 (버튼 URL 변수까지 포함)
  useEffect(() => {
    if (!tplCode) return;
    let current = true;
    fetch(`/api/admin/alimtalk/free-send?tplCode=${encodeURIComponent(tplCode)}`)
      .then((r) => r.json())
      .then((d) => {
        if (!Array.isArray(d?.variables)) throw new Error();
        if (current) setVariables(d.variables);
      })
      .catch(() => { if (current) setVariableError(true); });
    return () => { current = false; };
  }, [tplCode]);

  // 대상 인원 미리보기
  useEffect(() => {
    if (audience === "MANUAL") {
      setCount(null);
      return;
    }
    let current = true;
    setCount(null);
    fetch(`/api/admin/alimtalk/free-send?audience=${audience}`)
      .then((r) => r.json())
      .then((d) => { if (current) setCount(typeof d?.count === "number" ? d.count : 0); })
      .catch(() => { if (current) setCount(0); });
    return () => { current = false; };
  }, [audience]);

  const manualPhones = phonesText
    .split(/[\n,;\s]+/)
    .map((p) => p.trim())
    .filter(Boolean);
  const targetCount = audience === "MANUAL" ? manualPhones.length : count ?? 0;
  const inputVars = (variables ?? []).filter((v) => !NAME_VARS.includes(v));

  // 미리보기 — 이름 변수는 예시로 채운다
  const preview = tpl
    ? tpl.content.replace(/#\{([^}]+)\}/g, (raw, name: string) => {
        const key = name.trim();
        if (NAME_VARS.includes(key)) return "홍길동";
        return values[key]?.trim() || raw;
      })
    : "";

  const send = async () => {
    setMsg(null);
    if (!tpl || !variables) return setMsg({ ok: false, text: "템플릿을 선택해 주세요." });
    const missing = inputVars.filter((v) => !(values[v] ?? "").trim());
    if (missing.length) return setMsg({ ok: false, text: `변수 값을 입력해 주세요: ${missing.join(", ")}` });
    if (targetCount === 0) return setMsg({ ok: false, text: "수신 대상이 없습니다." });

    const ok = await appConfirm(
      `${AUDIENCE_LABELS[audience]} ${targetCount.toLocaleString("ko-KR")}명에게 "${tpl?.name}" 알림톡을 보냅니다.\n건당 비용이 발생하며 되돌릴 수 없습니다. 진행할까요?`,
    );
    if (!ok) return;

    setSending(true);
    try {
      const res = await fetch("/api/admin/alimtalk/free-send", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ tplCode, variables: values, audience, phones: manualPhones }),
      });
      const data = await res.json();
      if (!res.ok) throw new Error(data?.error || "발송에 실패했습니다.");
      setMsg({ ok: data.success, text: data.message });
      onSent?.();
    } catch (e: any) {
      setMsg({ ok: false, text: e.message });
    } finally {
      setSending(false);
    }
  };

  return (
    <div className="bg-white rounded-lg shadow-sm overflow-hidden mb-6">
      <div className="p-4 md:px-5 border-b border-gray-100 flex flex-wrap items-center justify-between gap-3">
        <div className="min-w-0 flex-1 basis-48">
          <h2 className="font-semibold text-gray-800">자유 발송</h2>
          <p className="text-xs text-gray-500 mt-0.5">
            승인된 템플릿을 골라 변수 값을 채우고 직접 보냅니다. 플랫폼 명의 발송이라 셀러 크레딧은 차감되지 않습니다.
          </p>
        </div>
        <button
          type="button"
          aria-expanded={open}
          onClick={() => setOpen((v) => !v)}
          className="flex-shrink-0 flex items-center gap-1.5 px-3 py-2 bg-gray-900 text-white rounded-lg text-xs font-semibold hover:bg-gray-800"
        >
          {open ? "접기" : "펼치기"}
        </button>
      </div>

      {open && (
        <div className="p-4 md:p-5 space-y-4">
          <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
            <div>
              <label className="block text-xs font-medium text-gray-600 mb-1.5">템플릿 (승인완료만)</label>
              <select
                aria-label="승인된 템플릿"
                disabled={loading || sending}
                value={tplCode}
                onChange={(e) => {
                  setTplCode(e.target.value);
                  setValues({});
                  setVariables(null);
                  setVariableError(false);
                  setMsg(null);
                }}
                className="w-full border border-gray-300 rounded-lg px-3 py-2 text-sm focus:outline-none focus:ring-2 focus:ring-brand-400"
              >
                <option value="">템플릿 선택</option>
                {templates.map((t) => (
                  <option key={t.code} value={t.code}>
                    {t.name} ({t.code})
                  </option>
                ))}
              </select>
              {!loading && templates.length === 0 && (
                <p className="text-[11px] text-gray-400 mt-1.5">승인된 템플릿이 없습니다. 먼저 템플릿을 신청하고 승인을 받아 주세요.</p>
              )}
            </div>
            <div>
              <label className="block text-xs font-medium text-gray-600 mb-1.5">수신 대상</label>
              <select
                aria-label="수신 대상"
                value={audience}
                onChange={(e) => setAudience(e.target.value as Audience)}
                className="w-full border border-gray-300 rounded-lg px-3 py-2 text-sm focus:outline-none focus:ring-2 focus:ring-brand-400"
              >
                {(Object.keys(AUDIENCE_LABELS) as Audience[]).map((a) => (
                  <option key={a} value={a}>
                    {AUDIENCE_LABELS[a]}
                  </option>
                ))}
              </select>
              {audience !== "MANUAL" && (
                <p className="text-[11px] text-gray-500 mt-1.5 flex items-center gap-1">
                  <Users size={11} />
                  {count === null ? "인원 확인 중…" : `발송 가능 ${count.toLocaleString("ko-KR")}명 (전화번호 있는 회원)`}
                </p>
              )}
            </div>
          </div>

          {audience === "MANUAL" && (
            <div>
              <label className="block text-xs font-medium text-gray-600 mb-1.5">
                전화번호 <span className="text-gray-400 font-normal">(줄바꿈·쉼표 구분, 최대 500개 · {manualPhones.length}개 입력됨)</span>
              </label>
              <textarea
                aria-label="수신 전화번호"
                value={phonesText}
                onChange={(e) => setPhonesText(e.target.value)}
                rows={4}
                placeholder={"010-1234-5678\n010-9876-5432"}
                className="w-full border border-gray-300 rounded-lg px-3 py-2 text-sm font-mono focus:outline-none focus:ring-2 focus:ring-brand-400 resize-y"
              />
            </div>
          )}

          {tpl && (
            <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
              <div className="space-y-2.5">
                <p className="text-xs font-medium text-gray-600">변수 값</p>
                {variableError ? (
                  <p role="alert" className="text-xs text-red-600">변수를 불러오지 못했습니다. 템플릿을 다시 선택해 주세요.</p>
                ) : !variables ? (
                  <p className="text-xs text-gray-500">변수 확인 중…</p>
                ) : variables.length === 0 ? (
                  <p className="text-xs text-gray-400">이 템플릿에는 변수가 없습니다.</p>
                ) : (
                  <>
                    {variables.some((v) => NAME_VARS.includes(v)) && (
                      <p className="text-[11px] text-gray-400">
                        #{"{고객명}"} / #{"{이름}"} 은 수신자 이름으로 자동 채워집니다 (직접 입력 번호는 &quot;고객&quot;).
                      </p>
                    )}
                    {inputVars.map((v) => (
                      <div key={v}>
                        <label className="block text-[11px] text-gray-500 mb-1">#{`{${v}}`}</label>
                        <input
                          value={values[v] ?? ""}
                          onChange={(e) => setValues((prev) => ({ ...prev, [v]: e.target.value }))}
                          className="w-full border border-gray-300 rounded-lg px-3 py-2 text-sm focus:outline-none focus:ring-2 focus:ring-brand-400"
                        />
                      </div>
                    ))}
                  </>
                )}
              </div>
              <div>
                <p className="text-xs font-medium text-gray-600 mb-1.5">미리보기</p>
                <div className="rounded-xl border border-gray-200 bg-[#f7f4ea] px-4 py-3 text-[13px] text-gray-800 whitespace-pre-line leading-relaxed">
                  {preview}
                  {tpl.buttons.length > 0 && (
                    <div className="mt-3 space-y-1.5">
                      {tpl.buttons.map((b, i) => (
                        <div key={i} className="bg-white border border-gray-200 rounded-lg py-1.5 text-center text-[12px] font-medium text-gray-700">
                          {b.name}
                        </div>
                      ))}
                    </div>
                  )}
                </div>
              </div>
            </div>
          )}

          <div className="flex items-center gap-3 pt-1">
            <button
              type="button"
              onClick={send}
              disabled={sending || loading || !tpl || !variables || (audience !== "MANUAL" && count === null)}
              className="flex items-center gap-1.5 px-4 py-2 bg-gray-900 text-white rounded-lg text-sm font-semibold hover:bg-gray-800 disabled:opacity-50"
            >
              {sending ? <Loader2 size={14} className="animate-spin" /> : <Send size={14} />}
              {sending ? "발송 중..." : `${targetCount.toLocaleString("ko-KR")}명에게 발송`}
            </button>
          </div>

          {msg && (
            <p className={`text-xs rounded-lg px-3 py-2 ${msg.ok ? "text-green-700 bg-green-50" : "text-red-600 bg-red-50"}`}>
              {msg.text}
            </p>
          )}
        </div>
      )}
    </div>
  );
}
