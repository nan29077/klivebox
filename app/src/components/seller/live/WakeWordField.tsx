"use client";

import { useId, useState } from "react";
import { AudioLines } from "lucide-react";
import { roomFetch } from "@/lib/live/roomClient";
import { Button } from "@/components/ui/Button";
import { useToast } from "@/components/ui/Toast";

/** AI 비서를 부르는 말 바꾸기 — AI 비서 탭과 말로 등록 화면이 같이 쓴다 */
export default function WakeWordField({ value, onSaved }: { value: string; onSaved: (word: string) => void }) {
  const toast = useToast();
  const id = useId();
  const [draft, setDraft] = useState("");
  const [busy, setBusy] = useState(false);

  const save = async () => {
    setBusy(true);
    try {
      const res = await roomFetch("/api/seller/live/assistant/command", {
        method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ action: "set_wake", wakeWord: draft }),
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
        <Button type="submit" variant="secondary" loading={busy} disabled={draft.trim().length < 2} className="h-11 flex-none border-brand-200 text-brand-700 hover:bg-brand-50">바꾸기</Button>
      </div>
    </form>
  );
}
