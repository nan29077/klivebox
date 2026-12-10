"use client";
import { CREW_LABEL } from "@/lib/accountLabels";
import ProductGuideNote from "@/components/seller/ProductGuideNote";

import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import {
  AlertTriangle,
  Check,
  ChevronDown,
  Copy,
  Hash,
  HelpCircle,
  Link2,
  MessageSquare,
  Package,
  Pencil,
  Plus,
  Send,
  Smartphone,
  Store,
  Tag,
  Trash2,
  Wallet,
} from "lucide-react";
import { useAppDialog } from "@/components/shared/AppDialog";
import type { QuickFan } from "@/components/shared/QuickProductFanSelector";
import {
  DraftFields,
  draftFromProduct,
  emptyDraft,
  validateDraft,
  type Draft,
  type QuickProduct,
} from "@/components/shared/QuickProductManager";
import { MO_LINK_TEMPLATE_VARS, renderMoLinkTemplate } from "@/lib/moLink";
import { mtLengthInfo } from "@/lib/moTemplate";
import { copyText } from "@/lib/clipboard";
import { Button } from "@/components/ui/Button";
import { Modal, ModalActions } from "@/components/ui/Modal";
import { StatusBadge, type StatusTone } from "@/components/ui/StatusBadge";
import { EmptyState, LoadingState } from "@/components/ui/States";
import { useToast } from "@/components/ui/Toast";
import { formatPrice } from "@/lib/format";

/**
 * 평생번호 → 구매링크 보내기.
 *
 * 셀러가 여기서 상품을 등록하면 번호(1, 2, 3…)가 자동으로 붙는다.
 * 시청자가 평생번호로 "3번" 이라고 문자를 보내면 3번 상품이 담긴 주문서 링크가 문자로 회신된다.
 *
 *  - 상품은 주문 관리 > 간편 상품 설정의 '간편 상품' 과 같은 것이다(같은 목록, 같은 등록 폼).
 *    여기서 등록한 상품은 주문서 드롭다운에도 나오고, 저쪽에서 등록한 상품도 번호가 붙는다.
 *  - 번호는 삭제해도 밀리지 않는다. 방송에서 이미 "3번" 이라고 말한 뒤 번호가 바뀌면
 *    엉뚱한 상품이 나가기 때문이다.
 */

interface LinkSettings {
  shopName: string;
  linkTemplate: string;
  linkDefaultTemplate: string;
  linkPreview: string;
  linkBaseUrl: string;
  providerConnected: boolean;
}

const VAR_ICONS: Record<string, typeof Tag> = {
  "{{구매링크}}": Link2,
  "{{번호}}": Hash,
  "{{상품명}}": Package,
  "{{가격}}": Wallet,
  "{{셀러명}}": Store,
};

const won = (n: number) => formatPrice(Number(n) || 0);

// 문자 길이 구분 배지 (단문=success, 장문=pending, 초과=danger)
function lengthBadge(kind: string): { label: string; tone: StatusTone } {
  if (kind === "SMS") return { label: "SMS · 단문", tone: "success" };
  if (kind === "LMS") return { label: "LMS · 장문", tone: "pending" };
  return { label: "길이 초과", tone: "danger" };
}

/** 미리보기 말풍선 안에서 링크만 파란 글씨로 */
function LinkifiedText({ text }: { text: string }) {
  const parts = text.split(/(https?:\/\/[^\s]+)/g);
  return (
    <>
      {parts.map((part, i) =>
        /^https?:\/\//.test(part) ? (
          <span key={i} className="text-blue-600 underline break-all">
            {part}
          </span>
        ) : (
          <span key={i}>{part}</span>
        ),
      )}
    </>
  );
}

async function readJson(res: Response): Promise<any> {
  const text = await res.text().catch(() => "");
  if (!text.trim()) {
    throw new Error(res.ok ? "서버가 빈 응답을 보냈습니다." : `서버 오류가 발생했습니다 (${res.status}).`);
  }
  try {
    return JSON.parse(text);
  } catch {
    throw new Error(`서버 응답을 읽지 못했습니다 (${res.status}).`);
  }
}

export default function MoPurchaseLinkPanel({
  settings,
  onSaveTemplate,
  saving,
}: {
  settings: LinkSettings;
  /** 회신 문구 저장 — 부모(평생번호 화면)의 PATCH 를 그대로 쓴다 */
  onSaveTemplate: (template: string) => Promise<void>;
  saving: boolean;
}) {
  const { appConfirm } = useAppDialog();
  const toast = useToast();

  // ── 회신 문구 ──
  const [template, setTemplate] = useState(settings.linkTemplate || "");
  const taRef = useRef<HTMLTextAreaElement | null>(null);
  useEffect(() => setTemplate(settings.linkTemplate || ""), [settings.linkTemplate]);

  const preview = useMemo(
    () =>
      renderMoLinkTemplate(template, {
        shopName: settings.shopName,
        linkUrl: `${settings.linkBaseUrl}1`,
        numbers: "1",
        productNames: "(1번 상품명)",
        priceText: "29,000원",
      }),
    [template, settings],
  );
  const len = useMemo(() => mtLengthInfo(preview), [preview]);

  const insertVar = (key: string) => {
    const ta = taRef.current;
    if (!ta) {
      setTemplate((prev) => prev + key);
      return;
    }
    const start = ta.selectionStart ?? template.length;
    const end = ta.selectionEnd ?? start;
    setTemplate(template.slice(0, start) + key + template.slice(end));
    requestAnimationFrame(() => {
      ta.focus();
      const pos = start + key.length;
      ta.setSelectionRange(pos, pos);
    });
  };

  // ── 상품 ──
  const [products, setProducts] = useState<QuickProduct[]>([]);
  const [fans, setFans] = useState<QuickFan[] | null>(null);
  // 지정 구매자 명단을 못 불러온 경우 — 등록·수정은 되지만 '전체 팬 공개'만 고를 수 있다
  const [fansFailed, setFansFailed] = useState(false);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [busyId, setBusyId] = useState<string | null>(null);
  const [copiedNo, setCopiedNo] = useState<number | null>(null);
  const [guideOpen, setGuideOpen] = useState(false);

  // 등록·수정 팝업
  const [modal, setModal] = useState<{ mode: "add" } | { mode: "edit"; product: QuickProduct } | null>(null);
  const [draft, setDraft] = useState<Draft>(emptyDraft);
  const [modalBusy, setModalBusy] = useState(false);
  const [modalError, setModalError] = useState<string | null>(null);

  const flash = useCallback((m: string) => toast.success(m), [toast]);

  const load = useCallback(async () => {
    setLoading(true);
    try {
      const [pRes, fRes] = await Promise.all([
        fetch("/api/seller/quick-products", { cache: "no-store" }),
        fetch("/api/seller/quick-products/fans", { cache: "no-store" }),
      ]);
      const p = await readJson(pRes);
      if (!pRes.ok) throw new Error(p.error || "상품을 불러오지 못했습니다.");
      setProducts(p.products || []);
      // 지정 구매자 명단은 못 받아도 상품 관리는 된다(전체 팬 공개만 가능)
      const f = await readJson(fRes).catch(() => ({}));
      const fansOk = fRes.ok && Array.isArray(f?.fans);
      setFans(fansOk ? f.fans : []);
      setFansFailed(!fansOk);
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

  // 팝업 스크롤 잠금·ESC 닫기는 공용 Modal 이 처리한다 (저장 중에는 닫히지 않음)
  const closeModal = () => {
    if (!modalBusy) setModal(null);
  };

  // 상품 목록부터 못 불러온 상태(fans 미로딩)면 팝업이 뜨지 않으므로 이유를 알려 준다
  const ensureLoaded = () => {
    if (fans !== null) return true;
    setError(
      loading
        ? "상품 정보를 불러오는 중입니다. 잠시 후 다시 눌러 주세요."
        : "상품 정보를 아직 불러오지 못했습니다. 새로고침 후 다시 시도해 주세요.",
    );
    return false;
  };

  const openAdd = () => {
    if (!ensureLoaded()) return;
    setDraft(emptyDraft());
    setModalError(null);
    setModal({ mode: "add" });
  };
  const openEdit = (p: QuickProduct) => {
    if (!ensureLoaded()) return;
    setDraft(draftFromProduct(p));
    setModalError(null);
    setModal({ mode: "edit", product: p });
  };

  const submitModal = async () => {
    if (!modal) return;
    const msg = validateDraft(draft);
    if (msg) {
      setModalError(msg);
      return;
    }
    setModalError(null);
    setModalBusy(true);
    try {
      const payload = {
        name: draft.name.trim(),
        price: Number(draft.price),
        orderType: draft.orderType,
        useStock: draft.useStock,
        stock: draft.useStock ? Number(draft.stock || 0) : 0,
        shippingFee: Number(draft.shippingFee || 0),
        shipSeparately: draft.shipSeparately,
        maxQty: Number(draft.maxQty || 1),
        // DraftFields 가 옵션 편집기를 보여주므로 QuickProductManager 와 동일하게 옵션도 저장한다.
        // (빠지면 서버가 undefined 로 받아 등록 시 옵션 없음, 수정 시 기존값 유지 → 입력이 조용히 사라진다)
        options: draft.options.length > 0 ? draft.options : null,
      };
      if (modal.mode === "add") {
        const res = await fetch("/api/seller/quick-products", {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({
            ...payload,
            isAllFans: draft.isAllFans,
            buyerUserIds: draft.isAllFans ? [] : draft.fanIds,
          }),
        });
        const data = await readJson(res);
        if (!res.ok) throw new Error(data.error || "등록에 실패했습니다.");
        setProducts((prev) => [...prev, data.product]);
        flash(
          data.product?.linkNo
            ? `${data.product.linkNo}번으로 등록되었습니다. 방송에서 "${data.product.linkNo}번" 이라고 안내하세요.`
            : "상품이 등록되었습니다.",
        );
      } else {
        const p = modal.product;
        const res = await fetch(`/api/seller/quick-products/${encodeURIComponent(p.id)}`, {
          method: "PATCH",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify(payload),
        });
        const data = await readJson(res);
        if (!res.ok) throw new Error(data.error || "수정에 실패했습니다.");
        const fansRes = await fetch(`/api/seller/quick-products/${encodeURIComponent(p.id)}/fans`, {
          method: "PUT",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({
            isAllFans: draft.isAllFans,
            buyerUserIds: draft.isAllFans ? [] : draft.fanIds,
          }),
        });
        const fansData = await readJson(fansRes);
        if (!fansRes.ok) throw new Error(fansData.error || "공개 대상 저장에 실패했습니다.");
        setProducts((prev) =>
          prev.map((row) =>
            row.id === p.id
              ? { ...row, ...data.product, isAllFans: fansData.isAllFans, fans: fansData.fans }
              : row,
          ),
        );
        flash("상품이 수정되었습니다.");
      }
      setModal(null);
    } catch (e: any) {
      setModalError(e.message);
    } finally {
      setModalBusy(false);
    }
  };

  const toggleActive = async (p: QuickProduct) => {
    setBusyId(p.id);
    setError(null);
    try {
      const res = await fetch(`/api/seller/quick-products/${encodeURIComponent(p.id)}`, {
        method: "PATCH",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ isActive: !p.isActive }),
      });
      const data = await readJson(res);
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
      message:
        `${p.linkNo ? `${p.linkNo}번 · ` : ""}${p.name}\n\n` +
        "삭제한 번호는 다시 쓰이지 않습니다. 이 번호로 문자가 오면 링크가 나가지 않습니다.\n" +
        "이미 제출된 주문서의 기록은 그대로 남습니다.",
      type: "warning",
      confirmText: "삭제",
      cancelText: "취소",
    });
    if (!ok) return;
    setBusyId(p.id);
    setError(null);
    try {
      const res = await fetch(`/api/seller/quick-products/${encodeURIComponent(p.id)}`, { method: "DELETE" });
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

  const copyLink = async (no: number) => {
    const url = `${settings.linkBaseUrl}${no}`;
    const ok = await copyText(url);
    if (!ok) {
      setError("링크를 복사하지 못했습니다. 주소를 길게 눌러 직접 복사해 주세요.");
      return;
    }
    setCopiedNo(no);
    setTimeout(() => setCopiedNo(null), 1800);
  };

  const sorted = useMemo(
    () => [...products].sort((a, b) => (a.linkNo ?? 1e9) - (b.linkNo ?? 1e9)),
    [products],
  );
  const activeCount = useMemo(() => products.filter((p) => p.isActive && p.linkNo).length, [products]);

  return (
    <div className="space-y-4">
      {/* 준비 중 안내는 평생번호 화면 상단에 한 번만 보여준다 (settings.providerConnected) */}

      {/* ── 사용법 ─────────────────────────────────────── */}
      <div className="rounded-xl border border-brand-200 bg-brand-50/70 overflow-hidden">
        <button
          type="button"
          onClick={() => setGuideOpen((v) => !v)}
          className="w-full flex items-center justify-between gap-3 px-4 py-3 text-left"
        >
          <span className="flex items-center gap-2 min-w-0">
            <HelpCircle size={16} className="text-brand-600 shrink-0" strokeWidth={2} />
            <span className="text-[13.5px] font-bold text-brand-900">구매링크 보내기는 이렇게 씁니다</span>
          </span>
          <ChevronDown
            size={16}
            className={`text-brand-500 shrink-0 transition-transform ${guideOpen ? "rotate-180" : ""}`}
          />
        </button>
        {guideOpen && (
          <div className="px-4 pb-4 text-[12.5px] text-brand-900/90 leading-relaxed space-y-3">
            <ol className="space-y-2.5 list-none">
              <li className="flex gap-2.5">
                <span className="w-5 h-5 rounded-full bg-brand-600 text-white text-[11px] font-bold flex items-center justify-center flex-none mt-0.5">1</span>
                <span>
                  <b>상품을 등록하면 번호가 자동으로 붙습니다.</b> 첫 상품은 1번, 다음은 2번… 방송 화면이나
                  말로 &ldquo;3번 상품은 문자로 3번이라고 보내주세요&rdquo; 라고 안내하세요.
                </span>
              </li>
              <li className="flex gap-2.5">
                <span className="w-5 h-5 rounded-full bg-brand-600 text-white text-[11px] font-bold flex items-center justify-center flex-none mt-0.5">2</span>
                <span>
                  <b>시청자가 내 평생번호로 &ldquo;3번&rdquo; 이라고 문자를 보내면</b> 3번 상품이 담긴 주문서 링크가
                  자동으로 회신됩니다. &ldquo;3번 2개&rdquo;, &ldquo;3번이랑 5번이요&rdquo; 처럼 수량·여러 상품도
                  알아듣습니다. 질문(&ldquo;3번 사이즈 있나요?&rdquo;)에는 링크를 보내지 않습니다.
                </span>
              </li>
              <li className="flex gap-2.5">
                <span className="w-5 h-5 rounded-full bg-brand-600 text-white text-[11px] font-bold flex items-center justify-center flex-none mt-0.5">3</span>
                <span>
                  <b>시청자가 링크를 누르면</b> 그 상품이 담긴 주문서가 열립니다. 수량을 바꾸거나 다른 상품을 더
                  담을 수 있고, 교환·환불 규정에 동의해야 제출됩니다.
                </span>
              </li>
              <li className="flex gap-2.5">
                <span className="w-5 h-5 rounded-full bg-brand-600 text-white text-[11px] font-bold flex items-center justify-center flex-none mt-0.5">4</span>
                <span>
                  <b>이렇게 들어온 주문서는 주문관리에 &ldquo;문자주문&rdquo; 라벨</b>이 붙어 바로 알아볼 수 있습니다.
                </span>
              </li>
            </ol>
            <div className="rounded-xl bg-white/80 border border-brand-100 px-3.5 py-3 space-y-1.5 text-[12px] text-brand-900/80">
              <p>· 여기 상품은 <b>주문 관리의 간편 상품 설정과 같은 목록</b>입니다. 어느 쪽에서 등록해도 번호가 붙습니다.</p>
              <p>· <b>삭제해도 남은 번호는 바뀌지 않습니다.</b> 방송에서 이미 말한 번호가 다른 상품으로 바뀌면 안 되기 때문입니다.</p>
              <p>· 구매링크 회신은 <b>문자 1건 요금</b>이 듭니다. 자동 회신 문자의 하루 1회 제한과 별개로, 번호를 보낼 때마다 회신됩니다.</p>
              <p>· 링크 주소는 <span className="font-mono">{settings.linkBaseUrl}번호</span> 입니다. 문자 외에 SNS·채팅에 직접 붙여도 됩니다.</p>
            </div>
          </div>
        )}
      </div>

      {error && (
        <p className="text-[13px] text-red-500 font-semibold flex items-center gap-1">
          <AlertTriangle size={14} strokeWidth={2} /> {error}
        </p>
      )}
      {!loading && fansFailed && (
        <p className="text-[12px] text-brand-800 bg-brand-50 border border-brand-200 rounded-xl px-3 py-2 leading-relaxed">
          구매자 명단을 불러오지 못해 상품 공개 대상은 &lsquo;전체 {CREW_LABEL}&rsquo;만 고를 수 있어요. 새로고침하면 다시 불러옵니다.
        </p>
      )}

      <ProductGuideNote
        id="seller-mo-purchase-link"
        title="여기 상품 = 간편 상품(주문서 선택용)"
        rows={[
          { label: "같은 목록", text: <>주문 관리 &gt; [주문서 설정]의 상품과 같은 목록이에요. 여기서 추가해도 거기에 함께 생겨요.</> },
          { label: "구매자에게", text: <>문자로 번호(예: &ldquo;3번&rdquo;)를 보내면 그 상품이 담긴 주문서 링크가 회신돼요.</> },
          { label: "여기 없는 상품", text: <>셀러샵 진열 상품(내 상품, 간편 상품(마이샵 진열용))은 구매링크에 쓸 수 없어요.</> },
        ]}
      />

      {/* ── 상품 목록 ─────────────────────────────────────── */}
      <div className="rounded-xl border border-gray-100 bg-white overflow-hidden">
        <div className="flex items-center justify-between gap-2 px-4 py-3 border-b border-gray-100">
          <div className="flex items-center gap-1.5 min-w-0">
            <Hash size={15} className="text-brand-500 shrink-0" strokeWidth={2} />
            <p className="text-[13.5px] font-bold text-gray-900">번호별 상품</p>
            <span className="text-[11.5px] text-gray-400 font-semibold">
              {loading ? "..." : `${products.length}개 · 회신 가능 ${activeCount}개`}
            </span>
          </div>
          <Button
            size="sm"
            className="flex-none"
            onClick={openAdd}
            disabled={loading}
            icon={<Plus size={13} strokeWidth={2.2} />}
          >
            상품 추가
          </Button>
        </div>

        {loading ? (
          <LoadingState compact />
        ) : sorted.length === 0 ? (
          <EmptyState
            card={false}
            compact
            icon={<Package size={24} />}
            title="아직 상품이 없어요"
            description="상품 추가를 누르면 1번부터 번호가 붙습니다."
          />
        ) : (
          <ul>
            {sorted.map((p, i) => {
              const busy = busyId === p.id;
              const no = p.linkNo ?? null;
              return (
                <li key={p.id} className={`flex items-start gap-3 px-4 py-3.5 ${i > 0 ? "border-t border-gray-100" : ""}`}>
                  {/* 번호 — 시청자가 문자로 보낼 그 숫자 */}
                  <span
                    className={`w-10 h-10 rounded-xl flex items-center justify-center flex-none text-[15px] font-extrabold tabular-nums ${
                      p.isActive && no ? "bg-brand-600 text-white" : "bg-gray-100 text-gray-400"
                    }`}
                    title={no ? `문자로 "${no}번" 이라고 보내면 이 상품` : "번호 없음"}
                  >
                    {no ?? "-"}
                  </span>

                  <div className="min-w-0 flex-1">
                    <div className="flex items-center gap-1.5 flex-wrap">
                      <p className={`text-[13.5px] font-bold break-words ${p.isActive ? "text-gray-900" : "text-gray-400 line-through"}`}>
                        {p.name}
                      </p>
                      {!p.isActive && (
                        <StatusBadge tone="neutral">사용 중지됨</StatusBadge>
                      )}
                    </div>
                    <p className="text-[13px] font-extrabold text-brand-700 tabular-nums mt-0.5">{won(p.price)}</p>
                    {no && (
                      <button
                        type="button"
                        onClick={() => copyLink(no)}
                        className="mt-1.5 inline-flex items-center gap-1 max-w-full text-[11.5px] text-gray-500 hover:text-brand-700 transition-colors"
                        title="구매링크 복사"
                      >
                        <Link2 size={11} className="shrink-0" />
                        <span className="truncate font-mono">{settings.linkBaseUrl}{no}</span>
                        {copiedNo === no ? (
                          <Check size={11} className="text-emerald-600 shrink-0" />
                        ) : (
                          <Copy size={11} className="shrink-0" />
                        )}
                      </button>
                    )}
                  </div>

                  <div className="flex flex-col items-end gap-1.5 flex-none">
                    <Button
                      variant="secondary"
                      size="sm"
                      onClick={() => toggleActive(p)}
                      disabled={busy}
                      title={p.isActive ? "이 번호로 문자가 와도 링크를 보내지 않습니다" : "이 번호로 다시 링크를 보냅니다"}
                    >
                      {p.isActive ? "사용 중지" : "다시 사용"}
                    </Button>
                    <div className="flex gap-1">
                      <Button
                        variant="ghost"
                        size="sm"
                        className="w-8 px-0"
                        onClick={() => openEdit(p)}
                        disabled={busy}
                        aria-label="수정"
                        icon={<Pencil size={13} strokeWidth={1.8} />}
                      />
                      <Button
                        variant="ghost"
                        size="sm"
                        className="w-8 px-0 text-gray-400 hover:bg-red-50 hover:text-red-500"
                        onClick={() => remove(p)}
                        loading={busy}
                        aria-label="삭제"
                        icon={<Trash2 size={13} strokeWidth={1.8} />}
                      />
                    </div>
                  </div>
                </li>
              );
            })}
          </ul>
        )}
      </div>

      {/* ── 회신 문구 ─────────────────────────────────────── */}
      <div className="rounded-xl border border-gray-100 bg-white p-5">
        <div className="flex items-center gap-2">
          <MessageSquare size={15} className="text-brand-600" />
          <p className="text-[13px] font-bold text-gray-800">구매링크 회신 문구</p>
        </div>
        <p className="text-[12px] text-gray-500 mt-1 leading-relaxed">
          시청자가 상품 번호를 보내면 이 내용이 회신됩니다. 비워 두면 기본 문구가 나갑니다.
        </p>

        <textarea
          ref={taRef}
          value={template}
          onChange={(e) => setTemplate(e.target.value)}
          rows={4}
          placeholder={settings.linkDefaultTemplate}
          className="mt-3 w-full rounded-xl border border-gray-200 p-3 text-[13px] leading-relaxed focus:outline-none focus:border-brand-400 focus:ring-1 focus:ring-brand-200"
        />

        <p className="text-[11.5px] font-bold text-gray-400 mt-4 mb-2">눌러서 넣기</p>
        <div className="flex flex-wrap gap-2">
          {MO_LINK_TEMPLATE_VARS.map((v) => {
            const VIcon = VAR_ICONS[v.key] ?? Tag;
            const used = template.includes(v.key);
            return (
              <button
                key={v.key}
                type="button"
                onClick={() => insertVar(v.key)}
                title={v.hint}
                className={`group inline-flex items-center gap-2 rounded-xl border pl-2 pr-3 py-2 text-left transition-colors ${
                  used
                    ? "border-brand-300 bg-brand-50/60 hover:bg-brand-50"
                    : "border-gray-200 bg-white hover:border-brand-300 hover:bg-brand-50/40"
                }`}
              >
                <span
                  className={`w-[22px] h-[22px] rounded-md flex items-center justify-center flex-none transition-colors ${
                    used ? "bg-brand-600 text-white" : "bg-brand-50 text-brand-700"
                  }`}
                >
                  <VIcon size={12} />
                </span>
                <span className="flex flex-col leading-tight">
                  <span className="text-[12.5px] font-bold text-gray-700">{v.label}</span>
                  <span className="text-[10.5px] text-gray-400 tabular-nums">{v.key}</span>
                </span>
              </button>
            );
          })}
        </div>
        <p className="text-[11.5px] text-gray-400 mt-2.5 leading-relaxed">
          구매링크를 넣지 않으면 문구 끝에 자동으로 붙습니다.
        </p>

        {len.kind === "OVER" && (
          <p className="mt-3 text-[12px] text-red-600">
            문구가 최대 길이({len.limit}바이트)를 넘었습니다. 줄여야 저장할 수 있어요.
          </p>
        )}
        <Button
          size="lg"
          className="mt-4"
          onClick={() => onSaveTemplate(template)}
          disabled={len.kind === "OVER"}
          loading={saving}
        >
          저장
        </Button>
      </div>

      {/* ── 미리보기 ─────────────────────────────────────── */}
      <div className="rounded-xl border border-gray-100 bg-white p-5">
        <div className="flex items-center gap-2">
          <Smartphone size={15} className="text-brand-600" />
          <p className="text-[13px] font-bold text-gray-800">실제 회신 미리보기</p>
        </div>
        <p className="text-[12px] text-gray-500 mt-1 leading-relaxed">
          시청자가 &ldquo;1번&rdquo; 이라고 보냈을 때를 예로 그렸습니다. 저장하지 않아도 쓰는 대로 바뀝니다.
        </p>
        <div className="mt-3 rounded-xl bg-gray-100 border border-gray-200 p-4">
          <div className="flex justify-end mb-2">
            <div className="max-w-[70%] rounded-2xl rounded-br-sm bg-brand-100 px-3.5 py-2 text-[12.5px] text-gray-900">
              1번
            </div>
          </div>
          <div className="max-w-[86%] rounded-2xl rounded-bl-sm bg-white px-4 py-3 shadow-sm">
            <p className="text-[13px] leading-relaxed text-gray-900 whitespace-pre-wrap break-words">
              <LinkifiedText text={preview} />
            </p>
          </div>
          <div className="mt-4 pt-3 border-t border-dashed border-gray-300 flex flex-wrap items-center gap-x-3 gap-y-2">
            <StatusBadge {...lengthBadge(len.kind)} />
            <span className="text-[12px] text-gray-500 tabular-nums whitespace-nowrap">
              {len.bytes} / {len.limit} 바이트
            </span>
            <span className="text-[11px] text-gray-400">상품명 길이에 따라 실제 길이는 달라집니다</span>
          </div>
        </div>
      </div>

      {/* ── 등록·수정 팝업 (공용 Modal: PC 가운데 / 모바일 바텀시트, 왼쪽 취소·오른쪽 저장) ── */}
      <Modal
        open={!!modal && fans !== null}
        onClose={closeModal}
        closeOnEsc={!modalBusy}
        size="lg"
        className="sm:max-w-xl"
        title={
          <span className="flex items-center gap-2 min-w-0">
            <Send size={17} className="text-brand-500 shrink-0" strokeWidth={1.8} />
            <span className="truncate">
              {modal?.mode === "edit" ? `${modal.product.linkNo ?? "-"}번 상품 수정` : "구매링크 상품 등록"}
            </span>
          </span>
        }
        description={
          modal?.mode === "edit"
            ? "번호는 바뀌지 않습니다. 이름·가격·재고·배송비만 바꿀 수 있습니다."
            : "등록하면 다음 번호가 자동으로 붙습니다. 주문서 간편 상품 목록에도 함께 나옵니다."
        }
        footer={
          <ModalActions
            onCancel={closeModal}
            onConfirm={submitModal}
            confirmText={modal?.mode === "edit" ? "저장" : "등록하기"}
            confirmLoading={modalBusy}
          />
        }
      >
        {modal && fans !== null && (
          <>
            <DraftFields draft={draft} onChange={setDraft} fans={fans} disabled={modalBusy} />
            {modalError && (
              <p className="mt-3 text-[13px] text-red-500 font-semibold flex items-center gap-1">
                <AlertTriangle size={14} strokeWidth={2} /> {modalError}
              </p>
            )}
          </>
        )}
      </Modal>
    </div>
  );
}
