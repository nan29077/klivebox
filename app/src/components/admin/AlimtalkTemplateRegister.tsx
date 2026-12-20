"use client";

import { useEffect, useState } from "react";
import { Loader2, Plus, Trash2, FilePlus2 } from "lucide-react";

type PurposeOption = { purpose: string; label: string; variables: string[] };
type DraftButton = { name: string; linkMo: string; linkPc: string };
type Draft = { name: string; content: string; buttons: DraftButton[] };

/**
 * 알리고 템플릿 신청 — 알리고 관리자 페이지에 들어가지 않고 여기서 등록 + 카카오 검수 요청까지 한다.
 * 용도를 고르면 코드가 준비한 초안이 채워지고, 문구를 다듬어 신청하면 해당 용도에 (비활성으로) 자동 연결된다.
 * 승인되면 "용도별 연결" 탭에서 활성화 + 테스트 발송.
 */
export default function AlimtalkTemplateRegister({
  purposes,
  onRegistered,
}: {
  purposes: PurposeOption[];
  onRegistered?: () => void;
}) {
  const [open, setOpen] = useState(true);
  const [drafts, setDrafts] = useState<Record<string, Draft>>({});
  const [purpose, setPurpose] = useState("");
  const [name, setName] = useState("");
  const [content, setContent] = useState("");
  const [buttons, setButtons] = useState<DraftButton[]>([]);
  const [requestInspection, setRequestInspection] = useState(true);
  const [submitting, setSubmitting] = useState(false);
  const [msg, setMsg] = useState<{ ok: boolean; text: string } | null>(null);

  useEffect(() => {
    if (!open) return;
    fetch("/api/admin/alimtalk/templates/register")
      .then((r) => r.json())
      .then((d) => setDrafts(d?.drafts || {}))
      .catch(() => {});
  }, [open]);

  const applyDraft = (p: string) => {
    setPurpose(p);
    setMsg(null);
    const d = drafts[p];
    setName(d?.name ?? "");
    setContent(d?.content ?? "");
    setButtons(d?.buttons ? d.buttons.map((b) => ({ ...b })) : []);
  };

  const selected = purposes.find((p) => p.purpose === purpose);
  const isFree = purpose === "FREE";

  const submit = async () => {
    if (!purpose) {
      setMsg({ ok: false, text: "용도를 선택해 주세요." });
      return;
    }
    if (!name.trim() || !content.trim()) {
      setMsg({ ok: false, text: "템플릿명과 본문을 입력해 주세요." });
      return;
    }
    setSubmitting(true);
    setMsg(null);
    try {
      const res = await fetch("/api/admin/alimtalk/templates/register", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ purpose, name, content, buttons, requestInspection, mapToPurpose: true }),
      });
      const data = await res.json();
      if (!res.ok) throw new Error(data?.error || "신청에 실패했습니다.");
      setMsg({ ok: true, text: data.message });
      onRegistered?.();
    } catch (e: any) {
      setMsg({ ok: false, text: e.message });
    } finally {
      setSubmitting(false);
    }
  };

  return (
    <div className="bg-white rounded-lg shadow-sm overflow-hidden mb-6">
      <div className="p-4 md:px-5 border-b border-gray-100 flex flex-wrap items-center justify-between gap-3">
        <div className="min-w-0 flex-1 basis-48">
          <h2 className="font-semibold text-gray-800">템플릿 신청</h2>
          <p className="text-xs text-gray-500 mt-0.5">
            용도를 고르면 초안이 채워집니다. 등록한 템플릿은 승인 후 ‘용도별 연결’에서 활성화하세요.
            직접 보낼 안내문은 ‘자유형식’으로 신청하세요.
          </p>
        </div>
        <button
          type="button"
          aria-expanded={open}
          onClick={() => setOpen((v) => !v)}
          className="flex-shrink-0 flex items-center gap-1.5 px-3 py-2 bg-brand-500 text-white rounded-lg text-xs font-semibold hover:bg-brand-600"
        >
          {open ? "접기" : "펼치기"}
        </button>
      </div>

      {open && (
        <div className="p-4 md:p-5 space-y-4">
          <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
            <div>
              <label className="block text-xs font-medium text-gray-600 mb-1.5">용도</label>
              <select
                aria-label="신청 용도"
                value={purpose}
                onChange={(e) => applyDraft(e.target.value)}
                className="w-full border border-gray-300 rounded-lg px-3 py-2 text-sm focus:outline-none focus:ring-2 focus:ring-brand-400"
              >
                <option value="">용도 선택</option>
                <option value="FREE">자유형식 (용도 없음 · 관리자 자유 발송용)</option>
                {purposes.map((p) => (
                  <option key={p.purpose} value={p.purpose}>
                    {p.label}
                  </option>
                ))}
              </select>
              {selected && (
                <p className="text-[11px] text-gray-400 mt-1.5 leading-relaxed">
                  사용 가능 변수: {selected.variables.map((v) => `#{${v}}`).join(" ")}
                </p>
              )}
              {isFree && (
                <p className="text-[11px] text-gray-400 mt-1.5 leading-relaxed">
                  변수는 자유롭게 넣을 수 있습니다. 승인 후 ‘자유 발송’ 탭에서 변수 값을 입력해 보냅니다.
                  #{"{고객명}"} 또는 #{"{이름}"} 은 수신자 이름으로 자동 채워집니다.
                </p>
              )}
            </div>
            <div>
              <label className="block text-xs font-medium text-gray-600 mb-1.5">템플릿명</label>
              <input
                value={name}
                onChange={(e) => setName(e.target.value)}
                placeholder="예: 입금확인 안내"
                className="w-full border border-gray-300 rounded-lg px-3 py-2 text-sm focus:outline-none focus:ring-2 focus:ring-brand-400"
              />
            </div>
          </div>

          <div>
            <label className="block text-xs font-medium text-gray-600 mb-1.5">
              본문 <span className="text-gray-400 font-normal">({content.length}/1,000자 · 변수는 #{"{변수명}"} 형식)</span>
            </label>
            <textarea
              value={content}
              onChange={(e) => setContent(e.target.value.slice(0, 1000))}
              rows={9}
              className="w-full border border-gray-300 rounded-lg px-3 py-2 text-sm font-mono leading-relaxed focus:outline-none focus:ring-2 focus:ring-brand-400 resize-y"
            />
          </div>

          <div>
            <div className="flex items-center justify-between mb-1.5">
              <label className="text-xs font-medium text-gray-600">버튼 (웹링크, 최대 5개)</label>
              <button
                type="button"
                onClick={() => setButtons((b) => (b.length >= 5 ? b : [...b, { name: "", linkMo: "", linkPc: "" }]))}
                className="flex items-center gap-1 text-xs text-brand-700 hover:underline"
              >
                <Plus size={12} /> 버튼 추가
              </button>
            </div>
            {buttons.length === 0 ? (
              <p className="text-xs text-gray-400">버튼 없음</p>
            ) : (
              <div className="space-y-2">
                {buttons.map((b, i) => (
                  <div key={i} className="grid grid-cols-1 md:grid-cols-[140px_minmax(0,1fr)_minmax(0,1fr)_auto] gap-2 items-center">
                    <input
                      value={b.name}
                      onChange={(e) => setButtons((arr) => arr.map((x, j) => (j === i ? { ...x, name: e.target.value } : x)))}
                      placeholder="버튼명"
                      className="min-w-0 w-full border border-gray-300 rounded-lg px-3 py-2 text-sm"
                    />
                    <input
                      value={b.linkMo}
                      onChange={(e) => setButtons((arr) => arr.map((x, j) => (j === i ? { ...x, linkMo: e.target.value } : x)))}
                      placeholder="모바일 URL (https://...)"
                      className="min-w-0 w-full border border-gray-300 rounded-lg px-3 py-2 text-sm font-mono"
                    />
                    <input
                      value={b.linkPc}
                      onChange={(e) => setButtons((arr) => arr.map((x, j) => (j === i ? { ...x, linkPc: e.target.value } : x)))}
                      placeholder="PC URL (https://...)"
                      className="min-w-0 w-full border border-gray-300 rounded-lg px-3 py-2 text-sm font-mono"
                    />
                    <button
                      type="button"
                      onClick={() => setButtons((arr) => arr.filter((_, j) => j !== i))}
                      className="p-2 text-gray-400 hover:text-red-500"
                      aria-label="버튼 삭제"
                    >
                      <Trash2 size={14} />
                    </button>
                  </div>
                ))}
              </div>
            )}
          </div>

          <div className="flex flex-wrap items-center gap-3 pt-1">
            <label className="flex items-center gap-1.5 text-sm cursor-pointer">
              <input
                type="checkbox"
                checked={requestInspection}
                onChange={(e) => setRequestInspection(e.target.checked)}
                className="accent-brand-500"
              />
              등록 후 바로 카카오 검수 요청
            </label>
            <button
              type="button"
              onClick={submit}
              disabled={submitting}
              className="flex items-center gap-1.5 px-4 py-2 bg-brand-500 text-white rounded-lg text-sm font-semibold hover:bg-brand-600 disabled:opacity-50"
            >
              {submitting ? <Loader2 size={14} className="animate-spin" /> : <FilePlus2 size={14} />}
              {submitting ? "신청 중..." : "알리고에 등록 신청"}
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
