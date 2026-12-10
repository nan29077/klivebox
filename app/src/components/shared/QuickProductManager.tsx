"use client";
import { CREW_LABEL } from "@/lib/accountLabels";
import ProductGuideNote from "@/components/seller/ProductGuideNote";

import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import {
  Loader2,
  Plus,
  Pencil,
  Trash2,
  Package,
  Boxes,
  Users,
  UserCheck,
  Check,
  X,
  AlertTriangle,
  CreditCard,
  Truck,
  ListFilter,
} from "lucide-react";
import { useAppDialog } from "@/components/shared/AppDialog";
import { Button } from "@/components/ui/Button";
import { Switch } from "@/components/ui/Switch";
import { EmptyState, LoadingState } from "@/components/ui/States";
import { useToast } from "@/components/ui/Toast";
import { formatPrice } from "@/lib/format";
import ProductOptionEditor from "@/components/shared/ProductOptionEditor";
import QuickProductFanSelector, { type QuickFan } from "@/components/shared/QuickProductFanSelector";
import {
  PRODUCT_INPUT_MODE,
  PRODUCT_INPUT_MODE_OPTIONS,
  QUICK_ORDER_TYPE,
  QUICK_ORDER_TYPE_OPTIONS,
  productInputModeDesc,
  productInputModeLabel,
  quickOrderTypeLabel,
  parseQuickProductOptions,
  validateOptionDraft,
  type ProductInputMode,
  type QuickOrderType,
  type QuickProductOption,
} from "@/lib/quickProduct";

export interface QuickProduct {
  id: string;
  name: string;
  price: number;
  orderType: QuickOrderType;
  isAllFans: boolean;
  useStock: boolean;
  stock: number;
  shippingFee: number;
  shipSeparately: boolean;
  maxQty: number;
  /** 평생번호 구매링크 번호 (문자로 "3번" 하면 이 번호로 찾는다). 옛 상품은 없을 수 있다 */
  linkNo?: number | null;
  sortOrder: number;
  isActive: boolean;
  fans: QuickFan[];
  createdAt: string;
  /** 상품 옵션 (예: 색상, 사이즈). 없으면 빈 배열 */
  options: QuickProductOption[];
}

const won = (n: number) => formatPrice(Number(n) || 0);

/** 가격 입력 — 숫자만 남기고 앞자리 0 을 정리한다 (화면에는 천 단위 쉼표) */
const onlyDigits = (raw: string) =>
  raw.replace(/[^0-9]/g, "").replace(/^0+(?=\d)/, "").slice(0, 8);

export interface Draft {
  name: string;
  price: string;
  orderType: QuickOrderType;
  isAllFans: boolean;
  useStock: boolean;
  stock: string;
  /** 배송비 — 빈 값이면 0(배송비 없음) */
  shippingFee: string;
  /** 단독 배송 — 다른 상품과 배송비가 합쳐지지 않는다 */
  shipSeparately: boolean;
  /** 1인 최대 구매수량 — 빈 값이면 1 */
  maxQty: string;
  fanIds: string[];
  /** 상품 옵션 편집 중인 상태 */
  options: QuickProductOption[];
}

export const emptyDraft = (): Draft => ({
  name: "",
  price: "",
  orderType: QUICK_ORDER_TYPE.ALL,
  isAllFans: true,
  useStock: false,
  stock: "",
  shippingFee: "",
  shipSeparately: false,
  // 방송 판매는 1개가 기본이다. 여러 개 파는 상품만 셀러가 올려 준다.
  maxQty: "1",
  fanIds: [],
  options: [],
});

/**
 * 간편 상품 설정(내부 이름: 주문서 상품 · QuickProduct) — 셀러 관리 화면.
 *
 * 셀러가 NONE / TEXT / QUICK 세 가지 중 하나를 직접 고른다.
 *  - NONE  : 구매자 주문서에 상품명 입력 칸이 표시되지 않는다
 *  - TEXT  : 구매자가 닉네임 아래에 상품명을 직접 적는다
 *  - QUICK : 셀러가 등록해 둔 상품을 구매자가 드롭다운으로 고른다
 */
export default function QuickProductManager({ fans, initialMode }: { fans: QuickFan[]; initialMode?: ProductInputMode }) {
  const { appConfirm } = useAppDialog();
  const toast = useToast();

  // DB에서 가져온 초기값이 있으면 그것을 쓴다 — 없으면 로드 전 잠깐 NONE 이 표시되는 버그 방지
  const [mode, setMode] = useState<ProductInputMode>(initialMode ?? PRODUCT_INPUT_MODE.NONE);
  const [products, setProducts] = useState<QuickProduct[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [modeBusy, setModeBusy] = useState(false);

  const [adding, setAdding] = useState(false);
  const addFormRef = useRef<HTMLDivElement>(null);
  const [draft, setDraft] = useState<Draft>(emptyDraft);
  const [saving, setSaving] = useState(false);

  const [editingId, setEditingId] = useState<string | null>(null);
  const [editDraft, setEditDraft] = useState<Draft>(emptyDraft);
  const [busyId, setBusyId] = useState<string | null>(null);

  // 저장 결과 안내 — 공용 토스트
  const flash = useCallback((m: string) => toast.success(m), [toast]);

  const load = useCallback(async () => {
    setLoading(true);
    try {
      const res = await fetch("/api/seller/quick-products", { cache: "no-store" });
      const data = await res.json();
      if (!res.ok) throw new Error(data.error || "불러오지 못했습니다.");
      setMode(data.mode);
      setProducts(data.products || []);
      setError(null);
    } catch (e: any) {
      setError(e.message || "불러오지 못했습니다.");
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    load();
  }, [load]);

  // ── 모드 선택 ──────────────────────────────────────────────────
  const selectMode = async (next: ProductInputMode) => {
    if (modeBusy || loading || next === mode) return;
    setModeBusy(true);
    setError(null);
    try {
      const res = await fetch("/api/seller/quick-products/mode", {
        method: "PATCH",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ productInputMode: next }),
      });
      const data = await res.json();
      if (!res.ok) throw new Error(data.error || "설정 변경에 실패했습니다.");
      setMode(data.mode);
      flash(`${productInputModeLabel(data.mode)}(으)로 바뀌었습니다.`);
    } catch (e: any) {
      setError(e.message);
    } finally {
      setModeBusy(false);
    }
  };

  // ── 입력 검증 (등록·수정 공용) ─────────────────────────────────
  // ── 조건부 무료배송 기준액 ───────────────────────────────────
  // 한 주문서의 상품금액이 이 값 이상이면 '함께 보냄' 배송비를 받지 않는다.
  // 빈 값이면 조건부 무료를 쓰지 않는다(0 을 저장하면 전부 공짜가 되므로 서버에서 막는다).
  const [freeThreshold, setFreeThreshold] = useState("");
  const [freeSaved, setFreeSaved] = useState("");
  const [freeBusy, setFreeBusy] = useState(false);

  useEffect(() => {
    let alive = true;
    fetch("/api/seller/shipping-settings", { cache: "no-store" })
      .then((r) => (r.ok ? r.json() : Promise.reject(new Error("load failed"))))
      .then((d) => {
        if (!alive) return;
        const v = Number(d?.freeShippingThreshold);
        const text = Number.isFinite(v) && v > 0 ? String(v) : "";
        setFreeThreshold(text);
        setFreeSaved(text);
      })
      // 설정을 못 읽어도 상품 관리는 그대로 쓸 수 있어야 한다 — 조용히 넘어간다.
      .catch(() => {});
    return () => {
      alive = false;
    };
  }, []);

  const saveFreeThreshold = async () => {
    setFreeBusy(true);
    setError(null);
    try {
      const res = await fetch("/api/seller/shipping-settings", {
        method: "PATCH",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ freeShippingThreshold: freeThreshold === "" ? null : Number(freeThreshold) }),
      });
      const data = await res.json();
      if (!res.ok) throw new Error(data.error || "저장에 실패했습니다.");
      const v = Number(data?.freeShippingThreshold);
      const text = Number.isFinite(v) && v > 0 ? String(v) : "";
      setFreeThreshold(text);
      setFreeSaved(text);
      flash(text ? `${Number(text).toLocaleString("ko-KR")}원 이상 무료배송으로 설정했습니다.` : "조건부 무료배송을 껐습니다.");
    } catch (e: any) {
      setError(e.message);
    } finally {
      setFreeBusy(false);
    }
  };

  const validate = validateDraft;

  // ── 등록 ──────────────────────────────────────────────────────
  const create = async () => {
    const msg = validate(draft);
    if (msg) {
      setError(msg);
      return;
    }
    setError(null);
    setSaving(true);
    try {
      const res = await fetch("/api/seller/quick-products", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          name: draft.name.trim(),
          price: Number(draft.price),
          orderType: draft.orderType,
          isAllFans: draft.isAllFans,
          useStock: draft.useStock,
          stock: draft.useStock ? Number(draft.stock || 0) : 0,
          shippingFee: Number(draft.shippingFee || 0),
          shipSeparately: draft.shipSeparately,
          maxQty: Number(draft.maxQty || 1),
          buyerUserIds: draft.isAllFans ? [] : draft.fanIds,
          options: draft.options.length > 0 ? draft.options : null,
        }),
      });
      const data = await res.json();
      if (!res.ok) throw new Error(data.error || "등록에 실패했습니다.");
      setProducts((prev) => [...prev, data.product]);
      setDraft(emptyDraft());
      setAdding(false);
      flash("상품이 등록되었습니다.");
    } catch (e: any) {
      setError(e.message);
    } finally {
      setSaving(false);
    }
  };

  // ── 수정 ──────────────────────────────────────────────────────
  const startEdit = (p: QuickProduct) => {
    setAdding(false);
    setError(null);
    setEditingId(p.id);
    setEditDraft({
      name: p.name,
      price: String(p.price),
      orderType: p.orderType,
      isAllFans: p.isAllFans,
      useStock: p.useStock,
      stock: p.useStock ? String(p.stock) : "",
      shippingFee: p.shippingFee > 0 ? String(p.shippingFee) : "",
      shipSeparately: p.shipSeparately === true,
      maxQty: String(p.maxQty || 1),
      fanIds: p.fans.map((f) => f.userId),
      options: p.options ?? [],
    });
  };

  const saveEdit = async (p: QuickProduct) => {
    const msg = validate(editDraft);
    if (msg) {
      setError(msg);
      return;
    }
    setError(null);
    setBusyId(p.id);
    try {
      // 상품 정보 먼저 저장 → 공개 대상은 전용 엔드포인트에서 통째로 교체한다.
      const res = await fetch(`/api/seller/quick-products/${encodeURIComponent(p.id)}`, {
        method: "PATCH",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          name: editDraft.name.trim(),
          price: Number(editDraft.price),
          orderType: editDraft.orderType,
          useStock: editDraft.useStock,
          ...(editDraft.useStock ? { stock: Number(editDraft.stock || 0) } : {}),
          shippingFee: Number(editDraft.shippingFee || 0),
          shipSeparately: editDraft.shipSeparately,
          maxQty: Number(editDraft.maxQty || 1),
          options: editDraft.options.length > 0 ? editDraft.options : null,
        }),
      });
      const data = await res.json();
      if (!res.ok) throw new Error(data.error || "수정에 실패했습니다.");

      const fansRes = await fetch(`/api/seller/quick-products/${encodeURIComponent(p.id)}/fans`, {
        method: "PUT",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          isAllFans: editDraft.isAllFans,
          buyerUserIds: editDraft.isAllFans ? [] : editDraft.fanIds,
        }),
      });
      const fansData = await fansRes.json();
      if (!fansRes.ok) throw new Error(fansData.error || "공개 대상 저장에 실패했습니다.");

      setProducts((prev) =>
        prev.map((row) =>
          row.id === p.id
            ? { ...row, ...data.product, isAllFans: fansData.isAllFans, fans: fansData.fans }
            : row,
        ),
      );
      setEditingId(null);
      flash("상품이 수정되었습니다.");
    } catch (e: any) {
      setError(e.message);
    } finally {
      setBusyId(null);
    }
  };

  // ── 사용 여부 / 삭제 ───────────────────────────────────────────
  const toggleActive = async (p: QuickProduct) => {
    setBusyId(p.id);
    setError(null);
    try {
      const res = await fetch(`/api/seller/quick-products/${encodeURIComponent(p.id)}`, {
        method: "PATCH",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ isActive: !p.isActive }),
      });
      const data = await res.json();
      if (!res.ok) throw new Error(data.error || "변경에 실패했습니다.");
      setProducts((prev) => prev.map((row) => (row.id === p.id ? { ...row, ...data.product } : row)));
    } catch (e: any) {
      setError(e.message);
    } finally {
      setBusyId(null);
    }
  };

  const remove = async (p: QuickProduct) => {
    const ok = await appConfirm({
      title: "상품을 삭제할까요?",
      message: `${p.name}\n\n이미 제출된 주문서의 기록은 그대로 남습니다.`,
      type: "warning",
      confirmText: "삭제",
      cancelText: "취소",
    });
    if (!ok) return;
    setBusyId(p.id);
    setError(null);
    try {
      const res = await fetch(`/api/seller/quick-products/${encodeURIComponent(p.id)}`, {
        method: "DELETE",
      });
      const data = await res.json().catch(() => ({}));
      if (!res.ok) throw new Error(data.error || "삭제에 실패했습니다.");
      setProducts((prev) => prev.filter((row) => row.id !== p.id));
      flash("상품이 삭제되었습니다.");
    } catch (e: any) {
      setError(e.message);
    } finally {
      setBusyId(null);
    }
  };

  // 등록 폼을 열면 폼 첫 줄로 스크롤한다 — 모바일 시트에서는 목록 맨 아래에서 열려
  // 상품명·가격·옵션 칸이 화면 밖에 있어 등록 폼이 안 보이는 것처럼 느껴졌다.
  useEffect(() => {
    if (adding) addFormRef.current?.scrollIntoView({ behavior: "smooth", block: "start" });
  }, [adding]);

  const activeCount = useMemo(() => products.filter((p) => p.isActive).length, [products]);

  return (
    <div className="space-y-4">
      <ProductGuideNote
        id="seller-quick-products"
        title="여기 상품 = 간편 상품(주문서 선택용)"
        showTypeGuide={false}
        rows={[
          { label: "구매자에게", text: <>주문서의 상품 고르기(상품 등록 방식이 &lsquo;간편 상품 선택&rsquo;일 때)와 평생번호 구매링크에 나와요.</> },
          {
            label: "여기 없는 상품",
            text: (
              <>
                셀러샵에 진열하는 <b>간편 상품(마이샵 진열용)</b>은 상품 관리 &gt; 간편 상품 탭에서 따로 등록해요.
                서로 다른 목록이라 한쪽에 등록해도 다른 쪽에 나오지 않아요.
              </>
            ),
          },
        ]}
        links={[{ href: "/seller/products?tab=direct", label: "마이샵 진열용 간편 상품" }]}
      />

      {/* 모드 선택 — 레이블·설명은 관리자 화면과 같은 말을 쓴다 */}
      <div className="rounded-2xl border border-brand-200 bg-brand-50/60 p-4">
        <div className="flex items-start justify-between gap-3">
          <div className="min-w-0">
            <p className="text-[14px] font-bold text-gray-900">상품 등록 방식</p>
            <div className="flex items-center gap-1.5 mt-1.5 flex-wrap">
              <span className="text-[11px] text-gray-400 font-semibold">현재</span>
              <span className="px-2 py-0.5 rounded-full bg-gray-900 text-white text-[11px] font-bold">
                {loading ? "..." : productInputModeLabel(mode)}
              </span>
            </div>
            <p className="text-[12px] text-gray-500 mt-1.5 leading-relaxed">
              {loading ? "" : productInputModeDesc(mode)}
            </p>
          </div>
          {modeBusy && (
            <Loader2 size={14} className="animate-spin text-brand-500 flex-none mt-1" />
          )}
        </div>

        {/* 세 가지 방식 중 하나를 직접 고른다 */}
        <div className="grid grid-cols-1 sm:grid-cols-3 gap-2 mt-3">
          {PRODUCT_INPUT_MODE_OPTIONS.map((opt) => {
            const on = mode === opt.value;
            return (
              <button
                key={opt.value}
                type="button"
                aria-pressed={on}
                disabled={modeBusy || loading}
                onClick={() => selectMode(opt.value)}
                className={`text-left rounded-xl border px-3 py-2.5 transition-colors disabled:opacity-60 disabled:cursor-not-allowed ${
                  on
                    ? "bg-white border-brand-400 ring-1 ring-brand-300"
                    : "bg-white/50 border-gray-200 hover:bg-white hover:border-brand-200"
                }`}
              >
                <p className="flex items-center gap-1 text-[12px] font-bold text-gray-800">
                  {on && <Check size={12} className="text-brand-500" strokeWidth={2.6} />}
                  {opt.label}
                </p>
                <p className="text-[10.5px] text-gray-400 leading-snug mt-0.5">{opt.desc}</p>
              </button>
            );
          })}
        </div>
      </div>

      {error && (
        <p className="text-[13px] text-red-500 font-semibold flex items-center gap-1">
          <AlertTriangle size={14} strokeWidth={2} /> {error}
        </p>
      )}

      {/*
        배송 설정과 등록 상품은 '간편 상품 선택' 일 때만 쓰는 화면이다 —
        상품명 미입력·직접 입력을 고른 셀러에게는 등록할 상품 자체가 없으므로 감춘다.
      */}
      {mode === PRODUCT_INPUT_MODE.QUICK && (
        <>
          {/* ─── 배송 설정 ───────────────────────────────────────────
              상품별 배송비는 각 상품에서 정하고, 여기서는 "얼마 이상이면 무료" 만 정한다. */}
          <div className="rounded-2xl border border-gray-200 bg-white overflow-hidden">
            <div className="flex items-center gap-1.5 px-4 py-3 border-b border-gray-100">
              <Truck size={15} className="text-gray-500 shrink-0" strokeWidth={1.8} />
              <p className="text-[13.5px] font-bold text-gray-900">배송 설정</p>
            </div>
            <div className="px-4 py-4">
              <label className="block text-[12px] font-bold text-gray-600 mb-1.5">
                조건부 무료배송 기준 금액
                <span className="ml-1 font-normal text-gray-400">비워 두면 사용 안 함</span>
              </label>
              <div className="flex items-center gap-2">
                <div className="relative flex-1">
                  <input
                    type="text"
                    inputMode="numeric"
                    value={freeThreshold ? Number(freeThreshold).toLocaleString("ko-KR") : ""}
                    onChange={(e) => setFreeThreshold(onlyDigits(e.target.value))}
                    disabled={freeBusy}
                    placeholder="예: 30,000"
                    className="input-field text-[13px] pr-14 disabled:bg-gray-50"
                  />
                  <span className="absolute right-3 top-1/2 -translate-y-1/2 text-[12px] text-gray-400">
                    원 이상
                  </span>
                </div>
                <Button
                  onClick={saveFreeThreshold}
                  disabled={freeThreshold === freeSaved}
                  loading={freeBusy}
                  className="flex-none"
                >
                  저장
                </Button>
              </div>
              <p className="text-[11px] text-gray-400 mt-1.5 leading-snug">
                한 주문서의 상품금액 합계가 이 금액 이상이면 배송비를 받지 않습니다.
                <br />
                &lsquo;따로 보냄&rsquo; 으로 등록한 상품의 배송비는 무료 대상에서 빠집니다.
              </p>
            </div>
          </div>

          {/* 상품 목록 */}
          <div className="rounded-2xl border border-gray-200 bg-white overflow-hidden">
            <div className="flex items-center justify-between gap-2 px-4 py-3 border-b border-gray-100">
              <div className="flex items-center gap-1.5 min-w-0">
                <Package size={15} className="text-brand-500 shrink-0" strokeWidth={1.8} />
                <p className="text-[13.5px] font-bold text-gray-900">간편 상품</p>
                <span className="text-[11.5px] text-gray-400 font-semibold">
                  {loading ? "..." : `${products.length}개 · 사용중 ${activeCount}개`}
                </span>
              </div>
              <Button
                size="sm"
                variant={adding ? "secondary" : "primary"}
                onClick={() => {
                  setEditingId(null);
                  setError(null);
                  setDraft(emptyDraft());
                  setAdding((v) => !v);
                }}
                icon={adding ? <X size={13} strokeWidth={2.2} /> : <Plus size={13} strokeWidth={2.2} />}
                className="flex-none"
              >
                {adding ? "닫기" : "간편 상품 등록"}
              </Button>
            </div>

            {/* 등록 폼 */}
            {adding && (
              <div ref={addFormRef} className="scroll-mt-2 px-4 py-4 border-b border-gray-100 bg-brand-50/40">
                <DraftFields draft={draft} onChange={setDraft} fans={fans} disabled={saving} />
                {/* 오류를 입력 폼 버튼 바로 위에도 보여준다 (상단 안내는 스크롤 밖일 수 있음) */}
                {error && (
                  <p role="alert" className="mt-3 text-[12.5px] text-red-500 font-semibold flex items-center gap-1">
                    <AlertTriangle size={14} strokeWidth={2} className="shrink-0" /> {error}
                  </p>
                )}
                <div className="flex gap-2 mt-3">
                  <Button
                    variant="secondary"
                    size="lg"
                    onClick={() => {
                      setAdding(false);
                      setError(null);
                    }}
                    disabled={saving}
                  >
                    취소
                  </Button>
                  <Button size="lg" onClick={create} loading={saving} className="flex-1">
                    등록하기
                  </Button>
                </div>
              </div>
            )}

            {loading ? (
              <LoadingState label="상품을 불러오는 중..." />
            ) : products.length === 0 ? (
              <EmptyState
                card={false}
                icon={<Package size={24} />}
                title="등록한 간편 상품이 없어요"
                description="간편 상품 등록을 눌러 시작해 주세요."
              />
            ) : (
              <ul>
                {products.map((p, i) => {
                  const editing = editingId === p.id;
                  const busy = busyId === p.id;
                  return (
                    <li key={p.id} className={i > 0 ? "border-t border-gray-100" : ""}>
                      {editing ? (
                        <div className="px-4 py-4 bg-brand-50/40">
                          <DraftFields
                            draft={editDraft}
                            onChange={setEditDraft}
                            fans={fans}
                            disabled={busy}
                          />
                          {error && (
                            <p role="alert" className="mt-3 text-[12.5px] text-red-500 font-semibold flex items-center gap-1">
                              <AlertTriangle size={14} strokeWidth={2} className="shrink-0" /> {error}
                            </p>
                          )}
                          <div className="flex gap-2 mt-3">
                            <Button
                              variant="secondary"
                              size="lg"
                              onClick={() => {
                                setEditingId(null);
                                setError(null);
                              }}
                              disabled={busy}
                            >
                              취소
                            </Button>
                            <Button size="lg" onClick={() => saveEdit(p)} loading={busy} className="flex-1">
                              저장
                            </Button>
                          </div>
                        </div>
                      ) : (
                        <div className="flex items-start gap-3 px-4 py-3.5">
                          <div className="min-w-0 flex-1">
                            <div className="flex items-center gap-1.5 flex-wrap">
                              <p
                                className={`text-[13.5px] font-bold break-words ${
                                  p.isActive ? "text-gray-900" : "text-gray-400 line-through"
                                }`}
                              >
                                {p.name}
                              </p>
                              {!p.isActive && (
                                <span className="px-1.5 py-0.5 rounded-full bg-gray-100 text-gray-500 text-[10px] font-bold">
                                  미사용
                                </span>
                              )}
                            </div>
                            <p className="text-[13px] font-extrabold text-brand-700 tabular-nums mt-0.5">
                              {won(p.price)}
                            </p>
                            <div className="flex items-center gap-1.5 flex-wrap mt-1.5">
                              <span className="inline-flex items-center px-2 py-0.5 rounded-full bg-gray-50 border border-gray-200 text-gray-500 text-[10.5px] font-semibold">
                                {quickOrderTypeLabel(p.orderType)}
                              </span>
                              {p.useStock && (
                                <span
                                  className={`inline-flex items-center gap-1 px-2 py-0.5 rounded-full border text-[10.5px] font-semibold ${
                                    p.stock > 0
                                      ? "bg-emerald-50 border-emerald-200 text-emerald-700"
                                      : "bg-red-50 border-red-200 text-red-600"
                                  }`}
                                >
                                  <Boxes size={10} strokeWidth={2} />
                                  {p.stock > 0 ? `재고 ${p.stock.toLocaleString("ko-KR")}개` : "품절"}
                                </span>
                              )}
                              <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded-full bg-gray-50 border border-gray-200 text-gray-500 text-[10.5px] font-semibold">
                                {p.isAllFans ? (
                                  <>
                                    <Users size={10} strokeWidth={2} /> 전체 {CREW_LABEL}
                                  </>
                                ) : (
                                  <>
                                    <UserCheck size={10} strokeWidth={2} /> 지정 {p.fans.length}명
                                  </>
                                )}
                              </span>
                              {p.shippingFee > 0 && (
                                <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded-full bg-sky-50 border border-sky-200 text-sky-700 text-[10.5px] font-semibold">
                                  <Truck size={10} strokeWidth={2} /> 배송비 {won(p.shippingFee)}
                                  {p.shipSeparately ? " · 따로" : ""}
                                </span>
                              )}
                              {p.maxQty > 1 && (
                                <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded-full bg-gray-50 border border-gray-200 text-gray-600 text-[10.5px] font-semibold">
                                  최대 {p.maxQty}개
                                </span>
                              )}
                              {p.options && p.options.length > 0 && (
                                <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded-full bg-violet-50 border border-violet-200 text-violet-700 text-[10.5px] font-semibold">
                                  <ListFilter size={10} strokeWidth={2} /> 옵션 {p.options.length}개
                                </span>
                              )}
                            </div>
                            {!p.isAllFans && p.fans.length > 0 && (
                              <p className="text-[11px] text-gray-400 mt-1 break-words">
                                {p.fans
                                  .slice(0, 5)
                                  .map((f) => f.name)
                                  .join(", ")}
                                {p.fans.length > 5 ? ` 외 ${p.fans.length - 5}명` : ""}
                              </p>
                            )}
                          </div>

                          <div className="flex flex-col items-end gap-1.5 flex-none">
                            <button
                              type="button"
                              onClick={() => toggleActive(p)}
                              disabled={busy}
                              className="px-2.5 h-8 rounded-xl bg-gray-50 hover:bg-gray-100 disabled:opacity-50 text-gray-500 text-[11px] font-bold transition-colors"
                            >
                              {p.isActive ? "사용 중지" : "다시 사용"}
                            </button>
                            <div className="flex gap-1">
                              <button
                                type="button"
                                onClick={() => startEdit(p)}
                                disabled={busy}
                                className="p-2 rounded-xl bg-gray-50 hover:bg-gray-100 disabled:opacity-50 text-gray-500 transition-colors"
                                aria-label="수정"
                              >
                                <Pencil size={13} strokeWidth={1.8} />
                              </button>
                              <button
                                type="button"
                                onClick={() => remove(p)}
                                disabled={busy}
                                className="p-2 rounded-xl bg-gray-50 hover:bg-red-50 disabled:opacity-50 text-gray-400 hover:text-red-500 transition-colors"
                                aria-label="삭제"
                              >
                                {busy ? (
                                  <Loader2 size={13} className="animate-spin" />
                                ) : (
                                  <Trash2 size={13} strokeWidth={1.8} />
                                )}
                              </button>
                            </div>
                          </div>
                        </div>
                      )}
                    </li>
                  );
                })}
              </ul>
            )}
          </div>
        </>
      )}
    </div>
  );
}

/** 등록·수정 공용 검증 — 평생번호 구매링크 화면에서도 같은 규칙을 쓴다 */
export function validateDraft(d: Draft): string | null {
  if (!d.name.trim()) return "상품명을 입력해 주세요.";
  if (!d.price || Number(d.price) <= 0) return "상품 가격을 입력해 주세요.";
  if (!d.isAllFans && d.fanIds.length === 0) return "공개할 구매자를 선택해 주세요.";
  if (d.useStock && (d.stock === "" || Number(d.stock) < 0)) return "재고 수량을 입력해 주세요.";
  if (d.shippingFee !== "" && Number(d.shippingFee) < 0) return "배송비를 올바르게 입력해 주세요.";
  if (d.maxQty !== "" && Number(d.maxQty) < 1)
    return "1인 최대 구매수량은 1 이상으로 입력해 주세요.";
  return validateOptionDraft(d.options ?? []);
}

/** 상품 한 줄을 수정 폼 값으로 */
export function draftFromProduct(p: QuickProduct): Draft {
  return {
    name: p.name,
    price: String(p.price),
    orderType: p.orderType,
    isAllFans: p.isAllFans,
    useStock: p.useStock,
    stock: p.useStock ? String(p.stock) : "",
    shippingFee: p.shippingFee > 0 ? String(p.shippingFee) : "",
    shipSeparately: p.shipSeparately === true,
    maxQty: String(p.maxQty || 1),
    fanIds: p.fans.map((f) => f.userId),
    options: p.options ?? [],
  };
}

/** 등록·수정에서 함께 쓰는 입력 항목 (상품명 / 가격 / 구매자 / 주문서 유형) */
export function DraftFields({
  draft,
  onChange,
  fans,
  disabled,
}: {
  draft: Draft;
  onChange: (d: Draft) => void;
  fans: QuickFan[];
  disabled: boolean;
}) {
  const set = (patch: Partial<Draft>) => onChange({ ...draft, ...patch });

  return (
    <div className="space-y-3.5">
      <div>
        <label className="block text-[12px] font-bold text-gray-600 mb-1.5">
          상품명 <span className="text-red-500">*</span>
        </label>
        <input
          value={draft.name}
          onChange={(e) => set({ name: e.target.value.slice(0, 191) })}
          disabled={disabled}
          placeholder="예: 블랙 오버핏 티셔츠"
          className="w-full h-11 px-3 rounded-xl border border-gray-200 bg-white text-[13px] focus:outline-none focus:border-brand-400 focus:ring-1 focus:ring-brand-200 disabled:opacity-60"
        />
      </div>

      <div>
        <label className="block text-[12px] font-bold text-gray-600 mb-1.5">
          상품 가격 <span className="text-red-500">*</span>
        </label>
        <div className="relative">
          <input
            value={draft.price ? Number(draft.price).toLocaleString("ko-KR") : ""}
            onChange={(e) => set({ price: onlyDigits(e.target.value) })}
            disabled={disabled}
            inputMode="numeric"
            placeholder="0"
            className="w-full h-11 pl-3 pr-9 rounded-xl border border-gray-200 bg-white text-[13px] tabular-nums focus:outline-none focus:border-brand-400 focus:ring-1 focus:ring-brand-200 disabled:opacity-60"
          />
          <span className="absolute right-3 top-1/2 -translate-y-1/2 text-[12.5px] text-gray-400 font-semibold">
            원
          </span>
        </div>
      </div>

      {/* ─── 옵션 편집기 ───────────────────────────────────────────
          가격 바로 아래에 둔다 — 폼 맨 아래에 있을 때는 모바일 시트에서 한참 스크롤해야 나와
          셀러들이 옵션 기능이 없는 줄 알았다. */}
      <ProductOptionEditor options={draft.options} onChange={(options) => set({ options })} disabled={disabled} />

      {/* 재고 — 켠 상품만 수량을 본다. 끄면 수량 제한 없이 판매된다. */}
      <div className="rounded-xl border border-gray-200 bg-white p-3">
        <div className="flex items-center justify-between gap-3">
          <div className="min-w-0">
            <p className="flex items-center gap-1 text-[12px] font-bold text-gray-700">
              <Boxes size={13} className="text-gray-400" strokeWidth={1.8} /> 재고 관리
            </p>
            <p className="text-[11px] text-gray-400 mt-0.5 leading-snug">
              끄면 수량 제한 없이 판매됩니다.
            </p>
          </div>
          <Switch
            checked={draft.useStock}
            onChange={(v) => set({ useStock: v })}
            disabled={disabled}
            label="재고 관리 사용"
          />
        </div>

        {draft.useStock && (
          <div className="mt-3">
            <label className="block text-[12px] font-bold text-gray-600 mb-1.5">
              재고 수량 <span className="text-red-500">*</span>
            </label>
            <div className="relative">
              <input
                value={draft.stock ? Number(draft.stock).toLocaleString("ko-KR") : ""}
                onChange={(e) => set({ stock: onlyDigits(e.target.value) })}
                disabled={disabled}
                inputMode="numeric"
                placeholder="0"
                className="w-full h-11 pl-3 pr-9 rounded-xl border border-gray-200 bg-white text-[13px] tabular-nums focus:outline-none focus:border-brand-400 focus:ring-1 focus:ring-brand-200 disabled:opacity-60"
              />
              <span className="absolute right-3 top-1/2 -translate-y-1/2 text-[12.5px] text-gray-400 font-semibold">
                개
              </span>
            </div>
            <p className="text-[11px] text-gray-400 mt-1.5 leading-relaxed">
              주문서가 제출되면 즉시 차감되고, 주문서를 취소·삭제하면 되돌아옵니다.
              재고가 0 이면 구매자는 대기 신청만 할 수 있습니다.
            </p>
          </div>
        )}
      </div>

      {/* ─── 배송비 ─────────────────────────────────────────────
          한 주문서 안에서 '함께 보냄' 상품끼리는 가장 비싼 배송비 한 번만 받는다.
          한 번에 나가는데 배송비를 여러 번 받으면 구매자 항의가 가장 크기 때문이다.
          반드시 따로 나가야 하는 상품만 '따로 보냄' 을 켠다. */}
      <div className="rounded-xl border border-gray-200 bg-white p-3 space-y-3">
        <div>
          <label className="block text-[12px] font-bold text-gray-600 mb-1.5">
            배송비
            <span className="ml-1 font-normal text-gray-400">비워 두면 배송비 없음</span>
          </label>
          <div className="relative">
            <input
              type="text"
              inputMode="numeric"
              value={draft.shippingFee ? Number(draft.shippingFee).toLocaleString("ko-KR") : ""}
              onChange={(e) => set({ shippingFee: onlyDigits(e.target.value) })}
              disabled={disabled}
              placeholder="0"
              className="w-full h-11 rounded-xl border border-gray-200 px-3 pr-8 text-[13px] outline-none focus:border-brand-400 disabled:bg-gray-50"
            />
            <span className="absolute right-3 top-1/2 -translate-y-1/2 text-[12px] text-gray-400">
              원
            </span>
          </div>
        </div>

        <div className="flex items-center justify-between gap-3 border-t border-gray-100 pt-3">
          <div className="min-w-0">
            <p className="flex items-center gap-1 text-[12px] font-bold text-gray-700">
              <Truck size={13} className="text-gray-400" strokeWidth={1.8} /> 따로 보냄
            </p>
            <p className="text-[11px] text-gray-400 mt-0.5 leading-snug">
              {draft.shipSeparately
                ? "이 상품 배송비는 항상 따로 받습니다. 무료배송 조건에서도 빠집니다."
                : "다른 상품과 함께 나갑니다. 함께 나가는 상품 중 가장 비싼 배송비 한 번만 받습니다."}
            </p>
          </div>
          <Switch
            checked={draft.shipSeparately}
            onChange={(v) => set({ shipSeparately: v })}
            disabled={disabled}
            label="따로 보냄"
          />
        </div>

        <div className="border-t border-gray-100 pt-3">
          <label className="block text-[12px] font-bold text-gray-600 mb-1.5">
            1인 최대 구매수량
          </label>
          <div className="relative">
            <input
              type="text"
              inputMode="numeric"
              value={draft.maxQty}
              onChange={(e) =>
                set({ maxQty: e.target.value.replace(/[^0-9]/g, "").slice(0, 3) })
              }
              disabled={disabled}
              placeholder="1"
              className="w-full h-11 rounded-xl border border-gray-200 px-3 pr-8 text-[13px] outline-none focus:border-brand-400 disabled:bg-gray-50"
            />
            <span className="absolute right-3 top-1/2 -translate-y-1/2 text-[12px] text-gray-400">
              개
            </span>
          </div>
          <p className="text-[11px] text-gray-400 mt-1 leading-snug">
            한 사람이 한 주문서에서 담을 수 있는 최대 개수입니다. 재고를 켠 상품은 남은 재고
            안에서만 담깁니다.
          </p>
        </div>
      </div>

      {/* 카드결제 주문서는 담긴 상품 금액으로 곧바로 결제창이 열린다 —
          예전에는 상품마다 '결제창 연동' 을 켜야 했는데, 꺼 둔 줄 모르는 셀러가 많아
          구매자가 결제 링크를 문자로 기다려야 했다. 이제 토글 없이 항상 즉시 결제다. */}
      <div className="rounded-xl border border-brand-200 bg-brand-50 p-3">
        <p className="flex items-center gap-1 text-[12px] font-bold text-brand-700">
          <CreditCard size={13} strokeWidth={1.8} /> 카드결제 주문서는 바로 결제됩니다
        </p>
        <p className="text-[11px] text-gray-600 mt-0.5 leading-snug">
          구매자가 주문서를 제출하면 담긴 상품 금액(배송비 포함) 그대로 결제창이 열립니다.
        </p>
      </div>

      <div>
        <label className="block text-[12px] font-bold text-gray-600 mb-1.5">
          구매자({CREW_LABEL}) 공개 범위
        </label>
        <QuickProductFanSelector
          fans={fans}
          isAllFans={draft.isAllFans}
          selectedIds={draft.fanIds}
          onChangeAllFans={(v) => set({ isAllFans: v })}
          onChangeSelected={(ids) => set({ fanIds: ids })}
          disabled={disabled}
        />
      </div>

      <div>
        <label className="block text-[12px] font-bold text-gray-600 mb-1.5">주문서 유형</label>
        <div className="grid grid-cols-3 gap-2">
          {QUICK_ORDER_TYPE_OPTIONS.map((opt) => (
            <button
              key={opt.value}
              type="button"
              disabled={disabled}
              onClick={() => set({ orderType: opt.value })}
              className={`h-10 rounded-xl border text-[12px] font-bold transition-colors disabled:opacity-50 ${
                draft.orderType === opt.value
                  ? "bg-brand-600 border-brand-500 text-white tone-on"
                  : "bg-white border-gray-200 text-gray-500 hover:border-brand-300"
              }`}
            >
              {opt.label}
            </button>
          ))}
        </div>
        <p className="text-[11.5px] text-gray-400 mt-1.5 leading-relaxed">
          전체를 고르면 계좌입금·카드결제 주문서 모두에 표시됩니다.
        </p>
      </div>
    </div>
  );
}
