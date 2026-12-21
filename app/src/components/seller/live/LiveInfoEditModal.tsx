"use client";

import { roomFetch } from "@/lib/live/roomClient";
import { useState } from "react";
import LiveShareSloganField from "@/components/seller/live/LiveShareSloganField";
import ScheduledTimePicker from "@/components/shared/ScheduledTimePicker";
import { Modal, ModalActions } from "@/components/ui/Modal";
import { LIVE_SLOGAN_MAX, normalizeLiveSlogan } from "@/lib/live/share";

// 방송 정보 수정(2026-12-17) — 만든 뒤에도 제목·설명·공유 카드 슬로건(예약 방송은 시간까지)을 고칠 수 있게.
// 끝났거나 취소된 방송은 서버가 막는다(카드에도 버튼을 보이지 않는다).

type EditableLive = {
  id: string; status: string; title: string; description: string | null; shareSlogan: string | null; scheduledAt: string | null;
};

/** 저장된 시각(UTC) → 한국 시간 "YYYY-MM-DDTHH:mm" */
function toKstInput(value: string | null): string {
  if (!value) return "";
  const d = new Date(value);
  if (!Number.isFinite(d.getTime())) return "";
  return new Date(d.getTime() + 9 * 3600_000).toISOString().slice(0, 16);
}

export default function LiveInfoEditModal({ live, onClose, onSaved }: { live: EditableLive; onClose: () => void; onSaved: () => void }) {
  const [title, setTitle] = useState(live.title);
  const [description, setDescription] = useState(live.description ?? "");
  const [slogan, setSlogan] = useState(live.shareSlogan ?? "");
  const [scheduledAt, setScheduledAt] = useState(toKstInput(live.scheduledAt));
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState("");
  const scheduled = live.status === "SCHEDULED";
  const titleText = title.trim();
  const problem = !titleText ? "방송 제목을 넣어 주세요." : titleText.length > 100 ? "방송 제목은 100자까지 넣을 수 있어요."
    : normalizeLiveSlogan(slogan).length > LIVE_SLOGAN_MAX ? `공유 카드 슬로건은 ${LIVE_SLOGAN_MAX}자까지 넣을 수 있어요.` : "";

  const save = async () => {
    if (problem || saving) return;
    setSaving(true);
    setError("");
    try {
      const res = await roomFetch("/api/live", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          action: "update", liveId: live.id, title: titleText, description, shareSlogan: slogan,
          // 예약 시간은 바꿨을 때만 보낸다(2026-12-17)
          ...(scheduled && scheduledAt && scheduledAt !== toKstInput(live.scheduledAt) ? { scheduledAt } : {}),
        }),
      });
      const data = await res.json().catch(() => ({}));
      if (!res.ok) { setError(data.error || "저장하지 못했어요. 잠시 후 다시 해 주세요."); return; }
      onSaved();
      onClose();
    } catch {
      setError("저장하지 못했어요. 인터넷 연결을 확인해 주세요.");
    } finally {
      setSaving(false);
    }
  };

  return (
    <Modal open onClose={onClose} title="방송 정보 수정" size="md"
      footer={<ModalActions onCancel={onClose} onConfirm={save} confirmText="저장" confirmLoading={saving} confirmDisabled={!!problem || saving} />}>
      <div className="space-y-4">
        <div>
          <div className="flex items-center justify-between">
            <label htmlFor="live-edit-title" className="text-xs font-bold text-gray-700">방송 제목</label>
            <span className="text-[11px] text-gray-500">{titleText.length}/100</span>
          </div>
          <input id="live-edit-title" className="input-field mt-1.5" value={title} maxLength={120} onChange={e => setTitle(e.target.value)} />
        </div>
        <div>
          <label htmlFor="live-edit-desc" className="text-xs font-bold text-gray-700">방송 소개 <span className="font-normal text-gray-500">(선택)</span></label>
          <textarea id="live-edit-desc" className="input-field mt-1.5 min-h-[84px]" value={description} maxLength={2000} onChange={e => setDescription(e.target.value)} />
        </div>
        <LiveShareSloganField value={slogan} onChange={setSlogan} />
        {scheduled && (
          <div>
            <p className="text-xs font-bold text-gray-700 mb-1.5">방송 예정 시간</p>
            <ScheduledTimePicker value={scheduledAt} onChange={setScheduledAt} />
          </div>
        )}
        {(error || (problem && title !== live.title)) && <p role="alert" className="text-xs font-semibold text-red-600">{error || problem}</p>}
      </div>
    </Modal>
  );
}
