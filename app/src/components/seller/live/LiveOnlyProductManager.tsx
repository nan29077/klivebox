"use client";

import { useCallback, useEffect, useState } from "react";
import Link from "next/link";
import { Clock3, Loader2, Package, PackageOpen } from "lucide-react";
import { roomFetch } from "@/lib/live/roomClient";
import type { LiveOnlyItem } from "@/lib/live/liveOnlyProduct";
import SafeImage from "@/components/shared/SafeImage";
import Pagination, { usePagination } from "@/components/shared/Pagination";
import { useAppDialog } from "@/components/shared/AppDialog";
import { Button, buttonClass } from "@/components/ui/Button";
import { StatusBadge } from "@/components/ui/StatusBadge";
import { useToast } from "@/components/ui/Toast";
import { NO_IMAGE } from "@/lib/defaults";
import { formatPrice } from "@/lib/format";
import { Modal } from "@/components/ui/Modal";
import { LiveShippingEditor } from "./LiveShippingEditor";
import { describeShipping, type LiveShipping } from "./LiveShippingField";

const KINDS = [["all", "전체"], ["voice", "말로 등록"], ["quick", "빠른 등록"]] as const;
type Kind = (typeof KINDS)[number][0];

function untilText(iso: string) {
  const d = new Date(iso);
  return `${d.getMonth() + 1}월 ${d.getDate()}일 ${d.getHours()}시${d.getMinutes() ? ` ${d.getMinutes()}분` : ""}까지 구매 가능`;
}
function state(item: LiveOnlyItem) {
  if (item.state === "live") return <StatusBadge tone="live">방송 중 판매</StatusBadge>;
  if (item.state === "open") return <StatusBadge tone="success" className="whitespace-normal" icon={<Clock3 size={12} className="shrink-0" aria-hidden="true" />}>{untilText(item.until!)}</StatusBadge>;
  if (item.state === "scheduled") return <StatusBadge tone="info">방송 시작 후 판매</StatusBadge>;
  return <StatusBadge tone="neutral">{item.isActive ? "판매 종료" : "내린 상품"}</StatusBadge>;
}

/**
 * 방송 상품 관리(2026-12-24) — 방송에서 만든 상품(말로 등록·빠른 등록)을 모아 보고, 정식 상품으로 바꾸거나 내린다.
 * AI 비서 탭(셀러·채널 방송실)과 셀러 상품 관리에서 쓴다. editable 은 상품 수정 화면이 열리는 셀러 상품 관리에서만 켠다.
 */
export default function LiveOnlyProductManager({ editable = false, reload = 0 }: { editable?: boolean; reload?: number }) {
  const { appConfirm } = useAppDialog();
  const toast = useToast();
  const [items, setItems] = useState<LiveOnlyItem[] | null>(null);
  const [error, setError] = useState("");
  const [kind, setKind] = useState<Kind>("all");
  const [busy, setBusy] = useState("");
  const [editing, setEditing] = useState<LiveOnlyItem | null>(null);

  const load = useCallback(async () => {
    try {
      const res = await roomFetch("/api/seller/live/quick-product", { cache: "no-store" });
      const data = await res.json().catch(() => ({}));
      if (!res.ok) throw new Error(data.error || "방송 상품을 불러오지 못했어요.");
      setItems(data.products);
      setError("");
    } catch (e) { setError((e as Error).message); }
  }, []);
  useEffect(() => { void load(); }, [load, reload]);

  const voice = (items ?? []).filter((p) => p.voice).length;
  const counts: Record<Kind, number> = { all: items?.length ?? 0, voice, quick: (items?.length ?? 0) - voice };
  const page = usePagination((items ?? []).filter((p) => kind === "all" || p.voice === (kind === "voice")), 10);

  const saveShipping = async (shipping: LiveShipping) => {
    if (!editing || busy) return;
    setBusy(editing.id);
    try {
      const res = await roomFetch("/api/seller/live/quick-product", {
        method: "PATCH", headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ action: "shipping", productId: editing.id, ...shipping }),
      });
      const data = await res.json().catch(() => ({}));
      if (!res.ok) throw new Error(data.error || "배송비를 변경하지 못했어요.");
      setEditing(null);
      toast.success("상품의 배송 조건을 변경했어요.");
      await load();
    } finally {
      setBusy("");
    }
  };

  const act = async (item: LiveOnlyItem, action: "convert" | "stop") => {
    const ok = await appConfirm(action === "convert"
      ? { title: "정식 상품으로 바꿀까요?", message: `“${item.name}”\n방송이 끝나도 계속 판매하는 일반 상품이 돼요.`, confirmText: "바꾸기" }
      : { title: "상품을 지금 내릴까요?", message: `“${item.name}”\n바로 구매할 수 없게 돼요. 이미 들어온 주문은 그대로 남아요.`, confirmText: "내리기", type: "warning" });
    if (!ok) return;
    setBusy(item.id);
    try {
      const res = await roomFetch("/api/seller/live/quick-product", {
        method: "PATCH", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ productId: item.id, action }),
      });
      const data = await res.json().catch(() => ({}));
      if (!res.ok) throw new Error(data.error || "바꾸지 못했어요.");
      toast.success(action === "convert" ? "정식 상품으로 바꿨어요" : "상품을 내렸어요");
      await load();
    } catch (e) { toast.error((e as Error).message); } finally { setBusy(""); }
  };

  return (
    <section id="live-only-products" data-testid="live-only-products" className="mb-4 scroll-mt-20 rounded-2xl border border-gray-200 bg-white p-4 text-gray-900 sm:p-6">
      <h2 className="flex items-center gap-2 text-base font-extrabold">
        <Package size={19} aria-hidden="true" className="text-brand-600" /> 방송 상품 관리
      </h2>
      <p className="mt-2 break-keep text-[13px] leading-relaxed text-gray-600">방송에서 말로 등록하거나 빠른 등록으로 만든 상품이에요. <strong className="text-brand-800">방송 중과 방송 종료 후 24시간</strong> 동안만 팔려요. 계속 팔려면 정식 상품으로 바꿔 주세요.</p>
      {error ? (
        <p role="alert" className="mt-3 text-[13px] text-red-600">{error} <button type="button" className="underline" onClick={() => void load()}>다시 시도</button></p>
      ) : !items ? (
        <p className="mt-4 flex items-center gap-2 text-sm text-gray-600"><Loader2 size={16} aria-hidden="true" className="animate-spin" />불러오는 중…</p>
      ) : !items.length ? (
        <p className="mt-4 flex flex-col items-center gap-2 rounded-xl bg-gray-50 px-4 py-6 text-center text-[13px] text-gray-600"><PackageOpen size={28} className="text-brand-500" aria-hidden="true" />아직 방송에서 만든 상품이 없어요.</p>
      ) : (
        <>
          <div className="mt-4 flex w-fit max-w-full flex-wrap gap-1 rounded-xl bg-gray-100 p-1" role="group" aria-label="등록 방법">
            {KINDS.map(([key, label]) => (
              <button key={key} type="button" aria-pressed={kind === key} onClick={() => { setKind(key); page.setPage(1); }}
                className={`min-h-10 rounded-lg px-2 text-xs font-bold transition-colors sm:px-4 sm:text-sm ${kind === key ? "bg-white text-brand-700 shadow-sm" : "text-gray-600 hover:text-gray-900"}`}>
                {label} <span className="tabular-nums">{counts[key]}</span>
              </button>
            ))}
          </div>
          {page.pageItems.length === 0 && <p className="py-6 text-center text-sm text-gray-600">이 방법으로 등록한 상품이 없어요.</p>}
          <ul className="mt-2 divide-y divide-gray-100">
            {page.pageItems.map((item) => (
              <li key={item.id} className="grid grid-cols-[auto_minmax(0,1fr)] items-center gap-3 py-4 sm:gap-4 lg:grid-cols-[auto_minmax(0,1fr)_auto]">
                <SafeImage src={item.thumbnail || NO_IMAGE} alt="" className="h-[72px] w-[72px] rounded-xl bg-gray-100 object-cover sm:h-20 sm:w-20" />
                <div className="min-w-0">
                  <p className="break-words text-[15px] font-bold leading-snug [overflow-wrap:anywhere]">{item.name}</p>
                  <p className="mt-0.5 flex flex-wrap items-baseline gap-x-2 text-xs text-gray-600">
                    <strong className="text-base font-extrabold text-gray-900">{formatPrice(item.price)}</strong>
                    <span>{item.stock > 0 ? `재고 ${item.stock}개` : "품절"}</span>
                    <span>{item.voice ? "말로 등록" : "빠른 등록"}</span>
                  </p>
                  <p className="mt-1 break-keep text-[13px] font-medium text-gray-700">{item.shippingFee > 0 ? "배송비 " : ""}{describeShipping(item)}</p>
                  <div className="mt-1.5">{state(item)}</div>
                </div>
                <div className="col-span-full flex flex-wrap justify-end gap-1.5 lg:col-span-1">
                  {editable && <Link href={`/seller/products/${item.id}/edit`} className={buttonClass("secondary", "sm", { className: "h-10 flex-1 sm:flex-none" })}>수정</Link>}
                  <Button size="sm" variant="secondary" className="h-10 flex-auto sm:flex-none" disabled={!!busy} onClick={() => setEditing(item)}>배송비 변경</Button>
                  <Button size="sm" variant="secondary" className="h-10 flex-auto border-brand-200 bg-brand-50 text-brand-700 hover:bg-brand-100 sm:flex-none" disabled={!!busy} onClick={() => void act(item, "convert")}>정식 상품으로</Button>
                  {item.isActive && <Button size="sm" variant="secondary" className="h-10 flex-1 sm:flex-none" disabled={!!busy} onClick={() => void act(item, "stop")}>내리기</Button>}
                </div>
              </li>
            ))}
          </ul>
          <Pagination currentPage={page.page} totalPages={page.totalPages} onPageChange={page.setPage} />
        </>
      )}
      {editing && <Modal open size="sm" title="배송비 변경" description={editing.name}
        closeOnEsc={!busy} onClose={() => { if (!busy) setEditing(null); }}>
        <LiveShippingEditor label="이 상품의 배송 조건" value={editing} onApply={saveShipping}
          action="배송비 저장" onCancel={() => setEditing(null)} />
      </Modal>}
    </section>
  );
}
