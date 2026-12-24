"use client";

import { useState } from "react";
import { Pencil } from "lucide-react";
import { useToast } from "@/components/ui/Toast";
import { LIVE_ROOM_TITLE_MAX } from "@/lib/live/share";

export default function LiveRoomTitle({ roomId, title, onSaved }: {
  roomId: string; title: string; onSaved: (title: string) => void;
}) {
  const [draft, setDraft] = useState<string | null>(null);
  const [saving, setSaving] = useState(false);
  const toast = useToast();
  const save = async () => {
    if (saving || draft === null) return;
    setSaving(true);
    try {
      const res = await fetch(`/api/live-room/${encodeURIComponent(roomId)}`, {
        method: "PATCH", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ title: draft }),
      });
      const data = await res.json();
      if (!res.ok) return toast.error(data.error || "제목을 저장할 수 없어요.");
      onSaved(data.title);
      setDraft(null);
      toast.success(data.title ? "방송실 제목을 저장했어요." : "기본 제목으로 돌아갔어요.");
    } catch {
      toast.error("방송실 제목을 저장하지 못했어요. 다시 시도해 주세요.");
    } finally {
      setSaving(false);
    }
  };

  if (draft === null) return (
    <button type="button" onClick={() => setDraft(title)} aria-label="방송실 제목 변경"
      className="flex min-h-10 w-full items-center gap-2 rounded-lg text-left">
      <span className={`min-w-0 flex-1 break-words ${title ? "text-sm font-bold text-slate-900" : "text-xs text-slate-600"}`}>{title || "기본 제목 사용 중"}</span>
      <span className="flex min-h-8 shrink-0 items-center gap-1 rounded-lg border border-blue-100 bg-white px-2 text-xs font-bold text-[#0050c8] hover:border-blue-400"><Pencil size={13} aria-hidden />{title ? "제목 수정" : "제목 설정"}</span>
    </button>
  );
  return (
    <form className="mt-2 rounded-xl bg-slate-50 p-3" onSubmit={e => { e.preventDefault(); void save(); }}>
      <label className="block text-xs font-bold text-slate-700">방송실 제목
        <input autoFocus value={draft} disabled={saving} maxLength={LIVE_ROOM_TITLE_MAX} placeholder="예) 지우의 패션룸"
          onChange={e => setDraft(e.target.value)} onKeyDown={e => { if (e.key === "Escape") setDraft(null); }}
          className="mt-1.5 w-full rounded-lg border border-slate-300 bg-white px-2.5 py-2 text-sm text-slate-900 focus:border-blue-500" />
      </label>
      <p className="mt-1 text-[11px] leading-4 text-slate-500">대문과 시청 화면에 표시돼요. 비우면 기본 제목을 사용해요.</p>
      <div className="mt-2 flex items-center justify-end gap-2 text-xs font-bold">
        <span className="mr-auto font-normal tabular-nums text-slate-500">{draft.length}/{LIVE_ROOM_TITLE_MAX}</span>
        <button type="button" disabled={saving} onClick={() => setDraft(null)} className="rounded-lg px-2 py-2.5 text-slate-600">취소</button>
        <button type="submit" disabled={saving} className="rounded-lg bg-[#0050c8] px-3 py-2.5 text-white disabled:opacity-60">{saving ? "저장 중" : "저장"}</button>
      </div>
    </form>
  );
}
