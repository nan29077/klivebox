"use client";

import { useSave } from "@/components/shared/useSave";
import { useState, useRef } from "react";
import { Plus, Pencil, Trash2, X, Pin, Upload, Link as LinkIcon, Paperclip } from "lucide-react";

interface Notice {
  id: number;
  title: string;
  content: string;
  imageUrl: string | null;
  fileUrl: string | null;
  fileName: string | null;
  isActive: boolean;
  isPinned: boolean;
  createdAt: string;
  updatedAt: string;
}

interface NoticeManagerProps {
  initialNotices: Notice[];
}

const EMPTY_FORM = {
  title: "",
  content: "",
  imageUrl: "",
  imageTab: "url" as "url" | "file",
  fileUrl: "",
  fileName: "",
  isActive: true,
  isPinned: false,
};

function ImageInput({ value, onChange }: { value: string; onChange: (url: string) => void }) {
  const [tab, setTab] = useState<"url" | "file">("url");
  const [uploading, setUploading] = useState(false);
  const [err, setErr] = useState("");
  const fileRef = useRef<HTMLInputElement>(null);

  async function handleFile(e: React.ChangeEvent<HTMLInputElement>) {
    const file = e.target.files?.[0];
    if (!file) return;
    setUploading(true); setErr("");
    try {
      const fd = new FormData();
      fd.append("file", file);
      const res = await fetch("/api/admin/upload?type=notice", { method: "POST", body: fd });
      const data = await res.json();
      if (!res.ok) { setErr(data.error || "업로드 실패"); return; }
      onChange(data.url);
    } catch { setErr("업로드 오류"); }
    finally { setUploading(false); if (fileRef.current) fileRef.current.value = ""; }
  }

  return (
    <div>
      <div className="flex rounded-lg overflow-hidden border border-gray-200 mb-2 text-xs">
        {(["url", "file"] as const).map((t) => (
          <button key={t} type="button" onClick={() => setTab(t)}
            className={`flex-1 flex items-center justify-center gap-1.5 py-1.5 font-medium transition-colors ${tab === t ? "bg-brand-600 text-white tone-on" : "bg-white text-gray-500 hover:bg-gray-50"}`}>
            {t === "url" ? <><LinkIcon size={11} /> URL 입력</> : <><Upload size={11} /> 파일 업로드</>}
          </button>
        ))}
      </div>
      {tab === "url" ? (
        <input value={value} onChange={(e) => onChange(e.target.value)} placeholder="https://..."
          className="w-full border border-gray-200 rounded-xl px-3 py-2 text-sm focus:outline-none focus:ring-2 focus:ring-brand-400" />
      ) : (
        <div onClick={() => fileRef.current?.click()}
          className="w-full border-2 border-dashed border-gray-200 rounded-xl px-3 py-3 text-sm text-center text-gray-400 cursor-pointer hover:border-brand-400 transition-colors">
          {uploading ? "업로드 중..." : "클릭하여 이미지 선택 (jpg/png/gif/webp)"}
          <input ref={fileRef} type="file" accept="image/jpeg,image/png,image/gif,image/webp" onChange={handleFile} className="hidden" />
        </div>
      )}
      {err && <p className="text-red-500 text-xs mt-1">{err}</p>}
      {value && <div className="mt-2 rounded-xl overflow-hidden bg-gray-100 h-24"><img src={value} alt="" className="w-full h-full object-cover" /></div>}
    </div>
  );
}

function FileInput({ value, fileName, onChange }: { value: string; fileName: string; onChange: (url: string, name: string) => void }) {
  const [uploading, setUploading] = useState(false);
  const [err, setErr] = useState("");
  const fileRef = useRef<HTMLInputElement>(null);

  async function handleFile(e: React.ChangeEvent<HTMLInputElement>) {
    const file = e.target.files?.[0];
    if (!file) return;
    setUploading(true); setErr("");
    try {
      const fd = new FormData();
      fd.append("file", file);
      const res = await fetch("/api/admin/upload?type=notice-file", { method: "POST", body: fd });
      const data = await res.json();
      if (!res.ok) { setErr(data.error || "업로드 실패"); return; }
      onChange(data.url, data.fileName || file.name);
    } catch { setErr("업로드 오류"); }
    finally { setUploading(false); if (fileRef.current) fileRef.current.value = ""; }
  }

  return (
    <div>
      <div onClick={() => fileRef.current?.click()}
        className="w-full border-2 border-dashed border-gray-200 rounded-xl px-3 py-3 text-sm text-center text-gray-400 cursor-pointer hover:border-brand-400 transition-colors">
        {uploading ? "업로드 중..." : "클릭하여 첨부파일 선택"}
        <input ref={fileRef} type="file" onChange={handleFile} className="hidden" />
      </div>
      {err && <p className="text-red-500 text-xs mt-1">{err}</p>}
      {value && (
        <div className="mt-2 flex items-center gap-2 text-sm text-blue-600 bg-blue-50 rounded-xl px-3 py-2">
          <Paperclip size={13} />
          <span className="truncate flex-1">{fileName || value}</span>
          <button type="button" onClick={() => onChange("", "")} className="text-gray-400 hover:text-red-400"><X size={13} /></button>
        </div>
      )}
    </div>
  );
}

export default function NoticeManager({ initialNotices }: NoticeManagerProps) {
  const save = useSave();
  const [notices, setNotices] = useState<Notice[]>(initialNotices);
  const [showForm, setShowForm] = useState(false);
  const [editingId, setEditingId] = useState<number | null>(null);
  const [form, setForm] = useState(EMPTY_FORM);
  const [saving, setSaving] = useState(false);
  const [deletingId, setDeletingId] = useState<number | null>(null);
  const [error, setError] = useState("");

  async function reload() {
    const res = await fetch("/api/admin/notices");
    if (res.ok) setNotices(await res.json());
  }

  function openCreate() {
    setEditingId(null);
    setForm(EMPTY_FORM);
    setError("");
    setShowForm(true);
  }

  function openEdit(n: Notice) {
    setEditingId(n.id);
    setForm({
      title: n.title,
      content: n.content,
      imageUrl: n.imageUrl || "",
      imageTab: "url",
      fileUrl: n.fileUrl || "",
      fileName: n.fileName || "",
      isActive: n.isActive,
      isPinned: n.isPinned,
    });
    setError("");
    setShowForm(true);
  }

  function closeForm() { setShowForm(false); setEditingId(null); setError(""); }

  async function handleSave() {
    if (!form.title.trim() || !form.content.trim()) { setError("제목과 내용은 필수입니다."); return; }
    setSaving(true);
    try {
      const body = {
        title: form.title.trim(),
        content: form.content.trim(),
        imageUrl: form.imageUrl.trim() || null,
        fileUrl: form.fileUrl.trim() || null,
        fileName: form.fileName.trim() || null,
        isActive: form.isActive,
        isPinned: form.isPinned,
      };
      const res = editingId
        ? await fetch(`/api/admin/notices/${editingId}`, { method: "PUT", headers: { "Content-Type": "application/json" }, body: JSON.stringify(body) })
        : await fetch("/api/admin/notices", { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify(body) });
      if (!res.ok) { const d = await res.json(); setError(d.error || "저장 실패"); return; }
      closeForm();
      await reload();
    } finally { setSaving(false); }
  }

  async function handleDelete(id: number) {
    if (!confirm("공지사항을 삭제하시겠습니까?")) return;
    setDeletingId(id);
    try { await save(`/api/admin/notices/${id}`, "DELETE", undefined, "삭제하지 못했어요. 잠시 뒤 다시 시도해 주세요."); await reload(); }
    finally { setDeletingId(null); }
  }

  return (
    <div className="max-w-5xl mx-auto">
      <div className="flex items-center justify-between gap-3 mb-6">
        <div>
          <h1 className="text-2xl font-bold text-gray-900">공지사항 관리</h1>
          <p className="text-sm text-gray-500 mt-1">셀러 대시보드에 표시되는 공지사항을 관리합니다.</p>
        </div>
        <button onClick={openCreate} className="flex shrink-0 items-center gap-2 whitespace-nowrap bg-brand-600 hover:bg-brand-700 text-white font-semibold px-4 py-2.5 rounded-xl text-sm transition-colors">
          <Plus size={16} /> 공지 추가
        </button>
      </div>

      {notices.length === 0 ? (
        <div className="rounded-2xl border border-gray-100 bg-gray-50 py-16 text-center">
          <p className="text-gray-400 text-sm">등록된 공지사항이 없습니다.</p>
          <button onClick={openCreate} className="mt-3 text-brand-600 font-semibold text-sm">+ 첫 공지 추가하기</button>
        </div>
      ) : (
        <div className="bg-white rounded-2xl border border-gray-100 overflow-hidden">
          <table className="w-full text-sm">
            <thead className="bg-gray-50 border-b border-gray-100">
              <tr>
                <th className="text-left px-5 py-3 font-semibold text-gray-500 text-xs">제목</th>
                <th className="text-center px-3 py-3 font-semibold text-gray-500 text-xs w-20">상단고정</th>
                <th className="text-center px-3 py-3 font-semibold text-gray-500 text-xs w-20">활성</th>
                <th className="text-right px-3 py-3 font-semibold text-gray-500 text-xs w-28">등록일</th>
                <th className="text-right px-5 py-3 font-semibold text-gray-500 text-xs w-24">관리</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-gray-50">
              {notices.map((n) => (
                <tr key={n.id} className="hover:bg-gray-50/50 transition-colors">
                  <td className="px-5 py-3.5">
                    <div className="flex items-center gap-2">
                      {n.isPinned && <Pin size={12} className="text-brand-500 flex-shrink-0" />}
                      <span className="font-medium text-gray-900 truncate max-w-xs">{n.title}</span>
                      {n.fileUrl && <Paperclip size={11} className="text-gray-400 flex-shrink-0" />}
                    </div>
                    <p className="text-xs text-gray-400 mt-0.5 line-clamp-1 pl-0">{n.content}</p>
                  </td>
                  <td className="px-3 py-3.5 text-center">
                    <span className={`text-xs font-bold px-2 py-0.5 rounded-full ${n.isPinned ? "bg-brand-100 text-brand-700" : "bg-gray-100 text-gray-400"}`}>
                      {n.isPinned ? "고정" : "-"}
                    </span>
                  </td>
                  <td className="px-3 py-3.5 text-center">
                    <span className={`text-xs font-bold px-2 py-0.5 rounded-full ${n.isActive ? "bg-green-100 text-green-700" : "bg-gray-100 text-gray-400"}`}>
                      {n.isActive ? "활성" : "비활성"}
                    </span>
                  </td>
                  <td className="px-3 py-3.5 text-right text-xs text-gray-400">
                    {new Date(n.createdAt).toLocaleDateString("ko-KR")}
                  </td>
                  <td className="px-5 py-3.5 text-right">
                    <div className="flex items-center justify-end gap-1">
                      <button onClick={() => openEdit(n)} className="p-1.5 rounded-lg hover:bg-gray-100 text-gray-500"><Pencil size={14} /></button>
                      <button onClick={() => handleDelete(n.id)} disabled={deletingId === n.id} className="p-1.5 rounded-lg hover:bg-red-50 text-red-400 disabled:opacity-50"><Trash2 size={14} /></button>
                    </div>
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}

      {showForm && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/40 p-4">
          <div className="bg-white rounded-2xl w-full max-w-lg shadow-2xl p-6 max-h-[90vh] overflow-y-auto">
            <div className="flex items-center justify-between mb-5">
              <h2 className="text-lg font-bold">{editingId ? "공지 수정" : "공지 추가"}</h2>
              <button onClick={closeForm} className="p-1.5 rounded-lg hover:bg-gray-100"><X size={18} /></button>
            </div>
            <div className="space-y-4">
              <div>
                <label className="block text-sm font-medium text-gray-700 mb-1">제목 *</label>
                <input value={form.title} onChange={(e) => setForm((f) => ({ ...f, title: e.target.value }))} placeholder="공지 제목"
                  className="w-full border border-gray-200 rounded-xl px-3.5 py-2.5 text-sm focus:outline-none focus:ring-2 focus:ring-brand-400" />
              </div>
              <div>
                <label className="block text-sm font-medium text-gray-700 mb-1">내용 *</label>
                <textarea value={form.content} onChange={(e) => setForm((f) => ({ ...f, content: e.target.value }))} placeholder="공지 내용" rows={5}
                  className="w-full border border-gray-200 rounded-xl px-3.5 py-2.5 text-sm focus:outline-none focus:ring-2 focus:ring-brand-400 resize-none" />
              </div>
              <div>
                <label className="block text-sm font-medium text-gray-700 mb-1">이미지 (선택)</label>
                <ImageInput value={form.imageUrl} onChange={(url) => setForm((f) => ({ ...f, imageUrl: url }))} />
              </div>
              <div>
                <label className="block text-sm font-medium text-gray-700 mb-1">첨부파일 (선택)</label>
                <FileInput
                  value={form.fileUrl}
                  fileName={form.fileName}
                  onChange={(url, name) => setForm((f) => ({ ...f, fileUrl: url, fileName: name }))}
                />
              </div>
              <div className="flex items-center gap-4">
                <label className="flex items-center gap-2 cursor-pointer">
                  <input type="checkbox" checked={form.isPinned} onChange={(e) => setForm((f) => ({ ...f, isPinned: e.target.checked }))} className="w-4 h-4 accent-brand-500" />
                  <span className="text-sm text-gray-700">상단 고정</span>
                </label>
                <label className="flex items-center gap-2 cursor-pointer">
                  <input type="checkbox" checked={form.isActive} onChange={(e) => setForm((f) => ({ ...f, isActive: e.target.checked }))} className="w-4 h-4 accent-brand-500" />
                  <span className="text-sm text-gray-700">활성화</span>
                </label>
              </div>
            </div>
            {error && <p className="text-red-500 text-sm mt-3">{error}</p>}
            <div className="flex gap-2 mt-5">
              <button onClick={closeForm} className="flex-1 border border-gray-200 rounded-xl py-2.5 text-sm font-medium text-gray-600 hover:bg-gray-50 transition-colors">취소</button>
              <button onClick={handleSave} disabled={saving}
                className="flex-1 bg-brand-600 hover:bg-brand-700 text-white font-semibold rounded-xl py-2.5 text-sm transition-colors disabled:opacity-50">
                {saving ? "저장 중..." : "저장"}
              </button>
            </div>
          </div>
        </div>
      )}
    </div>
  );
}
