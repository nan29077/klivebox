"use client";

import { useEffect, useId, useRef, useState } from "react";
import { DEFAULT_WAKE_WORD } from "@/lib/live/voiceCommand";
import { useVoiceEars } from "@/lib/live/useVoiceEars";
import { AudioLines } from "lucide-react";
import { roomFetch } from "@/lib/live/roomClient";
import { Button } from "@/components/ui/Button";
import { useToast } from "@/components/ui/Toast";

/** AI 비서를 부르는 말 바꾸기 — AI 비서 탭과 말로 등록 화면이 같이 쓴다 */
export default function WakeWordField({ value, onSaved, onTest }: { onTest?: () => void; value: string; onSaved: (word: string) => void }) {
  const toast = useToast();
  const id = useId();
  const [draft, setDraft] = useState("");
  const [busy, setBusy] = useState(false);

  const [test, setTest] = useState<"mic" | "wake" | null>(null);
  const [result, setResult] = useState("");
  const request = useRef<AbortController | null>(null);
  const ears = useVoiceEars({ enabled: !!test, mode: "wake", onSegment: async audio => {
    if (!test || request.current) return;
    if (test === "mic") { setResult("마이크에서 말소리를 감지했어요."); setTest(null); return; }
    const controller = new AbortController();
    request.current = controller;
    try {
      const form = new FormData();
      form.append("audio", audio, "test.wav");
      form.append("testWake", "1");
      setResult("호출 확인 중…");
      const res = await roomFetch("/api/seller/live/assistant/hear", { method:"POST", body: form, signal: controller.signal });
      const data = await res.json();
      if (!controller.signal.aborted) setResult(data.error || ((data.woke ? "호출 성공" : "다시 시도해 주세요") + " · " + (data.text || "말소리 없음")));
    } catch { if (!controller.signal.aborted) setResult("호출을 확인할 수 없어요."); }
    finally { if (!controller.signal.aborted) setTest(null); }
  }});
  useEffect(() => {
    if (!test) return;
    const timer = window.setTimeout(() => { setResult("점검 시간이 지났어요. 다시 시도해 주세요."); setTest(null); }, 15000);
    return () => { clearTimeout(timer); request.current?.abort(); request.current = null; };
  }, [test]);
  const save = async (word = draft) => {
    setBusy(true);
    try {
      const res = await roomFetch("/api/seller/live/assistant/command", {
        method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ action: "set_wake", wakeWord: word }),
      });
      const data = await res.json().catch(() => ({}));
      if (!res.ok) throw new Error(data.error || "바꾸지 못했어요.");
      onSaved(data.wakeWord);
      setDraft("");
      toast.success(`부르는 말을 "${data.wakeWord}"(으)로 바꿨어요`);
    } catch (e) {
      toast.error((e as Error).message);
    } finally { setBusy(false); }
  };

  return (
    <form className="break-keep" onSubmit={(e) => { e.preventDefault(); void save(); }}>
      <label className="flex flex-wrap items-center gap-2 text-base font-extrabold text-gray-900" htmlFor={id}>
        <AudioLines size={19} className="text-brand-600" aria-hidden="true" /> 부르는 말
        <span className="rounded-full bg-brand-50 px-2.5 py-1 text-[13px] font-bold text-brand-700">지금 “{value}”</span>
      </label>
      <p id={id + "-hint"} className="mt-2 text-[13px] leading-relaxed text-gray-600">문장 맨 앞에서 끝까지 불러야 켜져요. 방송 중에 자주 쓰지 않는 말로 정해 주세요.</p>
      <div className="mt-3 flex max-w-lg gap-2">
        <input id={id} aria-describedby={id + "-hint"} value={draft} onChange={(e) => setDraft(e.target.value)} maxLength={10} placeholder="한글·영문 2~10자" className="input-field h-11 min-w-0 flex-1 !text-base" />
        <Button type="submit" variant="secondary" loading={busy} disabled={!!test || draft.trim().length < 2} className="h-11 flex-none border-brand-200 text-brand-700 hover:bg-brand-50">바꾸기</Button>
      </div>
      <div className="mt-2 flex flex-wrap gap-3 text-sm font-bold text-brand-700">
        <button className="min-h-10" type="button" disabled={busy || !!test} onClick={() => void save(DEFAULT_WAKE_WORD)}>기본값 복원</button>
        {(["mic", "wake"] as const).map(key => <button key={key} className="min-h-10" type="button" disabled={busy || (!!test && test !== key)} onClick={() => {
          if (test) { setTest(null); setResult(""); return; }
          onTest?.();
          setResult(key === "mic" ? "마이크에 말해 주세요." : "“" + value + "”라고 불러 주세요.");
          setTest(key);
        }}>{test === key ? "점검 중지" : key === "mic" ? "마이크 사전 점검" : "호출 테스트"}</button>)}
      </div>
      {test && <progress max={1} value={ears.level} aria-label="마이크 입력 수준"/>}
      <p role="status" className="text-sm text-gray-700">{test && ears.error || result}</p>
    </form>
  );
}
