"use client";

import { useEffect, useState } from "react";
import { BRAND_ACCOUNTS_ENABLED, BRAND_LABEL } from "@/lib/accountLabels";
import { AlertTriangle, Download, FileSpreadsheet, Plus } from "lucide-react";
import { MarketModal, MarketSetupModal, type MarketView } from "./MarketModals";
import { api, Badge, Btn, Card, ErrorNote, Field, ImageInput, inputCls, Modal, notifyLivePriceBlocked, Pager, useResource, won } from "./shared";

type Option = { label: string; extraPrice: number; soldOut?: boolean };
type Product = {
  id: string; source: string; externalId: string | null; sourceCategory: string | null; categoryId: string | null; name: string; brandName: string | null;
  thumbnail: string | null; images: string[]; description: string | null; options: Option[]; listPrice: number; supplyPrice: number; shippingFee: number; livePrice?: number | null; liveIssue?: string | null; brandUserId?: string | null;
  stock: number | null; isActive: boolean; isSoldOut: boolean; sortOrder: number; margin: { margin: number; marginRate: number; warn: boolean };
  market?: MarketView | null; memberPrice?: number; marketIssue?: string | null;
};
type Cat = { id: string; parentId: string | null; name: string };
const SOURCE: Record<string, string> = { API: "본사 연동", MANUAL: "직접 등록", EXCEL: "엑셀" };

export default function ProductsTab() {
  const [q, setQ] = useState("");
  const [query, setQuery] = useState({ page: 1, q: "", cat: "", unmapped: "" });
  const { data, error, reload } = useResource<{ total: number; page: number; take: number; products: Product[] }>("products", query);
  const cats = useResource<{ categories: Cat[] }>("categories");
  const [edit, setEdit] = useState<Partial<Product> | null>(null);
  const [excel, setExcel] = useState(false);
  const [err, setErr] = useState("");
  // 쿠팡·네이버 최저가(2026-11-23)
  const [marketOf, setMarketOf] = useState<Product | null>(null);
  const [marketSetup, setMarketSetup] = useState(false);
  const [refreshing, setRefreshing] = useState("");
  const refreshPage = async () => {
    const ids = (data?.products ?? []).map((p) => p.id).slice(0, 20);
    if (!ids.length || !confirm(`이 화면 상품 ${ids.length}개의 쿠팡·네이버 최저가를 다시 조회할까요? (네이버는 쇼핑 API, 쿠팡은 파트너스 API 또는 AI 조회 — AI 사용료가 조금씩 나와요. 묶음·용량 다름·리셀러 의심 저가는 자동으로 빼요)\n조회 결과는 '확인 대기'로 저장되고, 상품을 눌러 확인·저장해야 고객 화면에 보여요.`)) return;
    setErr("");
    try {
      // AI 조회가 느려 5개씩 나눠 부른다(요청이 중간에 끊기지 않게)
      const results: { error?: string }[] = [];
      for (let i = 0; i < ids.length; i += 5) {
        setRefreshing(`조회 중… ${i}/${ids.length}`);
        const r = await fetch("/api/admin/mall/market-prices", { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ action: "refresh", ids: ids.slice(i, i + 5) }) });
        const d = await r.json();
        if (!r.ok) throw new Error(d.error || "조회하지 못했어요.");
        results.push(...(d.results ?? []));
      }
      const fails = results.filter((x) => x.error).length;
      setRefreshing(`조회 완료 ${results.length}개 — '확인 대기' 상품을 눌러 확인·저장해 주세요${fails ? ` · 일부 실패 ${fails}개` : ""}`);
      reload();
    } catch (e) {
      setErr((e as Error).message);
      setRefreshing("");
    }
  };
  const catName = (id: string | null) => {
    const c = cats.data?.categories.find((x) => x.id === id);
    if (!c) return null;
    const p = c.parentId ? cats.data?.categories.find((x) => x.id === c.parentId) : null;
    return p ? `${p.name} > ${c.name}` : c.name;
  };
  const quick = async (id: string, patch: Record<string, unknown>) => {
    try {
      await api("products", { method: "PATCH", body: { id, quick: true, ...patch } });
      reload();
    } catch (e) {
      setErr((e as Error).message);
    }
  };

  return (
    <div className="space-y-4">
      <ErrorNote error={error || err} />
      <Card
        title={`상품 ${data?.total ?? 0}개`}
        actions={
          <>
            <Btn variant="ghost" onClick={() => setMarketSetup(true)} data-testid="market-setup">최저가 설정</Btn>
            <Btn variant="ghost" onClick={refreshPage} disabled={!!refreshing && refreshing.endsWith("…")}>이 화면 최저가 조회</Btn>
            <Btn variant="ghost" onClick={() => setExcel(true)}><FileSpreadsheet className="h-4 w-4" />엑셀 대량 등록</Btn>
            <Btn onClick={() => setEdit({ options: [], images: [], isActive: true, listPrice: 0, supplyPrice: 0, shippingFee: 0, stock: null })}><Plus className="h-4 w-4" />상품 등록</Btn>
          </>
        }
      >
        <form onSubmit={(e) => { e.preventDefault(); setQuery({ ...query, page: 1, q }); }} className="mb-4 flex flex-wrap gap-2">
          <input className={`${inputCls} max-w-xs`} value={q} onChange={(e) => setQ(e.target.value)} placeholder="상품명·브랜드·상품코드" />
          <select className={`${inputCls} max-w-[200px]`} value={query.unmapped ? "__none" : query.cat} onChange={(e) => setQuery({ ...query, page: 1, cat: e.target.value === "__none" ? "" : e.target.value, unmapped: e.target.value === "__none" ? "1" : "" })}>
            <option value="">전체 카테고리</option>
            <option value="__none">카테고리 미연결</option>
            {cats.data?.categories.map((c) => <option key={c.id} value={c.id}>{catName(c.id)}</option>)}
          </select>
          <Btn variant="ghost" type="submit">검색</Btn>
        </form>
        <div className="overflow-x-auto">
          {refreshing && <p className="mb-2 text-xs font-semibold text-[#0050c8]">{refreshing}</p>}
          <table className="w-full min-w-[1020px] text-sm">
            <thead>
              <tr className="border-b border-gray-200 text-left text-xs text-gray-600">
                <th className="py-2 pr-2">상품</th><th className="pr-2">카테고리</th><th className="pr-2 text-right">정상가 / 공급가</th><th className="pr-2 text-right">쿠팡·네이버 최저가</th><th className="pr-2 text-right">최저 마진</th><th className="pr-2 text-center">재고</th><th className="pr-2 text-center">진열</th><th className="text-center">품절</th>
              </tr>
            </thead>
            <tbody>
              {data?.products.map((p) => (
                <tr key={p.id} className="border-b border-gray-100 align-middle">
                  <td className="py-2.5 pr-2">
                    <button onClick={() => setEdit(p)} className="flex items-center gap-2.5 text-left">
                      <span className="h-11 w-11 shrink-0 overflow-hidden rounded-lg bg-gray-100">
                        {/* eslint-disable-next-line @next/next/no-img-element */}
                        {p.thumbnail && <img src={p.thumbnail} alt="" className="h-full w-full object-cover" />}
                      </span>
                      <span className="min-w-0">
                        <span className="line-clamp-1 font-medium text-gray-900">{p.name}</span>
                        <span className="text-xs text-gray-500">{p.brandName ?? ""} · {SOURCE[p.source]}{p.externalId ? ` · ${p.externalId}` : ""}{p.options.length ? ` · 옵션 ${p.options.length}` : ""}</span>
                      </span>
                    </button>
                  </td>
                  <td className="pr-2 text-xs">
                    <select className="h-8 max-w-[170px] rounded-md border border-gray-300 bg-white px-1.5 text-xs text-gray-900" value={p.categoryId ?? ""} onChange={(e) => quick(p.id, { categoryId: e.target.value })}>
                      <option value="">미연결{p.sourceCategory ? ` (${p.sourceCategory})` : ""}</option>
                      {cats.data?.categories.map((c) => <option key={c.id} value={c.id}>{catName(c.id)}</option>)}
                    </select>
                  </td>
                  <td className="pr-2 text-right">
                    <div className="font-semibold text-gray-900">{won(p.listPrice)}</div>
                    <div className="text-xs text-gray-500">{won(p.supplyPrice)}</div>
                    {p.livePrice != null && (
                      <div className={`mt-0.5 inline-flex items-center gap-1 text-[11px] font-semibold ${p.liveIssue ? "text-[#c2185b]" : "text-gray-600"}`} title={p.liveIssue ?? undefined}>
                        {p.liveIssue && <AlertTriangle className="h-3 w-3" />}라이브 {won(p.livePrice)}
                      </div>
                    )}
                  </td>
                  <td className="pr-2 text-right">
                    <button type="button" onClick={() => setMarketOf(p)} className="text-right text-[11px] leading-5 hover:underline" title={p.marketIssue ?? "최저가 보기·조회·수정"} data-testid="market-cell">
                      {p.market ? (
                        <>
                          <span className="block text-gray-700">쿠팡 {p.market.coupang ? won(p.market.coupang.price) : "-"}</span>
                          <span className="block text-gray-700">네이버 {p.market.naver ? won(p.market.naver.price) : "-"}</span>
                          {(p.market.coupang?.pending || p.market.naver?.pending) && <span className="block font-semibold text-[#c2185b]">확인 대기</span>}
                          {p.marketIssue && <span className="inline-flex items-center gap-1 font-semibold text-[#c2185b]"><AlertTriangle className="h-3 w-3" />회원가 확인</span>}
                        </>
                      ) : (
                        <span className="font-semibold text-[#0050c8]">조회·입력</span>
                      )}
                    </button>
                  </td>
                  <td className="pr-2 text-right">
                    <span className={`inline-flex items-center gap-1 text-xs font-semibold ${p.margin.warn ? "text-[#c2185b]" : "text-gray-700"}`}>
                      {p.margin.warn && <AlertTriangle className="h-3.5 w-3.5" />}{won(p.margin.margin)} ({p.margin.marginRate}%)
                    </span>
                  </td>
                  <td className="pr-2 text-center text-xs text-gray-700">{p.stock ?? "∞"}</td>
                  <td className="pr-2 text-center"><input type="checkbox" className="h-4 w-4 accent-[#0050c8]" checked={p.isActive} onChange={(e) => quick(p.id, { isActive: e.target.checked })} aria-label="진열" /></td>
                  <td className="text-center"><input type="checkbox" className="h-4 w-4 accent-[#c2185b]" checked={p.isSoldOut} onChange={(e) => quick(p.id, { isSoldOut: e.target.checked })} aria-label="품절" /></td>
                </tr>
              ))}
            </tbody>
          </table>
          {data?.products.length === 0 && <p className="py-12 text-center text-sm text-gray-500">상품이 없어요. 직접 등록하거나 엑셀로 올려 주세요.</p>}
        </div>
        {data && <Pager page={data.page} total={data.total} take={data.take} onPage={(page) => setQuery({ ...query, page })} />}
        <p className="mt-3 text-xs text-gray-500">쿠팡·네이버 최저가는 상품가 기준(배송비 제외)이고 고객 화면(상품 카드·상세)에 조회 날짜와 함께 항상 보여요. 회원가는 &lsquo;라이브 특가 &lt; 회원가 &lt; 최저가&rsquo; 사이로 정해 주세요(벗어나면 빨간 표시). 최저 마진 = 가장 큰 할인과 수익을 모두 뺀 뒤 공급가를 뺀 금액. 빨간색은 손해 또는 최소 마진 미만이에요. 본사 API 연동은 규격을 받으면 연결해요.</p>
      </Card>
      {edit && <ProductModal value={edit} cats={cats.data?.categories ?? []} catName={catName} onClose={() => setEdit(null)} onSaved={() => { setEdit(null); reload(); }} />}
      {excel && <ExcelModal onClose={() => setExcel(false)} onDone={reload} />}
      {marketOf && <MarketModal p={{ id: marketOf.id, name: marketOf.name, market: marketOf.market, chain: [{ label: "라이브 특가", price: marketOf.livePrice ?? null }, { label: "회원가(기본 할인)", price: marketOf.memberPrice ?? 0 }] }} onClose={() => setMarketOf(null)} onSaved={() => { setMarketOf(null); reload(); }} />}
      {marketSetup && <MarketSetupModal onClose={() => setMarketSetup(false)} />}
    </div>
  );
}

function ProductModal({ value, cats, catName, onClose, onSaved }: { value: Partial<Product>; cats: Cat[]; catName: (id: string | null) => string | null; onClose: () => void; onSaved: () => void }) {
  const [f, setF] = useState<Partial<Product>>(value);
  const [optText, setOptText] = useState((value.options ?? []).map((o) => `${o.label}:${o.extraPrice}${o.soldOut ? ":품절" : ""}`).join("\n"));
  const [imgText, setImgText] = useState((value.images ?? []).join("\n"));
  const [err, setErr] = useState("");
  const [busy, setBusy] = useState(false);
  // 공급 바이어(브랜드사) 목록 — 고르면 이 상품 매출이 그 바이어와 위 계정(총판·파트너)에 잡힌다 (2026-11-23)
  const [brands, setBrands] = useState<{ userId: string; name: string }[]>([]);
  useEffect(() => {
    if (!BRAND_ACCOUNTS_ENABLED) return;
    api<{ brands: { userId: string; name: string }[] }>("brands").then((r) => setBrands(r.brands ?? [])).catch(() => setBrands([]));
  }, []);
  const set = (k: keyof Product, v: unknown) => setF({ ...f, [k]: v });
  const save = async () => {
    setBusy(true);
    setErr("");
    try {
      const options = optText.split("\n").map((l) => l.trim()).filter(Boolean).map((l) => {
        const [label, extra, so] = l.split(":");
        return { label: label.trim(), extraPrice: Number(extra) || 0, soldOut: so?.trim() === "품절" };
      });
      const body = { ...f, brandUserId: f.brandUserId ?? "", options, images: imgText.split("\n").map((s) => s.trim()).filter(Boolean) };
      await api("products", { method: f.id ? "PATCH" : "POST", body });
      onSaved();
    } catch (e) {
      setErr((e as Error).message);
    } finally {
      setBusy(false);
    }
  };
  const remove = async () => {
    if (!f.id || !confirm("이 상품을 삭제할까요? 주문 이력이 있으면 판매 중지로 바뀌어요.")) return;
    await api("products", { method: "DELETE", query: { id: f.id } }).catch((e) => setErr(e.message));
    onSaved();
  };
  return (
    <Modal title={f.id ? "상품 수정" : "상품 등록"} onClose={onClose} wide>
      <div className="grid gap-3 md:grid-cols-2">
        <Field label="상품명 *"><input className={inputCls} value={f.name ?? ""} onChange={(e) => set("name", e.target.value)} /></Field>
        <Field label="브랜드"><input className={inputCls} value={f.brandName ?? ""} onChange={(e) => set("brandName", e.target.value)} /></Field>
        {/* K 라이브 박스·K 브랜드몰은 본사가 직접 등록 — 공급 바이어(브랜드사) 연결 없음(2026-11-23) */}
        {BRAND_ACCOUNTS_ENABLED && (
        <Field label={`공급 ${BRAND_LABEL}`} hint={`${BRAND_LABEL}(브랜드사) 계정을 고르면 이 상품 매출이 그 ${BRAND_LABEL}와 위 계정(총판·파트너) 실적·수익에 잡혀요`}>
          <select className={inputCls} value={f.brandUserId ?? ""} onChange={(e) => set("brandUserId", e.target.value)} data-testid="product-brand">
            <option value="">연결 안 함</option>
            {brands.map((b) => <option key={b.userId} value={b.userId}>{b.name}</option>)}
          </select>
        </Field>
        )}
        <Field label="카테고리">
          <select className={inputCls} value={f.categoryId ?? ""} onChange={(e) => set("categoryId", e.target.value)}>
            <option value="">선택 안 함</option>
            {cats.map((c) => <option key={c.id} value={c.id}>{catName(c.id)}</option>)}
          </select>
        </Field>
        <Field label="진열 순서" hint="작을수록 앞"><input className={inputCls} inputMode="numeric" value={f.sortOrder ?? 0} onChange={(e) => set("sortOrder", e.target.value)} /></Field>
        <Field label="정상가(원) *" hint="일반 회원 판매가. 크루는 여기서 할인"><input className={inputCls} inputMode="numeric" value={f.listPrice ?? ""} onChange={(e) => set("listPrice", e.target.value)} /></Field>
        <Field label="공급가(원) *" hint="본사 공급 단가"><input className={inputCls} inputMode="numeric" value={f.supplyPrice ?? ""} onChange={(e) => set("supplyPrice", e.target.value)} /></Field>
        <Field label="라이브 특가(원)" hint="라이브 판매가. 폐쇄몰 회원가(가장 큰 할인 적용)가 이보다 낮으면 저장이 막혀요. 비우면 없음"><input className={inputCls} inputMode="numeric" value={f.livePrice ?? ""} onChange={(e) => set("livePrice", e.target.value === "" ? "" : e.target.value)} /></Field>
        {f.liveIssue && <p className="md:col-span-2 -mt-1 text-xs font-medium text-[#c2185b]">{f.liveIssue}</p>}
        <Field label="배송비(원)" hint="0이면 기본 배송비"><input className={inputCls} inputMode="numeric" value={f.shippingFee ?? 0} onChange={(e) => set("shippingFee", e.target.value)} /></Field>
        <Field label="재고" hint="비우면 재고 관리 안 함"><input className={inputCls} inputMode="numeric" value={f.stock ?? ""} onChange={(e) => set("stock", e.target.value === "" ? null : e.target.value)} /></Field>
        <div className="md:col-span-2"><ImageInput label="대표 이미지" value={f.thumbnail ?? ""} onChange={(v) => set("thumbnail", v)} /></div>
        <Field label="추가 이미지 주소" hint="한 줄에 하나씩"><textarea rows={3} className={`${inputCls} h-auto py-2`} value={imgText} onChange={(e) => setImgText(e.target.value)} /></Field>
        <Field label="옵션" hint="한 줄에 하나 · 이름:추가금(:품절)  예) 핑크:5000"><textarea rows={3} className={`${inputCls} h-auto py-2`} value={optText} onChange={(e) => setOptText(e.target.value)} /></Field>
        <div className="md:col-span-2">
          <Field label="상세 설명" hint="글 또는 HTML(이미지 태그 가능)"><textarea rows={6} className={`${inputCls} h-auto py-2`} value={f.description ?? ""} onChange={(e) => set("description", e.target.value)} /></Field>
        </div>
        <label className="flex items-center gap-2 text-sm"><input type="checkbox" className="h-4 w-4 accent-[#0050c8]" checked={f.isActive !== false} onChange={(e) => set("isActive", e.target.checked)} />진열하기</label>
        <label className="flex items-center gap-2 text-sm"><input type="checkbox" className="h-4 w-4 accent-[#c2185b]" checked={!!f.isSoldOut} onChange={(e) => set("isSoldOut", e.target.checked)} />품절</label>
      </div>
      <ErrorNote error={err} />
      <div className="mt-5 flex justify-between gap-2">
        {f.id ? <Btn variant="danger" onClick={remove}>삭제</Btn> : <span />}
        <div className="flex gap-2"><Btn variant="ghost" onClick={onClose}>닫기</Btn><Btn onClick={save} disabled={busy}>저장</Btn></div>
      </div>
    </Modal>
  );
}

function ExcelModal({ onClose, onDone }: { onClose: () => void; onDone: () => void }) {
  const [file, setFile] = useState<File | null>(null);
  const [res, setRes] = useState<any>(null);
  const [err, setErr] = useState("");
  const [busy, setBusy] = useState(false);
  const send = async (dryRun: boolean) => {
    if (!file) return;
    setBusy(true);
    setErr("");
    try {
      const fd = new FormData();
      fd.append("file", file);
      if (dryRun) fd.append("dryRun", "1");
      const r = await fetch("/api/admin/mall/upload", { method: "POST", body: fd });
      const d = await r.json();
      if (!r.ok) throw new Error(d.error || "업로드 실패");
      setRes(d);
      const liveErrors = (d.errors ?? []).filter((x: string) => x.includes("라이브 특가"));
      if (liveErrors.length) notifyLivePriceBlocked(liveErrors.slice(0, 5).join("\n"));
      if (!d.dryRun) onDone();
    } catch (e) {
      setErr((e as Error).message);
    } finally {
      setBusy(false);
    }
  };
  return (
    <Modal title="엑셀 대량 등록" onClose={onClose}>
      <ol className="space-y-1 text-sm text-gray-700">
        <li>1. 양식을 내려받아 상품을 채워요. 상품코드가 같으면 기존 상품이 수정돼요.</li>
        <li>2. 먼저 검사해서 오류와 카테고리 미연결을 확인해요.</li>
        <li>3. 문제가 없으면 등록해요.</li>
      </ol>
      <a href="/api/admin/mall/upload" className="mt-3 inline-flex items-center gap-1 text-sm font-semibold text-[#0050c8]"><Download className="h-4 w-4" />양식 내려받기</a>
      <input type="file" accept=".xlsx,.xls,.csv" className="mt-4 block w-full text-sm" onChange={(e) => { setFile(e.target.files?.[0] ?? null); setRes(null); }} />
      <ErrorNote error={err} />
      {res && (
        <div className="mt-4 rounded-xl bg-gray-50 p-4 text-sm text-gray-800">
          <p>정상 {res.total}행 · 새로 등록 {res.create} · 수정 {res.update}{!res.dryRun && <b className="ml-2 text-[#0050c8]">등록 완료 {res.done}건</b>}</p>
          {res.errors?.length > 0 && <div className="mt-2 max-h-32 overflow-y-auto text-xs text-[#c2185b]">{res.errors.map((e: string) => <p key={e}>{e}</p>)}</div>}
          {res.unmapped?.length > 0 && <p className="mt-2 text-xs text-gray-600">카테고리 미연결 분류: {res.unmapped.join(", ")} — 카테고리 탭의 연결표에 추가하면 자동 연결돼요(등록 후에도 목록에서 바꿀 수 있어요).</p>}
        </div>
      )}
      <div className="mt-5 flex justify-end gap-2">
        <Btn variant="ghost" onClick={() => send(true)} disabled={!file || busy}>검사하기</Btn>
        <Btn onClick={() => send(false)} disabled={!file || busy || !res?.dryRun || res.errors?.length > 0}>등록하기</Btn>
      </div>
    </Modal>
  );
}
