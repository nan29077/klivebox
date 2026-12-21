"use client";

import { useRoomLinks, useHostRoom } from "@/components/live/useHostRoom";
import { roomFetch } from "@/lib/live/roomClient";
import Link from "next/link";
import { useState } from "react";
import { useRouter } from "next/navigation";
import { Check, ExternalLink, FileText, LayoutGrid, Layers, AlertTriangle, ChevronRight } from "lucide-react";
import { useAppDialog } from "@/components/shared/AppDialog";
import { useToast } from "@/components/ui/Toast";
import { cn } from "@/lib/utils";
import ProductTypeGuideButton from "@/components/seller/ProductTypeGuide";
import {
  SHOP_SALES_MODE,
  SHOP_SALES_MODE_OPTIONS,
  showsOrderForm,
  showsProducts,
  type ShopSalesMode,
} from "@/lib/shopSalesMode";

/**
 * 샵 관리 > 기본 정보 맨 위 — "셀러샵 판매 방식" 카드 3장.
 * 셀러가 하나만 고르면 구매자 셀러샵이 그에 맞게 바뀐다. 바꾸기 전에 무엇이 달라지는지 확인창으로 알린다.
 * 아래 "지금 셀러샵 상태" 는 고른 방식에서 실제로 구매자에게 무엇이 보이는지 점검해 준다.
 */
export interface ShopSalesModeStatus {
  /** 상품 탭 — 상품 관리에서 등록·신청한 상품 (셀러샵에 진열 스위치) */
  productTabOn: boolean;
  productTabCount: number;
  /** 일반상품 탭 — 간편 상품 노출 스위치 */
  directTabOn: boolean;
  directProductCount: number;
  /** 라이브 탭 — 샵 기능 관리의 라이브 커머스 */
  liveTabOn: boolean;
  orderFormExposureOn: boolean;
  /** 주문서 상품 입력 방식 이름 (예: "간편 상품 선택") */
  orderInputLabel: string;
  quickProductCount: number;
}

const ICONS = {
  [SHOP_SALES_MODE.ORDER_FORM]: FileText,
  [SHOP_SALES_MODE.PRODUCTS]: LayoutGrid,
  [SHOP_SALES_MODE.BOTH]: Layers,
} as const;

const CONFIRM_LINES: Record<ShopSalesMode, string[]> = {
  ORDER_FORM: [
    "주문서 노출을 켜면 셀러샵 홈에 주문서가 펼쳐져요. 노출을 끄면 상품 목록을 대신 보여줘요.",
    "상품 탭과 장바구니는 구매자에게 보이지 않아요.",
    "이미 받은 주문과 라이브 방송 화면의 판매는 그대로예요.",
  ],
  PRODUCTS: [
    "셀러샵에서 [주문서 작성하기] 버튼이 사라져요.",
    "평생번호 자동 회신의 주문서 링크는 셀러샵 홈으로 열려요.",
    "상품 번호가 들어간 구매링크는 그대로 주문서로 받아요.",
    "이미 받은 주문서는 지금처럼 처리돼요.",
  ],
  BOTH: ["상품을 진열하고 주문서 노출을 켰을 때 주문서 버튼도 보여줘요."],
};

export default function ShopSalesModePicker({
  initialMode,
  chosen,
  shopSlug,
  status,
}: {
  initialMode: ShopSalesMode;
  /** 셀러가 직접 고른 적이 있는지 (false 면 기본값 "둘 다" 로 보이는 중) */
  chosen: boolean;
  shopSlug: string;
  status: ShopSalesModeStatus;
}) {
  const router = useRouter();
  const toast = useToast();
  const { appConfirm } = useAppDialog();
  const links = useRoomLinks();
  const hostRoom = useHostRoom();
  const [mode, setMode] = useState<ShopSalesMode>(initialMode);
  const [isChosen, setIsChosen] = useState(chosen);
  const [saving, setSaving] = useState<ShopSalesMode | null>(null);
  // 셀러샵 주문서 노출 — 꺼져 있으면 여기서 바로 켤 수 있게(2026-12-21 구영 님 요청)
  const [exposureOn, setExposureOn] = useState(status.orderFormExposureOn);
  const [exposureSaving, setExposureSaving] = useState(false);

  const turnOnExposure = async () => {
    if (exposureSaving) return;
    setExposureSaving(true);
    try {
      const res = await roomFetch("/api/seller/shop-orders/visibility", {
        method: "PUT",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ enabled: true }),
      });
      const data = await res.json().catch(() => ({}));
      if (!res.ok) throw new Error(data.error || "주문서 노출 설정을 저장하지 못했습니다.");
      setExposureOn(true);
      toast.success("셀러샵에 주문서를 다시 보여줘요.");
      router.refresh();
    } catch (e: any) {
      toast.error(e?.message || "주문서 노출 설정을 저장하지 못했습니다.");
    } finally {
      setExposureSaving(false);
    }
  };

  const choose = async (next: ShopSalesMode) => {
    if (saving) return;
    if (next === mode && isChosen) return;
    const label = SHOP_SALES_MODE_OPTIONS.find((o) => o.value === next)?.label ?? "";
    const ok = await appConfirm({
      title: `"${label}"(으)로 바꿀까요?`,
      message: CONFIRM_LINES[next].map((l) => `· ${l}`).join("\n"),
      confirmText: "바꾸기",
    });
    if (!ok) return;

    setSaving(next);
    try {
      const res = await roomFetch("/api/seller/shop-mode", {
        method: "PUT",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ mode: next }),
      });
      const data = await res.json().catch(() => ({}));
      if (!res.ok) throw new Error(data.error || "판매 방식을 저장하지 못했습니다.");
      setMode(next);
      setIsChosen(true);
      toast.success(`셀러샵 판매 방식을 "${label}"(으)로 바꿨어요`);
      router.refresh();
    } catch (e: any) {
      toast.error(e?.message || "판매 방식을 저장하지 못했습니다.");
    } finally {
      setSaving(null);
    }
  };

  // 주문서로 받기 + 주문서 노출 끔이면 구매자에게는 상품 진열 화면이 보인다(2026-12-21)
  const productsOn = showsProducts(mode) || (mode === SHOP_SALES_MODE.ORDER_FORM && !exposureOn);
  const orderOn = showsOrderForm(mode);
  const nothingVisible =
    mode === SHOP_SALES_MODE.PRODUCTS && !status.productTabOn && !status.directTabOn && !status.liveTabOn;

  return (
    <section className="bg-white rounded-xl border border-gray-100 p-4 sm:p-5 mb-4" aria-labelledby="shop-sales-mode-title">
      <div className="flex items-start justify-between gap-3">
        <div className="min-w-0">
          <h2 id="shop-sales-mode-title" className="text-sm font-bold text-gray-900">
            셀러샵 판매 방식
          </h2>
          <p className="text-xs text-gray-500 mt-0.5 leading-relaxed">
            구매자가 내 셀러샵에서 무엇을 보게 할지 골라요. 언제든 바꿀 수 있어요.
          </p>
        </div>
        <a
          href={`/shop/${encodeURIComponent(shopSlug)}`}
          target="_blank"
          rel="noopener noreferrer"
          className="shrink-0 inline-flex items-center gap-1 text-[12px] font-semibold text-brand-700 hover:text-brand-800"
        >
          내 셀러샵 보기 <ExternalLink size={12} aria-hidden />
        </a>
      </div>

      {!isChosen && (
        <p className="mt-3 inline-flex items-center gap-1.5 rounded-full bg-brand-50 border border-brand-200 px-3 py-1 text-[11.5px] font-semibold text-brand-800">
          아직 고르지 않아 &lsquo;둘 다&rsquo;로 보이고 있어요
        </p>
      )}

      <div className="mt-3 grid gap-2.5 sm:grid-cols-3" role="radiogroup" aria-label="셀러샵 판매 방식">
        {SHOP_SALES_MODE_OPTIONS.map((opt) => {
          const on = mode === opt.value;
          const ModeIcon = ICONS[opt.value];
          return (
            <button
              key={opt.value}
              type="button"
              role="radio"
              aria-checked={on}
              onClick={() => choose(opt.value)}
              disabled={saving !== null}
              className={cn(
                "relative text-left rounded-xl border p-3 transition-colors disabled:cursor-wait flex items-center gap-3 sm:block",
                on
                  ? "border-brand-500 bg-brand-50/50 ring-2 ring-brand-500/20"
                  : "border-gray-200 bg-white hover:border-brand-300 hover:bg-brand-50/30",
              )}
            >
              {on && (
                <span className="absolute top-2.5 right-2.5 inline-flex items-center gap-0.5 rounded-full bg-brand-600 px-2 py-0.5 text-[10.5px] font-bold text-white">
                  <Check size={11} strokeWidth={3} aria-hidden /> 사용 중
                </span>
              )}
              <ModePreview mode={opt.value} active={on} />
              <span className="min-w-0 flex-1 block pr-14 sm:pr-0">
              <span className="sm:mt-2.5 flex items-center gap-1.5 text-[13.5px] font-bold text-gray-900">
                <ModeIcon size={15} className={on ? "text-brand-600" : "text-gray-400"} aria-hidden />
                {opt.label}
                {saving === opt.value && (
                  <span className="ml-1 h-3 w-3 animate-spin rounded-full border-2 border-brand-500 border-t-transparent" aria-hidden />
                )}
              </span>
              <span className="mt-1 block text-[11.5px] leading-relaxed text-gray-500">{opt.desc}</span>
              </span>
            </button>
          );
        })}
      </div>

      {/* 지금 셀러샵 상태 — 고른 방식에서 구매자에게 실제로 무엇이 보이는지 */}
      <div className="mt-4 rounded-xl bg-gray-50 border border-gray-100 p-3">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <p className="text-[12px] font-bold text-gray-700">지금 구매자에게 보이는 것</p>
          <ProductTypeGuideButton variant="link" />
        </div>
        <ul className="mt-2 space-y-1.5">
          {orderOn && (
            <StatusRow
              on={exposureOn}
              title="주문서"
              detail={
                exposureOn
                  ? [
                      status.orderInputLabel,
                      status.quickProductCount > 0 ? `주문서 상품 ${status.quickProductCount}개` : null,
                    ].filter(Boolean).join(" · ")
                  : "주문서 노출이 꺼져 있어요."
              }
              href={exposureOn ? links.tool("orders") : undefined}
              linkLabel={exposureOn ? "주문 관리" : undefined}
              action={exposureOn ? undefined : { label: "켜기", onClick: turnOnExposure, busy: exposureSaving }}
            />
          )}
          {productsOn && (
            <>
              <StatusRow
                on={status.productTabOn}
                title="상품 탭"
                detail={status.productTabOn ? `등록·신청한 상품 ${status.productTabCount}개` : "꺼져 있어요"}
                href={hostRoom ? undefined : "/seller/products"}
                linkLabel={status.productTabOn ? "상품 관리" : "켜러 가기"}
              />
              <StatusRow
                on={status.directTabOn}
                title="일반상품 탭"
                detail={status.directTabOn ? `간편 상품 ${status.directProductCount}개` : "꺼져 있어요"}
                href={hostRoom ? undefined : "/seller/products?tab=direct"}
                linkLabel={status.directTabOn ? "간편 상품" : "켜러 가기"}
              />
              <StatusRow
                on={status.liveTabOn}
                title="라이브 탭"
                detail={status.liveTabOn ? "방송 중인 상품이 보여요" : "꺼져 있어요 · 위 '라이브 설정' 탭에서 켜요"}
              />
            </>
          )}
          {mode === SHOP_SALES_MODE.PRODUCTS && (
            <li className="pt-1 text-[11.5px] leading-relaxed text-gray-500">
              평생번호 문자로 보낸 상품 번호 구매링크는 그대로 주문서로 받아요.
            </li>
          )}
          {mode === SHOP_SALES_MODE.ORDER_FORM && exposureOn && (
            <li className="pt-1 text-[11.5px] leading-relaxed text-gray-500">
              등록한 상품은 그대로 남아 있어요. 판매 방식을 다시 바꾸면 바로 보여요.
            </li>
          )}
        </ul>

        {nothingVisible && (
          <p className="mt-3 flex items-start gap-1.5 rounded-lg bg-red-50 border border-red-100 px-3 py-2 text-[12px] font-semibold text-red-600">
            <AlertTriangle size={14} className="mt-0.5 shrink-0" aria-hidden />
            지금은 구매자에게 보일 상품이 없어요. 위 탭 중 하나 이상을 켜 주세요.
          </p>
        )}
      </div>
    </section>
  );
}

function StatusRow({
  on,
  title,
  detail,
  href,
  linkLabel,
  action,
}: {
  on: boolean;
  title: string;
  detail: string;
  href?: string;
  linkLabel?: string;
  /** 링크 대신 바로 실행하는 작은 버튼(예: 주문서 노출 [켜기]) */
  action?: { label: string; onClick: () => void; busy?: boolean };
}) {
  return (
    <li className="flex items-center gap-2.5">
      <span
        className={cn(
          "inline-flex h-5 shrink-0 items-center rounded-full px-2 text-[10.5px] font-bold",
          on ? "bg-emerald-50 text-emerald-700 border border-emerald-200" : "bg-white text-gray-400 border border-gray-200",
        )}
      >
        {on ? "보임" : "꺼짐"}
      </span>
      <span className="min-w-0 flex-1 text-[12.5px] leading-snug text-gray-700">
        <b className="font-semibold text-gray-900">{title}</b>
        <span className="text-gray-500"> · {detail}</span>
      </span>
      {href && linkLabel && (
        <Link
          href={href}
          className="shrink-0 inline-flex items-center text-[11.5px] font-semibold text-brand-700 hover:text-brand-800"
        >
          {linkLabel}
          <ChevronRight size={13} aria-hidden />
        </Link>
      )}
      {action && (
        <button
          type="button"
          onClick={action.onClick}
          disabled={action.busy}
          className="shrink-0 inline-flex h-7 items-center rounded-lg bg-brand-600 px-3 text-[11.5px] font-bold text-white hover:bg-brand-700 disabled:opacity-60"
        >
          {action.busy ? "켜는 중…" : action.label}
        </button>
      )}
    </li>
  );
}

/** 카드 안의 작은 휴대폰 미리보기 — 방식마다 셀러샵 첫 화면 모양을 단순하게 그린다 */
function ModePreview({ mode, active }: { mode: ShopSalesMode; active: boolean }) {
  const accent = active ? "bg-brand-400" : "bg-brand-200";
  const soft = active ? "bg-brand-100" : "bg-gray-100";
  return (
    <div className="flex-none flex justify-center rounded-lg sm:bg-white/70 sm:py-2" aria-hidden>
      <div className="w-[48px] h-[70px] sm:w-[64px] sm:h-[92px] rounded-[10px] border border-gray-200 bg-white p-1.5 flex flex-col gap-1">
        <div className="h-1.5 w-full rounded-full bg-gray-200" />
        {mode === SHOP_SALES_MODE.ORDER_FORM && (
          <div className={cn("flex-1 rounded-md p-1 flex flex-col gap-1", soft)}>
            <div className="h-1.5 w-3/4 rounded-full bg-white" />
            <div className="h-1.5 w-full rounded-full bg-white" />
            <div className="h-1.5 w-full rounded-full bg-white" />
            <div className={cn("mt-auto h-2.5 w-full rounded", accent)} />
          </div>
        )}
        {mode === SHOP_SALES_MODE.PRODUCTS && (
          <div className="flex-1 grid grid-cols-2 gap-1">
            <div className={cn("rounded", soft)} />
            <div className={cn("rounded", soft)} />
            <div className={cn("rounded", soft)} />
            <div className={cn("rounded", soft)} />
          </div>
        )}
        {mode === SHOP_SALES_MODE.BOTH && (
          <>
            <div className={cn("h-2.5 w-full rounded", accent)} />
            <div className="flex-1 grid grid-cols-2 gap-1">
              <div className={cn("rounded", soft)} />
              <div className={cn("rounded", soft)} />
              <div className={cn("rounded", soft)} />
              <div className={cn("rounded", soft)} />
            </div>
          </>
        )}
        <div className="h-1.5 w-full rounded-full bg-gray-100" />
      </div>
    </div>
  );
}
