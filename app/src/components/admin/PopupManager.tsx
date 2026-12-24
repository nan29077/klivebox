"use client";

import { useBrandAsset } from "@/components/shared/BrandProvider";
import { useState, useRef } from "react";
import { ChevronUp, ChevronDown, Pencil, Trash2, Plus, X, ExternalLink, Upload, Link as LinkIcon } from "lucide-react";

interface Popup {
  id: number;
  title: string;
  imageUrl: string;
  linkUrl: string | null;
  isActive: boolean;
  order: number;
  createdAt: string;
}

interface PopupManagerProps {
  initialPopups: Popup[];
}

const EMPTY_FORM = { title: "", imageUrl: "", linkUrl: "", isActive: true, order: 0 };

function ImageInput({ value, onChange }: { value: string; onChange: (url: string) => void }) {
  const [tab, setTab] = useState<"url" | "file">("url");
  const [uploading, setUploading] = useState(false);
  const [uploadError, setUploadError] = useState("");
  const fileRef = useRef<HTMLInputElement>(null);

  async function handleFile(e: React.ChangeEvent<HTMLInputElement>) {
    const file = e.target.files?.[0];
    if (!file) return;
    setUploading(true);
    setUploadError("");
    try {
      const fd = new FormData();
      fd.append("file", file);
      const res = await fetch("/api/admin/upload?type=popup", { method: "POST", body: fd });
      const data = await res.json();
      if (!res.ok) { setUploadError(data.error || "업로드 실패"); return; }
      onChange(data.url);
    } catch {
      setUploadError("업로드 중 오류가 발생했습니다");
    } finally {
      setUploading(false);
      if (fileRef.current) fileRef.current.value = "";
    }
  }

  return (
    <div>
      <div className="flex rounded-lg overflow-hidden border border-gray-200 mb-2 text-xs">
        {(["url", "file"] as const).map((t) => (
          <button
            key={t}
            type="button"
            onClick={() => setTab(t)}
            className={`flex-1 flex items-center justify-center gap-1.5 py-1.5 font-medium transition-colors ${tab === t ? "bg-brand-600 text-white tone-on" : "bg-white text-gray-500 hover:bg-gray-50"}`}
          >
            {t === "url" ? <><LinkIcon size={12} /> URL 입력</> : <><Upload size={12} /> 파일 업로드</>}
          </button>
        ))}
      </div>
      {tab === "url" ? (
        <input
          value={value}
          onChange={(e) => onChange(e.target.value)}
          placeholder="https://..."
          className="w-full border border-gray-200 rounded-xl px-3.5 py-2.5 text-sm focus:outline-none focus:ring-2 focus:ring-brand-400"
        />
      ) : (
        <div
          onClick={() => fileRef.current?.click()}
          className="w-full border-2 border-dashed border-gray-200 rounded-xl px-3.5 py-4 text-sm text-center text-gray-400 cursor-pointer hover:border-brand-400 hover:text-brand-600 transition-colors"
        >
          {uploading ? "업로드 중..." : "클릭하여 이미지 선택 (jpg/png/gif/webp)"}
          <input ref={fileRef} type="file" accept="image/jpeg,image/png,image/gif,image/webp" onChange={handleFile} className="hidden" />
        </div>
      )}
      {uploadError && <p className="text-red-500 text-xs mt-1">{uploadError}</p>}
      {value && (
        <div className="mt-2 rounded-xl overflow-hidden bg-gray-100 h-32">
          <img src={value} alt="미리보기" className="w-full h-full object-cover" onError={(e) => { (e.target as HTMLImageElement).style.display = "none"; }} />
        </div>
      )}
    </div>
  );
}

export default function PopupManager({ initialPopups }: PopupManagerProps) {
  const mark = useBrandAsset("mark.svg");
  const [popups, setPopups] = useState<Popup[]>(initialPopups);
  const [showForm, setShowForm] = useState(false);
  const [editingId, setEditingId] = useState<number | null>(null);
  const [form, setForm] = useState(EMPTY_FORM);
  const [saving, setSaving] = useState(false);
  const [deletingId, setDeletingId] = useState<number | null>(null);
  const [error, setError] = useState("");

  async function reload() {
    const res = await fetch("/api/admin/popups/all");
    if (res.ok) setPopups(await res.json());
  }

  function openCreate() {
    setEditingId(null);
    setForm(EMPTY_FORM);
    setError("");
    setShowForm(true);
  }

  function openEdit(p: Popup) {
    setEditingId(p.id);
    setForm({ title: p.title, imageUrl: p.imageUrl, linkUrl: p.linkUrl || "", isActive: p.isActive, order: p.order });
    setError("");
    setShowForm(true);
  }

  function closeForm() {
    setShowForm(false);
    setEditingId(null);
    setError("");
  }

  async function handleSave() {
    if (!form.title.trim() || !form.imageUrl.trim()) {
      setError("제목과 이미지는 필수입니다.");
      return;
    }
    setSaving(true);
    try {
      const body = { ...form, linkUrl: form.linkUrl.trim() || null };
      const res = editingId
        ? await fetch(`/api/admin/popups/${editingId}`, { method: "PUT", headers: { "Content-Type": "application/json" }, body: JSON.stringify(body) })
        : await fetch("/api/admin/popups", { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify(body) });
      if (!res.ok) { const d = await res.json(); setError(d.error || "저장 실패"); return; }
      closeForm();
      await reload();
    } finally {
      setSaving(false);
    }
  }

  async function handleDelete(id: number) {
    if (!confirm("팝업을 삭제하시겠습니까?")) return;
    setDeletingId(id);
    try {
      await fetch(`/api/admin/popups/${id}`, { method: "DELETE" });
      await reload();
    } finally {
      setDeletingId(null);
    }
  }

  async function handleToggleActive(p: Popup) {
    await fetch(`/api/admin/popups/${p.id}`, {
      method: "PUT",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ isActive: !p.isActive }),
    });
    await reload();
  }

  async function handleMove(p: Popup, dir: "up" | "down") {
    const sorted = [...popups].sort((a, b) => a.order - b.order);
    const idx = sorted.findIndex((x) => x.id === p.id);
    const swapIdx = dir === "up" ? idx - 1 : idx + 1;
    if (swapIdx < 0 || swapIdx >= sorted.length) return;
    const other = sorted[swapIdx];
    await Promise.all([
      fetch(`/api/admin/popups/${p.id}`, { method: "PUT", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ order: other.order }) }),
      fetch(`/api/admin/popups/${other.id}`, { method: "PUT", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ order: p.order }) }),
    ]);
    await reload();
  }

  const sorted = [...popups].sort((a, b) => a.order - b.order);

  return (
    <div className="max-w-4xl mx-auto">
      <div className="flex items-center justify-between gap-3 mb-6">
        <div>
          <h1 className="text-2xl font-bold text-gray-900">팝업 관리</h1>
          <p className="text-sm text-gray-500 mt-1">메인 화면 진입 시 표시되는 팝업을 관리합니다.</p>
        </div>
        <button
          onClick={openCreate}
          className="flex shrink-0 items-center gap-2 whitespace-nowrap bg-brand-600 hover:bg-brand-700 text-white font-semibold px-4 py-2.5 rounded-xl text-sm transition-colors"
        >
          <Plus size={16} /> 팝업 추가
        </button>
      </div>

      {sorted.length === 0 ? (
        <div className="rounded-2xl border border-gray-100 bg-gray-50 py-16 text-center">
          <p className="text-gray-400 text-sm">등록된 팝업이 없습니다.</p>
          <button onClick={openCreate} className="mt-3 text-brand-600 font-semibold text-sm">+ 첫 팝업 추가하기</button>
        </div>
      ) : (
        <div className="space-y-3">
          {sorted.map((p, idx) => (
            <div key={p.id} className="flex items-center gap-4 bg-white border border-gray-100 rounded-2xl p-4 shadow-sm">
              <div className="w-16 h-16 rounded-xl overflow-hidden bg-gray-100 flex-shrink-0">
                <img src={p.imageUrl} alt={p.title} className="w-full h-full object-cover" onError={(e) => { (e.target as HTMLImageElement).src = mark; }} />
              </div>
              <div className="flex-1 min-w-0">
                <p className="font-semibold text-gray-900 truncate">{p.title}</p>
                {p.linkUrl && (
                  <a href={p.linkUrl} target="_blank" rel="noopener noreferrer" className="flex items-center gap-1 text-xs text-blue-500 hover:underline mt-0.5 truncate">
                    <ExternalLink size={11} /> {p.linkUrl}
                  </a>
                )}
                <p className="text-xs text-gray-400 mt-0.5">순서: {p.order}</p>
              </div>
              <button
                onClick={() => handleToggleActive(p)}
                className={`px-3 py-1 rounded-full text-xs font-bold transition-colors ${p.isActive ? "bg-green-100 text-green-700" : "bg-gray-100 text-gray-400"}`}
              >
                {p.isActive ? "활성" : "비활성"}
              </button>
              <div className="flex flex-col gap-0.5">
                <button onClick={() => handleMove(p, "up")} disabled={idx === 0} className="p-1 rounded hover:bg-gray-100 disabled:opacity-30"><ChevronUp size={14} /></button>
                <button onClick={() => handleMove(p, "down")} disabled={idx === sorted.length - 1} className="p-1 rounded hover:bg-gray-100 disabled:opacity-30"><ChevronDown size={14} /></button>
              </div>
              <button onClick={() => openEdit(p)} className="p-2 rounded-lg hover:bg-gray-100 text-gray-500 transition-colors"><Pencil size={15} /></button>
              <button onClick={() => handleDelete(p.id)} disabled={deletingId === p.id} className="p-2 rounded-lg hover:bg-red-50 text-red-400 transition-colors disabled:opacity-50"><Trash2 size={15} /></button>
            </div>
          ))}
        </div>
      )}

      {showForm && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/40 p-4">
          <div className="bg-white rounded-2xl w-full max-w-md shadow-2xl p-6 max-h-[90vh] overflow-y-auto">
            <div className="flex items-center justify-between mb-5">
              <h2 className="text-lg font-bold">{editingId ? "팝업 수정" : "팝업 추가"}</h2>
              <button onClick={closeForm} className="p-1.5 rounded-lg hover:bg-gray-100"><X size={18} /></button>
            </div>
            <div className="space-y-4">
              <div>
                <label className="block text-sm font-medium text-gray-700 mb-1">제목 *</label>
                <input
                  value={form.title}
                  onChange={(e) => setForm((f) => ({ ...f, title: e.target.value }))}
                  placeholder="팝업 제목"
                  className="w-full border border-gray-200 rounded-xl px-3.5 py-2.5 text-sm focus:outline-none focus:ring-2 focus:ring-brand-400"
                />
              </div>
              <div>
                <label className="block text-sm font-medium text-gray-700 mb-1">이미지 *</label>
                <ImageInput value={form.imageUrl} onChange={(url) => setForm((f) => ({ ...f, imageUrl: url }))} />
              </div>
              <div>
                <label className="block text-sm font-medium text-gray-700 mb-1">링크 URL (선택)</label>
                <input
                  value={form.linkUrl}
                  onChange={(e) => setForm((f) => ({ ...f, linkUrl: e.target.value }))}
                  placeholder="https://... (없으면 빈칸)"
                  className="w-full border border-gray-200 rounded-xl px-3.5 py-2.5 text-sm focus:outline-none focus:ring-2 focus:ring-brand-400"
                />
              </div>
              <div>
                <label className="block text-sm font-medium text-gray-700 mb-1">순서</label>
                <input
                  type="number"
                  value={form.order}
                  onChange={(e) => setForm((f) => ({ ...f, order: parseInt(e.target.value) || 0 }))}
                  className="w-full border border-gray-200 rounded-xl px-3.5 py-2.5 text-sm focus:outline-none focus:ring-2 focus:ring-brand-400"
                />
              </div>
              <div className="flex items-center gap-2">
                <input
                  type="checkbox"
                  id="isActive"
                  checked={form.isActive}
                  onChange={(e) => setForm((f) => ({ ...f, isActive: e.target.checked }))}
                  className="w-4 h-4 accent-brand-500"
                />
                <label htmlFor="isActive" className="text-sm text-gray-700">활성화</label>
              </div>
            </div>
            {error && <p className="text-red-500 text-sm mt-3">{error}</p>}
            <div className="flex gap-2 mt-5">
              <button onClick={closeForm} className="flex-1 border border-gray-200 rounded-xl py-2.5 text-sm font-medium text-gray-600 hover:bg-gray-50 transition-colors">취소</button>
              <button
                onClick={handleSave}
                disabled={saving}
                className="flex-1 bg-brand-600 hover:bg-brand-700 text-white font-semibold rounded-xl py-2.5 text-sm transition-colors disabled:opacity-50"
              >
                {saving ? "저장 중..." : "저장"}
              </button>
            </div>
          </div>
        </div>
      )}
    </div>
  );
}
