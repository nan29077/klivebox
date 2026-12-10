"use client";

import { useState } from "react";
import { Plus } from "lucide-react";
import { api, Badge, Btn, Card, ErrorNote, Field, ImageInput, inputCls, Modal, useResource } from "./shared";

type Cat = { id: string; parentId: string | null; name: string; imageUrl: string | null; sortOrder: number; isActive: boolean; sourceKeys: string[]; productCount: number };

export default function CategoriesTab() {
  const { data, error, reload } = useResource<{ categories: Cat[] }>("categories");
  const [edit, setEdit] = useState<Partial<Cat> | null>(null);
  const [err, setErr] = useState("");
  const list = data?.categories ?? [];
  const roots = list.filter((c) => !c.parentId);
  const row = (c: Cat, depth: number) => (
    <div key={c.id} className={`flex items-center justify-between gap-3 border-b border-gray-100 py-2.5 ${depth ? "pl-6" : ""}`}>
      <div className="min-w-0">
        <p className={`text-sm ${depth ? "text-gray-800" : "font-bold text-gray-900"}`}>
          {depth ? "└ " : ""}{c.name} <span className="text-xs font-normal text-gray-500">상품 {c.productCount}</span> {!c.isActive && <Badge>숨김</Badge>}
        </p>
        {c.sourceKeys.length > 0 && <p className="mt-0.5 truncate text-xs text-gray-500">본사 분류 연결: {c.sourceKeys.join(", ")}</p>}
      </div>
      <div className="flex shrink-0 gap-1.5">
        {!depth && <Btn variant="ghost" onClick={() => setEdit({ parentId: c.id, isActive: true, sourceKeys: [] })}>하위 추가</Btn>}
        <Btn variant="ghost" onClick={() => setEdit(c)}>수정</Btn>
      </div>
    </div>
  );
  return (
    <div className="space-y-4">
      <ErrorNote error={error || err} />
      <Card title="카테고리" actions={<Btn onClick={() => setEdit({ parentId: null, isActive: true, sourceKeys: [] })}><Plus className="h-4 w-4" />대분류 추가</Btn>}>
        {roots.map((r) => [row(r, 0), ...list.filter((c) => c.parentId === r.id).map((c) => row(c, 1))])}
        {list.length === 0 && <p className="py-10 text-center text-sm text-gray-500">카테고리를 만들어 주세요. (예: 스킨케어 &gt; 세럼·앰플)</p>}
        <p className="mt-3 text-xs text-gray-500">본사 분류 연결: 본사 상품의 원래 분류 이름(예: &quot;스킨케어&gt;앰플&quot;)을 적어 두면 연동·엑셀 등록 때 이 카테고리로 자동 연결돼요.</p>
      </Card>
      {edit && (
        <CatModal
          value={edit}
          roots={roots}
          onClose={() => setEdit(null)}
          onSaved={() => { setEdit(null); reload(); }}
          onError={setErr}
        />
      )}
    </div>
  );
}

function CatModal({ value, roots, onClose, onSaved, onError }: { value: Partial<Cat>; roots: Cat[]; onClose: () => void; onSaved: () => void; onError: (e: string) => void }) {
  const [f, setF] = useState(value);
  const [keys, setKeys] = useState((value.sourceKeys ?? []).join("\n"));
  const [err, setErr] = useState("");
  const save = async () => {
    try {
      const body = { ...f, sourceKeys: keys.split("\n").map((s) => s.trim()).filter(Boolean) };
      await api("categories", { method: f.id ? "PATCH" : "POST", body });
      onSaved();
    } catch (e) {
      setErr((e as Error).message);
    }
  };
  const remove = async () => {
    if (!f.id || !confirm("카테고리를 지울까요?")) return;
    try {
      await api("categories", { method: "DELETE", query: { id: f.id } });
      onSaved();
    } catch (e) {
      setErr((e as Error).message);
      onError("");
    }
  };
  return (
    <Modal title={f.id ? "카테고리 수정" : "카테고리 추가"} onClose={onClose}>
      <div className="space-y-3">
        <Field label="이름"><input className={inputCls} value={f.name ?? ""} onChange={(e) => setF({ ...f, name: e.target.value })} /></Field>
        <Field label="상위 카테고리">
          <select className={inputCls} value={f.parentId ?? ""} onChange={(e) => setF({ ...f, parentId: e.target.value || null })}>
            <option value="">없음(대분류)</option>
            {roots.filter((r) => r.id !== f.id).map((r) => <option key={r.id} value={r.id}>{r.name}</option>)}
          </select>
        </Field>
        <Field label="순서" hint="작을수록 앞"><input className={inputCls} inputMode="numeric" value={f.sortOrder ?? 0} onChange={(e) => setF({ ...f, sortOrder: Number(e.target.value) || 0 })} /></Field>
        <ImageInput label="아이콘 이미지(선택)" value={f.imageUrl ?? ""} onChange={(v) => setF({ ...f, imageUrl: v })} />
        <Field label="본사 분류 연결" hint="한 줄에 하나씩, 본사 원래 분류 이름"><textarea rows={3} className={`${inputCls} h-auto py-2`} value={keys} onChange={(e) => setKeys(e.target.value)} /></Field>
        <label className="flex items-center gap-2 text-sm"><input type="checkbox" className="h-4 w-4 accent-[#0050c8]" checked={f.isActive !== false} onChange={(e) => setF({ ...f, isActive: e.target.checked })} />몰에 보이기</label>
      </div>
      <ErrorNote error={err} />
      <div className="mt-5 flex justify-between">
        {f.id ? <Btn variant="danger" onClick={remove}>삭제</Btn> : <span />}
        <div className="flex gap-2"><Btn variant="ghost" onClick={onClose}>닫기</Btn><Btn onClick={save}>저장</Btn></div>
      </div>
    </Modal>
  );
}
