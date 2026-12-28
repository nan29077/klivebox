"use client";

import { roomFetch } from "@/lib/live/roomClient";
import { useEffect, useState, useRef } from "react";
import { ArrowDown, ArrowUp, Eye, EyeOff, Hash, Loader2, Plus, Radio, Search, X } from "lucide-react";
import HexNumBadge from "@/components/shared/HexNumBadge";
import ProductImage from "@/components/shared/ProductImage";
import { Button } from "@/components/ui/Button";
import { Modal } from "@/components/ui/Modal";
import { formatPrice } from "@/lib/format";
import QuickLiveProductModal, { type QuickCreatedProduct } from "./QuickLiveProductModal";

type Product = Pick<QuickCreatedProduct, "id" | "name" | "thumbnail" | "basePrice"> & {
  saleState?: "ON" | "SOLD_OUT" | "ENDED" | "WAIT";
};
type SavedRow = { sortOrder: number; pastRank?: number; livePriceIssue?: string | null; saleState?: Product["saleState"]; product: Product; livePrice: number | null; isVisible: boolean; isActive: boolean };
type Draft = {
  products: Product[];
  initialProducts: { number: number; pastRank?: number; id: string; visible: boolean; price: number | null; active: boolean }[];
  ids: string[];
  prices: Record<string, string>;
  visible: Record<string, boolean>;
  initialFeatured: string | null;
  featured: string | null;
};
type Props = {
  liveId: string;
  isLive: boolean;
  canRegister: boolean;
  onChanged: (message: string, product?: QuickCreatedProduct) => void;
};

// 시청자용 목록은 숨긴 상품이 빠져 있다. 번호를 저장할 때는 항상 소유자용 전체 목록에서 시작한다.
async function loadDraft(liveId: string, signal: AbortSignal): Promise<Draft> {
  const [detail, catalog] = await Promise.all([
    roomFetch(`/api/live?mode=detail&saleStates=1&liveId=${encodeURIComponent(liveId)}`, { signal, cache: "no-store" }),
    roomFetch("/api/live/products", { signal, cache: "no-store" }),
  ]);
  if (!detail.ok || !catalog.ok) throw new Error("상품 목록을 불러오지 못했어요.");
  const { live } = await detail.json();
  const rows: SavedRow[] = live.products;
  const { products }: { products: Product[] } = await catalog.json();
  const ids = rows.map(row => row.product.id);
  const featured = rows.find(row => row.isActive)?.product.id ?? null;
  return {
    products: [...rows.map(row => ({ ...row.product, saleState: row.saleState })), ...products.filter(p => !ids.includes(p.id))],
    initialProducts: rows.map(row => ({
      number: row.sortOrder + 1, pastRank: row.pastRank, id: row.product.id, visible: row.isVisible, price: row.livePrice ?? null, active: row.isActive,
    })), ids,
    prices: Object.fromEntries(rows.map(row => [row.product.id, String(row.livePrice ?? "")])),
    visible: Object.fromEntries(rows.map(row => [row.product.id, row.isVisible])),
    initialFeatured: featured, featured,
  };
}

export default function LiveProductControls(props: Props) {
  const [dialog, setDialog] = useState<"manage" | "add" | null>(null);
  return (
    <div className="flex flex-wrap items-center gap-1.5" data-testid="live-product-controls">
      <Button variant="secondary" size="sm" className="h-9 gap-1" icon={<Hash size={14} />} onClick={() => setDialog("manage")}>
        상품번호 관리
      </Button>
      {props.isLive && props.canRegister && (
        <Button size="sm" className="h-9 gap-1" icon={<Plus size={15} />} onClick={() => setDialog("add")}>
          상품 추가
        </Button>
      )}
      {dialog && <ProductDialogs {...props} manage={dialog === "manage"} close={() => setDialog(null)} />}
    </div>
  );
}

function ProductDialogs({ liveId, isLive, canRegister, onChanged, manage, close }: Props & { manage: boolean; close: () => void }) {
  const [quick, setQuick] = useState(!manage);
  const [draft, setDraft] = useState<Draft | null>(null);
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState("");

  useEffect(() => {
    if (!manage) return;
    const controller = new AbortController();
    loadDraft(liveId, controller.signal).then(setDraft).catch(() => {
      if (!controller.signal.aborted) setError("상품을 불러오지 못했어요. 창을 닫고 다시 열어 주세요.");
    });
    return () => controller.abort();
  }, [liveId, manage]);

  function added(product: QuickCreatedProduct, price: string, featured: boolean) {
    // 빠른 등록은 이미 저장됐다. 아직 저장하지 않은 순서·특가는 편집 창에만 유지한다.
    setDraft(prev => prev && ({
      ...prev,
      products: [...prev.products, product],
      initialProducts: [
        ...prev.initialProducts.map(row => featured ? { ...row, active: false, pastRank: row.active ? -1 : row.pastRank == null ? undefined : row.pastRank + 1 } : row),
        { number: prev.initialProducts.length + 1, id: product.id, visible: true, price: Number(price) || null, active: featured },
      ],
      ids: [...prev.ids, product.id],
      prices: { ...prev.prices, [product.id]: price },
      visible: { ...prev.visible, [product.id]: true },
      initialFeatured: featured ? product.id : prev.initialFeatured,
      featured: featured ? product.id : prev.featured,
    }));
    onChanged(featured ? "새 상품을 시청 화면에 띄웠어요." : "방송 상품 목록에 추가했어요.", product);
  }

  function applied(id: string, result: Applied, message: string) {
    setDraft(prev => {
      if (!prev) return prev;
      const switched = (prev.initialFeatured ?? "") !== result.current;
      const saved = prev.initialProducts.find(row => row.id === id);
      const rows = saved ? prev.initialProducts : [...prev.initialProducts, {
        id, number: result.number, active: false, price: null, visible: true, pastRank: undefined,
      }];
      const current = result.current || null;
      return {
        ...prev,
        ids: prev.ids.includes(id) ? prev.ids : [...prev.ids, id],
        initialFeatured: current,
        featured: switched ? current : prev.featured,
        initialProducts: rows.map(row => ({
          ...row, active: row.id === current,
          pastRank: !switched ? row.pastRank : row.active ? 0 : row.pastRank == null ? undefined : row.pastRank + 1,
          price: row.id === id ? result.price : row.price,
        })),
        prices: { ...prev.prices, [id]: String(result.price ?? "") },
      };
    });
    onChanged(message);
  }

  async function save() {
    if (!draft || saving) return;
    setSaving(true);
    setError("");
    try {
      const initial = new Map(draft.initialProducts.map(p => [p.id, p]));
      const visible: Record<string, boolean> = {};
      const livePrices: Record<string, string> = {};
      for (const id of draft.ids) {
        const saved = initial.get(id);
        if (saved?.visible !== draft.visible[id]) visible[id] = draft.visible[id] !== false;
        if (String(saved?.price ?? "") !== (draft.prices[id] ?? "")) livePrices[id] = draft.prices[id] ?? "";
      }
      const res = await roomFetch("/api/live", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          action: "update_products", liveId, productIds: draft.ids, initialProducts: draft.initialProducts,
          visible, livePrices,
          featuredProductId: draft.featured !== draft.initialFeatured ? draft.featured : undefined,
        }),
      });
      if (!res.ok) {
        const data = await res.json().catch(() => ({}));
        setError(data.error || "상품을 저장하지 못했어요.");
        return;
      }
      onChanged("방송 상품을 업데이트했어요.");
      close();
    } catch {
      setError("저장하지 못했어요. 잠시 후 다시 시도해 주세요.");
    } finally { setSaving(false); }
  }

  return (
    <>
      <Modal open={manage} title={<>라이브 상품 관리 <span className="ml-1 text-sm text-brand-700">{draft && `${draft.ids.length}개`}</span></>}
        description={isLive ? "소개와 개별 가격 저장은 즉시 반영돼요. 순서와 노출은 상품 업데이트로 저장하세요." : "상품 업데이트를 눌러 변경한 내용을 저장하세요."}
        size="2xl" bodyClassName="bg-gray-50 px-3 pt-0 pb-3 sm:px-5"
        onClose={() => { if (!saving && !quick) close(); }} closeOnEsc={false}
        footer={
          <>
            {error && <p className="mb-2 text-xs text-red-600" role="alert">{error}</p>}
            <div className="flex gap-2">
              <Button variant="secondary" size="lg" onClick={close} disabled={saving}>취소</Button>
              <Button size="lg" className="flex-1 px-2" loading={saving} disabled={!draft} onClick={save}>
                상품 업데이트 {draft && `(${draft.ids.length})`}
              </Button>
            </div>
          </>
        }>
        {draft ? (
          <fieldset disabled={saving || quick} className="min-w-0 space-y-3">
            <BroadcastProducts liveId={liveId} isLive={isLive} draft={draft}
              change={patch => setDraft({ ...draft, ...patch })} onApplied={applied}
              onBusy={setSaving} add={canRegister ? () => setQuick(true) : undefined} />
          </fieldset>
        ) : !error && <Loader2 className="mx-auto my-10 animate-spin text-brand-600" aria-label="상품을 불러오는 중" />}
      </Modal>
      {quick && <QuickLiveProductModal open liveId={liveId} isLive={isLive} onCreated={added} onClose={manage ? () => setQuick(false) : close} />}
    </>
  );
}

type Applied = { number: number; current: string; price: number | null };
type Intent = "feature" | "stop" | "price" | "priceAndFeature";
type ListProps = {
  liveId: string;
  isLive?: boolean;
  rows?: SavedRow[];
  draft?: Draft;
  change?: (patch: Partial<Draft>) => void;
  onApplied: (id: string, result: Applied, message: string) => void;
  onBusy?: (busy: boolean) => void;
  add?: () => void;
  onToggle?: (liveId: string, id: string, visible: boolean) => void;
  visibleLoading?: string | null;
};

export function BroadcastProducts({ liveId, isLive = true, rows = [], draft, change, onApplied, onBusy, add, onToggle, visibleLoading }: ListProps) {
  const [query, setQuery] = useState("");
  const [filter, setFilter] = useState("전체");
  const [editing, setEditing] = useState<{ id: string; value: string; previousPrice: number | null } | null>(null);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const pending = useRef(false);
  const saved = draft?.initialProducts ?? rows.map(row => ({
    id: row.product.id, price: row.livePrice, active: row.isActive, visible: row.isVisible,
    number: row.sortOrder + 1, pastRank: row.pastRank, issue: row.livePriceIssue,
  }));
  const initial = new Map(saved.map(row => [row.id, row]));
  const current = saved.find(row => row.active)?.id ?? "";
  const products = draft?.products ?? rows.map(row => row.product);
  const catalog = new Map(products.map(p => [p.id, p]));
  const ids = draft?.ids ?? saved.map(row => row.id);
  const positions = new Map(ids.map((id, index) => [id, draft ? index : initial.get(id)!.number - 1]));
  const term = query.trim().toLowerCase();
  const match = term.match(/^#?\s*(\d+)\s*번?$/);
  const matches = (id: string) => match
    ? (positions.get(id) ?? -1) + 1 === Number(match[1]) && positions.has(id)
    : catalog.get(id)?.name.toLowerCase().includes(term);
  const visibleIds = ids.filter(id => matches(id) && (
    filter === "전체" || (filter === "소개 중" ? id === current : id !== current && initial.get(id)?.pastRank != null)
  ));
  if (filter === "지난 상품") visibleIds.sort((a, b) => initial.get(a)!.pastRank! - initial.get(b)!.pastRank!);
  const available = draft && filter === "전체" ? products.filter(p => !positions.has(p.id) && matches(p.id)) : [];

  function move(index: number, offset: number) {
    const next = [...ids];
    next.splice(index + offset, 0, ...next.splice(index, 1));
    change?.({ ids: next });
  }

  async function apply(id: string, intent: Intent) {
    if (pending.current || visibleLoading) return;
    const row = initial.get(id);
    const pricing = intent === "price" || intent === "priceAndFeature";
    const value = pricing ? editing?.value : undefined;
    if (pricing && value && Number(value) <= 0) {
      setError("0원은 입력할 수 없어요. 특가를 해제하려면 입력값을 지워 주세요.");
      return;
    }
    pending.current = true;
    setError("");
    setBusy(true);
    onBusy?.(true);
    try {
      const res = await roomFetch("/api/live", {
        method: "POST", headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          action: "manageProduct", liveId, productId: id, intent, current, number: row?.number ?? 0,
          previousPrice: pricing ? editing?.previousPrice : row?.price ?? null,
          price: pricing ? (value ? Number(value) : null) : undefined,
        }),
      });
      const data = await res.json();
      if (!res.ok) { setError(data.error || "상품 변경에 실패했어요."); return; }
      const message = intent === "stop" ? "상품 소개를 종료했어요." : intent === "price"
        ? (data.price == null ? "방송 특가를 해제했어요." : "방송 특가를 저장했어요.")
        : `${data.number}번 상품을 소개하고 있어요.`;
      if (pricing) setEditing(null);
      onApplied(id, data, message);
    } catch { setError("연결을 확인하고 상품을 다시 불러와 주세요."); }
    finally { pending.current = false; setBusy(false); onBusy?.(false); }
  }

  const edit = (id: string) => {
    if (pending.current) return;
    const previousPrice = initial.get(id)?.price ?? null;
    setEditing({ id, previousPrice, value: draft?.prices[id] ?? String(previousPrice ?? "") });
    setError("");
  };
  const closeEditor = () => { if (!busy) { setEditing(null); setError(""); } };
  const selected = editing && catalog.get(editing.id);
  const small = "h-10 px-2 text-xs sm:px-3";
  const arrow = "flex h-9 w-8 shrink-0 items-center justify-center rounded-lg text-gray-600 hover:bg-gray-100 disabled:opacity-30";
  return (
    <div data-testid="broadcast-products" className="min-w-0 space-y-2">
      <div className={`sticky top-0 z-10 space-y-2 py-2 ${draft ? "bg-gray-50" : "bg-white"}`}>
        <div className="flex items-center gap-2">
          <label className="flex h-11 min-w-0 flex-1 items-center gap-2 rounded-xl border border-gray-200 bg-white px-3 focus-within:border-brand-500">
            <Search size={17} className="shrink-0 text-gray-500" />
            <input aria-label="상품명 또는 상품번호 검색" placeholder="상품명 또는 상품번호 검색" value={query}
              onChange={e => setQuery(e.target.value)} className="min-w-0 flex-1 bg-transparent text-sm text-gray-900 outline-none" />
            {query && <button type="button" aria-label="검색어 지우기" onClick={() => setQuery("")}><X size={16} /></button>}
          </label>
        </div>
        <div className="flex flex-wrap items-center gap-1">
          {(isLive ? ["전체", "소개 중", "지난 상품"] : ["전체"]).map(label => (
            <button key={label} type="button" aria-pressed={filter === label} onClick={() => setFilter(label)}
              className="h-9 rounded-full px-3 text-xs font-semibold text-gray-600 aria-pressed:bg-brand-600 aria-pressed:text-white">{label}</button>
          ))}
          <span className="ml-auto text-xs text-gray-500" role="status">{available.length ? "보유 포함 " : ""}{visibleIds.length + available.length}개</span>
        </div>
        {error && !editing && <p role="alert" className="text-xs text-red-600">{error}</p>}
      </div>
      {add && !term && filter === "전체" && (
        <button type="button" data-testid="quick-product-manage" onClick={add}
          className="flex min-h-10 w-full items-center justify-center gap-1 rounded-xl border border-dashed border-brand-300 bg-brand-50 text-sm font-bold text-brand-700">
          <Plus size={16} />빠른 상품 등록
        </button>
      )}
      {!visibleIds.length && !available.length && <p className="py-6 text-center text-sm text-gray-500">{term ? "검색 결과가 없습니다." : "표시할 상품이 없습니다."}</p>}
      <ol className="space-y-2" aria-label="방송 상품 순서">
        {visibleIds.map(id => {
          const index = positions.get(id)!;
          const number = index + 1;
          const product = catalog.get(id)!;
          const row = initial.get(id);
          const shown = draft?.visible[id] ?? row?.visible ?? true;
          const active = isLive && current === id;
          const price = draft ? Number(draft.prices[id]) : row?.price;
          const issue = row && "issue" in row ? row.issue as string : null;
          const canFeature = shown && row?.visible !== false;
          return (
            <li key={id} data-host-product={id}
              className={`rounded-xl border p-2.5 ${active ? "border-brand-200 bg-brand-50" : "border-gray-200 bg-white"}`}>
              <div className="flex flex-wrap items-center gap-2">
                <div className="flex min-w-0 flex-[1_1_150px] sm:flex-[1_1_190px] items-center gap-2">
                  <HexNumBadge size={26} fontSize={12} className="shrink-0">{number}</HexNumBadge>
                  <ProductImage src={product.thumbnail} alt="" className="h-11 w-11 shrink-0 rounded-lg object-cover" />
                  <div className="min-w-0 flex-1">
                    <p className="line-clamp-2 break-words text-sm font-semibold text-gray-900" title={product.name}>{product.name}</p>
                    <div className="mt-0.5 flex flex-wrap items-center gap-x-2 text-xs tabular-nums text-gray-600">
                      {active && <span className="font-bold text-brand-700">소개 중</span>}
                      <span className={price && !issue ? "line-through" : ""}>{formatPrice(product.basePrice)}</span>
                      {!!price && <strong className={issue ? "line-through" : "text-brand-700"}>특가 {formatPrice(price)}</strong>}
                      {product.saleState && product.saleState !== "ON" && <span className="text-red-700">{product.saleState === "SOLD_OUT" ? "품절" : product.saleState === "WAIT" ? "판매 예정" : "판매 종료"}</span>}
                    </div>
                    {issue && <p className="mt-1 text-xs text-amber-700">특가 미적용 · {issue}</p>}
                  </div>
                </div>
                {draft && <div className="ml-auto flex items-center">
                  <button type="button" aria-label={`${number}번 위로 이동`} className={arrow} disabled={!index} onClick={() => move(index, -1)}><ArrowUp size={16} /></button>
                  <button type="button" aria-label={`${number}번 아래로 이동`} className={arrow} disabled={index === ids.length - 1} onClick={() => move(index, 1)}><ArrowDown size={16} /></button>
                  <button type="button" aria-label={`${number}번 방송에서 제외`} className={arrow}
                    onClick={() => change?.({ ids: ids.filter(pid => pid !== id), featured: active ? null : draft.featured })}><X size={16} /></button>
                </div>}
                <div className="flex min-w-0 flex-[1_1_245px] items-center gap-1.5 sm:flex-[0_1_292px]">
                  {(draft || onToggle) && <button type="button" aria-pressed={shown} disabled={busy || !!visibleLoading}
                    onClick={() => draft ? change?.({ visible: { ...draft.visible, [id]: !shown }, featured: active ? null : draft.featured }) : onToggle?.(liveId, id, !shown)}
                    className="inline-flex h-10 flex-1 items-center justify-center gap-1 whitespace-nowrap rounded-xl border border-gray-200 bg-gray-50 px-1.5 text-xs font-semibold text-gray-600 aria-pressed:border-emerald-200 aria-pressed:bg-emerald-50 aria-pressed:text-emerald-700 sm:px-2">
                    {shown ? <Eye size={13} /> : <EyeOff size={13} />}{shown ? "노출 켜짐" : "노출 꺼짐"}
                  </button>}
                  {isLive && <>
                    <Button size="sm" variant="secondary" className={small + " flex-1"} disabled={busy || !!visibleLoading} onClick={() => edit(id)}>가격 수정</Button>
                    <Button size="sm" variant={active ? "secondary" : "primary"} className={small + " flex-1"} aria-pressed={active}
                      disabled={busy || !!visibleLoading || !canFeature} title={active ? "소개 종료" : "지금 소개"}
                      onClick={() => apply(id, active ? "stop" : "feature")}>
                      <Radio size={14} className="hidden sm:block" />{active ? "소개 종료" : row ? "지금 소개" : "추가 후 소개"}
                    </Button>
                  </>}
                  {!isLive && draft && <label className="flex h-10 min-w-0 flex-1 items-center gap-1 rounded-lg border bg-white px-2 text-xs">
                    특가<input inputMode="numeric" aria-label={`${number}번 방송 특가`} value={draft.prices[id] ?? ""} placeholder="선택" className="min-w-0 flex-1 text-right"
                      onChange={e => change?.({prices:{...draft.prices,[id]:e.target.value.replace(/\D/g,"")}})} />원
                  </label>}
                </div>
              </div>
            </li>
          );
        })}
      </ol>
      {!!available.length && <>
        <h3 className="pt-3 text-sm font-bold text-gray-800">기존 상품 추가 · {available.length}개</h3>
        {available.map(p => (
          <div key={p.id} className="flex flex-wrap items-center gap-2 rounded-xl border border-gray-200 bg-white p-2.5">
            <div className="flex min-w-0 flex-[1_1_200px] items-center gap-2">
              <ProductImage src={p.thumbnail} alt="" className="h-10 w-10 shrink-0 rounded-lg object-cover" />
              <div className="min-w-0">
                <p className="line-clamp-2 break-words text-sm font-medium text-gray-900">{p.name}</p>
                <span className="text-xs text-gray-600">{formatPrice(p.basePrice)}</span>
              </div>
            </div>
            <div className="flex flex-1 items-center gap-1.5">
              <Button size="sm" variant="secondary" className={small + " flex-1"} onClick={() => change?.({ ids: [...ids, p.id] })}>목록 추가</Button>
              {isLive && !initial.has(p.id) && <>
                <Button size="sm" variant="secondary" className={small + " flex-1"} onClick={() => edit(p.id)}>가격 수정</Button>
                <Button size="sm" className={small + " flex-1"} onClick={() => apply(p.id, "feature")}>추가 후 소개</Button>
              </>}
            </div>
          </div>
        ))}
      </>}
      {editing && selected && (
        <Modal open onClose={closeEditor} title="가격 수정" size="sm" closeOnEsc={!busy}>
          <div className="space-y-4">
            <div className="flex items-center gap-3">
              <ProductImage src={selected.thumbnail} alt="" className="h-12 w-12 shrink-0 rounded-lg object-cover" />
              <div className="min-w-0">
                <p className="break-all text-sm font-bold text-gray-900">{selected.name}</p>
                <p className="mt-1 text-xs text-gray-600">판매가 {formatPrice(selected.basePrice)} · 현재 특가 {editing.previousPrice ? formatPrice(editing.previousPrice) : "없음"}</p>
              </div>
            </div>
            <label className="block text-sm font-semibold text-gray-800">
              방송 특가
              <span className="mt-1 flex h-12 items-center gap-2 rounded-xl border border-brand-300 px-3 focus-within:ring-2 focus-within:ring-brand-200">
                <input type="text" inputMode="numeric" aria-label="방송 특가" placeholder="특가 없음" disabled={busy}
                  value={editing.value} onChange={e => { setError(""); setEditing({ ...editing, value: e.target.value.replace(/\D/g, "") }); }}
                  className="min-w-0 flex-1 bg-transparent text-right text-base font-bold outline-none" />원
                {editing.value && <button type="button" disabled={busy} aria-label="특가 지우기" onClick={() => setEditing({ ...editing, value: "" })}><X size={16} /></button>}
              </span>
            </label>
            <p className="text-xs leading-relaxed text-gray-600">판매가보다 낮게 입력하세요. 비워 두면 특가가 해제됩니다. 기본 판매가는 그대로 유지됩니다.</p>
            {error && <p role="alert" className="text-sm text-red-600">{error}</p>}
            <div className="flex flex-wrap gap-2">
              {initial.has(editing.id) && <Button variant="secondary" className="flex-1 px-2" disabled={busy}
                onClick={() => apply(editing.id, "price")}>가격 저장</Button>}
              {initial.get(editing.id)?.visible !== false && draft?.visible[editing.id] !== false && (
                <Button className="flex-1 px-2" disabled={busy} onClick={() => apply(editing.id, "priceAndFeature")}>
                  {initial.has(editing.id) ? "저장 후 바로 소개" : "저장하고 방송에 추가·소개"}
                </Button>
              )}
            </div>
          </div>
        </Modal>
      )}
    </div>
  );
}
