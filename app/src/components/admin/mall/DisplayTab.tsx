"use client";

import { useState } from "react";
import { Plus } from "lucide-react";
import { api, Badge, Btn, Card, ErrorNote, Field, ImageInput, inputCls, Modal, useResource } from "./shared";

type Banner = { id: string; position: string; title: string; subtitle: string | null; imageUrl: string; mobileImageUrl: string | null; linkUrl: string | null; sortOrder: number; isActive: boolean; startAt: string | null; endAt: string | null };
type Ex = { id: string; title: string; subtitle: string | null; bannerUrl: string | null; productIds: string[]; sortOrder: number; isActive: boolean };
const POS: Record<string, string> = { MAIN: "메인 상단", STRIP: "중간 띠", CATEGORY: "카테고리" };
const d10 = (s: string | null) => (s ? s.slice(0, 16) : "");

export default function DisplayTab() {
  const banners = useResource<{ banners: Banner[] }>("banners");
  const exs = useResource<{ exhibitions: Ex[] }>("exhibitions");
  const products = useResource<{ products: { id: string; name: string; thumbnail: string | null }[] }>("products", { page: 1 });
  const [b, setB] = useState<Partial<Banner> | null>(null);
  const [e, setE] = useState<Partial<Ex> | null>(null);
  const [err, setErr] = useState("");
  const save = async (resource: string, body: any, done: () => void) => {
    try {
      await api(resource, { method: body.id ? "PATCH" : "POST", body });
      done();
    } catch (x) {
      setErr((x as Error).message);
    }
  };
  const del = async (resource: string, id: string, done: () => void) => {
    if (!confirm("삭제할까요?")) return;
    await api(resource, { method: "DELETE", query: { id } }).catch((x) => setErr(x.message));
    done();
  };
  return (
    <div className="space-y-4">
      <ErrorNote error={banners.error || exs.error || err} />
      <Card title="배너" actions={<Btn onClick={() => setB({ position: "MAIN", isActive: true, sortOrder: 0 })}><Plus className="h-4 w-4" />배너 추가</Btn>}>
        <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-3">
          {banners.data?.banners.map((x) => (
            <button key={x.id} onClick={() => setB(x)} className="overflow-hidden rounded-xl border border-gray-200 text-left">
              {/* eslint-disable-next-line @next/next/no-img-element */}
              <img src={x.imageUrl} alt="" className="aspect-[21/9] w-full bg-gray-100 object-cover" />
              <div className="p-3">
                <p className="line-clamp-1 text-sm font-semibold text-gray-900">{x.title}</p>
                <p className="mt-1 flex gap-1"><Badge tone="blue">{POS[x.position] ?? x.position}</Badge>{!x.isActive && <Badge>숨김</Badge>}{x.endAt && <Badge tone="pink">~{d10(x.endAt).slice(5, 10)}</Badge>}</p>
              </div>
            </button>
          ))}
        </div>
        {banners.data?.banners.length === 0 && <p className="py-8 text-center text-sm text-gray-500">배너가 없으면 몰 메인 상단이 비어 보여요.</p>}
      </Card>
      <Card title="기획전" actions={<Btn onClick={() => setE({ isActive: true, productIds: [], sortOrder: 0 })}><Plus className="h-4 w-4" />기획전 추가</Btn>}>
        {exs.data?.exhibitions.map((x) => (
          <button key={x.id} onClick={() => setE(x)} className="flex w-full items-center justify-between border-b border-gray-100 py-3 text-left">
            <span><b className="text-sm text-gray-900">{x.title}</b> <span className="text-xs text-gray-500">상품 {x.productIds.length}개</span></span>
            {!x.isActive && <Badge>숨김</Badge>}
          </button>
        ))}
        {exs.data?.exhibitions.length === 0 && <p className="py-8 text-center text-sm text-gray-500">메인에 보여줄 상품 묶음을 만들어 주세요. (예: 이번 주 크루 픽)</p>}
      </Card>

      {b && (
        <Modal title={b.id ? "배너 수정" : "배너 추가"} onClose={() => setB(null)}>
          <div className="space-y-3">
            <Field label="위치">
              <select className={inputCls} value={b.position} onChange={(ev) => setB({ ...b, position: ev.target.value })}>
                {Object.entries(POS).map(([k, v]) => <option key={k} value={k}>{v}</option>)}
              </select>
            </Field>
            <Field label="제목" hint="줄바꿈은 그대로 보여요"><textarea rows={2} className={`${inputCls} h-auto py-2`} value={b.title ?? ""} onChange={(ev) => setB({ ...b, title: ev.target.value })} /></Field>
            <Field label="부제목"><input className={inputCls} value={b.subtitle ?? ""} onChange={(ev) => setB({ ...b, subtitle: ev.target.value })} /></Field>
            <ImageInput label="PC 이미지 (가로 21:8 권장)" value={b.imageUrl ?? ""} onChange={(v) => setB({ ...b, imageUrl: v })} />
            <ImageInput label="모바일 이미지 (4:3 권장, 선택)" value={b.mobileImageUrl ?? ""} onChange={(v) => setB({ ...b, mobileImageUrl: v })} />
            <Field label="이동 주소" hint="예) /mall/products?cat=..."><input className={inputCls} value={b.linkUrl ?? ""} onChange={(ev) => setB({ ...b, linkUrl: ev.target.value })} /></Field>
            <div className="grid grid-cols-2 gap-2">
              <Field label="시작"><input type="datetime-local" className={inputCls} value={d10(b.startAt ?? null)} onChange={(ev) => setB({ ...b, startAt: ev.target.value || null })} /></Field>
              <Field label="종료"><input type="datetime-local" className={inputCls} value={d10(b.endAt ?? null)} onChange={(ev) => setB({ ...b, endAt: ev.target.value || null })} /></Field>
            </div>
            <Field label="순서"><input className={inputCls} inputMode="numeric" value={b.sortOrder ?? 0} onChange={(ev) => setB({ ...b, sortOrder: Number(ev.target.value) || 0 })} /></Field>
            <label className="flex items-center gap-2 text-sm"><input type="checkbox" className="h-4 w-4 accent-[#0050c8]" checked={b.isActive !== false} onChange={(ev) => setB({ ...b, isActive: ev.target.checked })} />보이기</label>
          </div>
          <div className="mt-5 flex justify-between">
            {b.id ? <Btn variant="danger" onClick={() => del("banners", b.id!, () => { setB(null); banners.reload(); })}>삭제</Btn> : <span />}
            <Btn onClick={() => save("banners", b, () => { setB(null); banners.reload(); })}>저장</Btn>
          </div>
        </Modal>
      )}
      {e && (
        <Modal title={e.id ? "기획전 수정" : "기획전 추가"} onClose={() => setE(null)} wide>
          <div className="space-y-3">
            <Field label="제목"><input className={inputCls} value={e.title ?? ""} onChange={(ev) => setE({ ...e, title: ev.target.value })} /></Field>
            <Field label="부제목"><input className={inputCls} value={e.subtitle ?? ""} onChange={(ev) => setE({ ...e, subtitle: ev.target.value })} /></Field>
            <ImageInput label="기획전 배너(선택)" value={e.bannerUrl ?? ""} onChange={(v) => setE({ ...e, bannerUrl: v })} />
            <div>
              <p className="mb-1 text-xs font-semibold text-gray-700">상품 고르기 (누른 순서대로 진열 · 최근 상품 30개)</p>
              <div className="grid max-h-64 grid-cols-2 gap-1.5 overflow-y-auto sm:grid-cols-3">
                {products.data?.products.map((p) => {
                  const idx = (e.productIds ?? []).indexOf(p.id);
                  return (
                    <button key={p.id} onClick={() => setE({ ...e, productIds: idx >= 0 ? e.productIds!.filter((x) => x !== p.id) : [...(e.productIds ?? []), p.id] })} className={`flex items-center gap-2 rounded-lg border p-1.5 text-left text-xs ${idx >= 0 ? "border-[#0050c8] bg-[#eff5ff]" : "border-gray-200"}`}>
                      {idx >= 0 && <span className="rounded bg-[#0050c8] px-1 text-[10px] font-bold text-white">{idx + 1}</span>}
                      <span className="line-clamp-2 text-gray-800">{p.name}</span>
                    </button>
                  );
                })}
              </div>
            </div>
            <Field label="순서"><input className={inputCls} inputMode="numeric" value={e.sortOrder ?? 0} onChange={(ev) => setE({ ...e, sortOrder: Number(ev.target.value) || 0 })} /></Field>
            <label className="flex items-center gap-2 text-sm"><input type="checkbox" className="h-4 w-4 accent-[#0050c8]" checked={e.isActive !== false} onChange={(ev) => setE({ ...e, isActive: ev.target.checked })} />보이기</label>
          </div>
          <div className="mt-5 flex justify-between">
            {e.id ? <Btn variant="danger" onClick={() => del("exhibitions", e.id!, () => { setE(null); exs.reload(); })}>삭제</Btn> : <span />}
            <Btn onClick={() => save("exhibitions", e, () => { setE(null); exs.reload(); })}>저장</Btn>
          </div>
        </Modal>
      )}
    </div>
  );
}
