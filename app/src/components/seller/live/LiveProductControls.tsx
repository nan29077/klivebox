"use client";

import { roomFetch } from "@/lib/live/roomClient";
import { useEffect, useState } from "react";
import { ArrowDown, ArrowUp, Eye, EyeOff, Hash, Loader2, Plus, Radio, X } from "lucide-react";
import HexNumBadge from "@/components/shared/HexNumBadge";
import ProductImage from "@/components/shared/ProductImage";
import { Button } from "@/components/ui/Button";
import { Modal } from "@/components/ui/Modal";
import { formatPrice } from "@/lib/format";
import QuickLiveProductModal, { type QuickCreatedProduct } from "./QuickLiveProductModal";

type Product = Pick<QuickCreatedProduct, "id" | "name" | "thumbnail" | "basePrice"> & {
  saleState?: "ON" | "SOLD_OUT" | "ENDED" | "WAIT";
};
type SavedRow = { saleState?: Product["saleState"]; product: Product; livePrice: number | null; isVisible: boolean; isActive: boolean };
type Draft = {
  products: Product[];
  initialProducts: { id: string; visible: boolean; price: number | null; active: boolean }[];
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
      id: row.product.id, visible: row.isVisible, price: row.livePrice ?? null, active: row.isActive,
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
        ...prev.initialProducts.map(row => featured ? { ...row, active: false } : row),
        { id: product.id, visible: true, price: Number(price) || null, active: featured },
      ],
      ids: [...prev.ids, product.id],
      prices: { ...prev.prices, [product.id]: price },
      visible: { ...prev.visible, [product.id]: true },
      initialFeatured: featured ? product.id : prev.initialFeatured,
      featured: featured ? product.id : prev.featured,
    }));
    onChanged(featured ? "새 상품을 시청 화면에 띄웠어요." : "방송 상품 목록에 추가했어요.", product);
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
        description="순서와 노출 설정은 상품 업데이트를 누르면 반영돼요."
        size="lg" bodyClassName="bg-gray-50 px-3 py-3 sm:px-5"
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
            {canRegister && (
              <button type="button" data-testid="quick-product-manage" onClick={() => setQuick(true)}
                className="flex min-h-12 w-full flex-wrap items-center justify-center gap-x-2 gap-y-0.5 rounded-xl border border-dashed border-brand-300 bg-brand-50 px-3 py-2 text-brand-800">
                <span className="inline-flex items-center gap-1 text-sm font-bold"><Plus size={16} />빠른 상품 등록</span>
                <span className="text-xs text-brand-700">등록 즉시 방송에 추가돼요</span>
              </button>
            )}
            <ProductList draft={draft} isLive={isLive} change={patch => setDraft({ ...draft, ...patch })} />
          </fieldset>
        ) : !error && <Loader2 className="mx-auto my-10 animate-spin text-brand-600" aria-label="상품을 불러오는 중" />}
      </Modal>
      {quick && <QuickLiveProductModal open liveId={liveId} isLive={isLive} onCreated={added} onClose={manage ? () => setQuick(false) : close} />}
    </>
  );
}

function ProductList({ draft, isLive, change }: { draft: Draft; isLive: boolean; change: (patch: Partial<Draft>) => void }) {
  const { products, ids, prices, visible, featured } = draft;
  const byId = new Map(products.map(p => [p.id, p]));
  const available = products.filter(p => !ids.includes(p.id));
  function move(index: number, offset: number) {
    const next = [...ids];
    next.splice(index + offset, 0, ...next.splice(index, 1));
    change({ ids: next });
  }
  const arrow = "flex h-9 w-9 shrink-0 items-center justify-center rounded-lg border border-gray-200 text-gray-700 hover:bg-gray-50 disabled:opacity-30";
  return (
    <>
      <ol className="space-y-2" aria-label="방송 상품 순서">
        {ids.map((id, index) => {
          const product = byId.get(id)!;
          const shown = visible[id] !== false;
          const active = featured === id;
          const number = index + 1;
          return (
            <li key={id} className="space-y-2 rounded-xl border border-gray-200 bg-white p-3 shadow-sm">
              <div className="flex items-center gap-2">
                <HexNumBadge size={26} fontSize={12} className="shrink-0">{number}</HexNumBadge>
                <ProductImage src={product.thumbnail} alt="" className="h-11 w-11 shrink-0 rounded-lg object-cover" />
                <div className="min-w-0 flex-1">
                  <p className="line-clamp-2 break-all text-sm font-semibold leading-snug text-gray-900" title={product.name}>{product.name}</p>
                  <p className="mt-0.5 whitespace-nowrap text-xs font-medium tabular-nums text-gray-600">{formatPrice(product.basePrice)}</p>
                  {product.saleState && product.saleState !== "ON" && (
                    <p className="mt-1 text-xs font-semibold text-red-700">{product.saleState === "SOLD_OUT" ? "품절" : product.saleState === "WAIT" ? "방송 시작 후 구매" : "판매 종료"}</p>
                  )}
                </div>
                <button type="button" aria-label={`${number}번 방송에서 제외`} className="-mr-1 shrink-0 rounded-lg p-2 text-gray-500 hover:bg-red-50 hover:text-red-600"
                  onClick={() => change({ ids: ids.filter(pid => pid !== id), featured: active ? null : featured })}><X size={17} /></button>
              </div>
              <div className="flex items-center gap-1.5">
                <label className="mr-1 flex h-9 min-w-0 flex-1 items-center gap-1 rounded-lg border border-gray-200 px-2 text-xs text-gray-600 focus-within:border-brand-500">
                  <span className="shrink-0 font-medium">특가</span>
                  <input inputMode="numeric" aria-label={`${number}번 방송 특가`} value={prices[id] ?? ""} placeholder="선택"
                    className="min-w-0 flex-1 bg-transparent text-right text-base font-semibold tabular-nums text-gray-900 outline-none placeholder:text-xs placeholder:font-normal sm:text-sm"
                    onChange={e => change({ prices: { ...prices, [id]: e.target.value.replace(/\D/g, "") } })} />
                  원
                </label>
                <button type="button" aria-label={`${number}번 위로 이동`} className={arrow} disabled={index === 0} onClick={() => move(index, -1)}><ArrowUp size={16} /></button>
                <button type="button" aria-label={`${number}번 아래로 이동`} className={arrow} disabled={index === ids.length - 1} onClick={() => move(index, 1)}><ArrowDown size={16} /></button>
              </div>
              <div className={isLive ? "grid grid-cols-2 gap-2" : "grid"}>
                <button type="button" aria-pressed={shown} onClick={() => change({ visible: { ...visible, [id]: !shown }, featured: active ? null : featured })}
                  className="flex h-9 items-center justify-center gap-1 rounded-lg border border-gray-200 bg-gray-50 text-xs font-bold text-gray-600 aria-pressed:border-emerald-200 aria-pressed:bg-emerald-50 aria-pressed:text-emerald-700">
                  {shown ? <Eye size={14} /> : <EyeOff size={14} />}{shown ? "노출 켜짐" : "노출 꺼짐"}
                </button>
                {isLive && (
                  <button type="button" aria-pressed={active} disabled={!shown} onClick={() => change({ featured: active ? null : id })}
                    className="flex h-9 items-center justify-center gap-1 rounded-lg border border-gray-200 text-xs font-bold text-gray-700 disabled:opacity-40 aria-pressed:border-brand-200 aria-pressed:bg-brand-50 aria-pressed:text-brand-700">
                    <Radio size={15} />{active ? (draft.initialFeatured === id ? "소개 중" : "소개 예정") : "지금 소개"}
                  </button>
                )}
              </div>
            </li>
          );
        })}
      </ol>
      <div className="overflow-hidden rounded-xl border border-gray-200 bg-white">
        <h3 className="px-3 py-2.5 text-sm font-bold text-gray-800">기존 상품 추가</h3>
        {available.length === 0 && <p className="px-3 pb-3 text-xs text-gray-500">추가할 기존 상품이 없어요.</p>}
        {available.map(p => (
          <button key={p.id} type="button" onClick={() => change({ ids: [...ids, p.id] })}
            className="flex w-full items-center gap-2.5 border-t border-gray-100 p-3 text-left hover:bg-brand-50">
            <ProductImage src={p.thumbnail} alt="" className="h-10 w-10 shrink-0 rounded-lg object-cover" />
            <span className="min-w-0 flex-1">
              <span className="line-clamp-2 break-all text-sm font-medium text-gray-800">{p.name}</span>
              <span className="block text-xs text-gray-600">{formatPrice(p.basePrice)}</span>
            </span>
            <Plus size={16} className="shrink-0 text-brand-600" />
          </button>
        ))}
      </div>
    </>
  );
}
