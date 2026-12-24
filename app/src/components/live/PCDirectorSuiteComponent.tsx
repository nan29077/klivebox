"use client";
import { nameCardDisplaySrc } from "@/lib/live/nameCardShared";
import WatchGame from "@/components/games/WatchGame";

import { liveScheduleText } from "@/lib/live/scheduleText";
import { shippingLabel } from "@/lib/shipping";
import type { LiveSaleState } from "@/lib/productAccess";
import LiveSellerAvatar from "@/components/live/LiveSellerAvatar";

import NoImagePlaceholder from "@/components/shared/NoImagePlaceholder";
import { useState, useRef, useEffect, RefObject, useCallback, type ReactNode } from "react";
import Link from "next/link";
import {
  Share2, ShoppingCart, Send, Radio,
  Truck,
  Eye, Loader2,
  ChevronRight, Package,
  Gift, Info, Tag, Clock, Bell,
  ShoppingBag, Star,
  ArrowLeft, Copy, Ticket, CheckCircle,
  ExternalLink, Store,
  Gamepad2,
} from "lucide-react";
import { LiveHeart, PlaybackControls, WaitingForVideo } from "./WatchControls";
import ChatLine from "./ChatLine";
import NoSignalScreen from "./NoSignalScreen";
import { useChatAutoScroll } from "@/lib/useChatAutoScroll";
import ChatPinBar from "./ChatPinBar";
import { FROZEN_NOTICE, type PublicChatState } from "@/lib/live/chatShared";

/** 방송 주인 대화명 색 — 어두운 화면에서 잘 보이는 밝은 노랑(2026-12-16) */
export const OWNER_NAME_COLOR = "#FFD84D";

// ── 색상 상수 ──────────────────────────────────────────────────────
const AMBER = "#0050C8";
const AMBER_BG = "rgba(0,80,200,0.12)";

// ── 숫자 포맷 ──────────────────────────────────────────────────────
const fmt = (n: number) =>
  n >= 10000 ? `${(n / 10000).toFixed(1)}만` : n >= 1000 ? `${(n / 1000).toFixed(1)}천` : n.toLocaleString();

// ── Props ──────────────────────────────────────────────────────────
export interface PCDirectorSuiteProps {
  channel: any;
  liveStream: any;
  products: any[];
  coupons: any[];
  youtubeUrl?: string;
  /** 영상이 실제 방송보다 늦은 시간(초) — 게임 결과를 영상과 맞춘다(2026-12-22) */
  videoDelay?: () => number | null;
  videoNode?: ReactNode; // 자체 송출(IVS) 플레이어 등 — 있으면 유튜브 iframe 대신 이 노드를 영상 영역에 넣는다
  noSignal?: boolean; // 지난 방송 유튜브 영상이 내려감 → 노시그널 화면
  onBack: () => void;
  onOpenCart?: () => void;
  onAddToCart?: (productId: string) => void;
  onBuyClick?: (productId: string) => void;
  onClaimCoupon?: (couponId: string) => void;
  onShare?: () => void;
  onOpenNotices?: () => void;
  onFollowToggle?: () => void;
  onLike?: () => void;
  onChatSend?: (message: string) => Promise<boolean>;
  onMuteToggle?: () => void;
  onPauseToggle?: () => void;
  /** 자체 송출 방송 중 돌려보기 켜기/끄기(2026-12-20, 녹화 주소 있을 때만) */
  onRewindToggle?: () => void;
  rewinding?: boolean;
  /** 화면 속 작은 창(2026-12-20, 자체 송출·지원 브라우저만) */
  onSystemPip?: () => void;
  cartCount?: number;
  cartLoading?: string | null;
  couponClaimed?: Record<string, boolean>;
  couponClaimLoading?: string | null;
  chatMessages?: any[];
  liked?: boolean;
  likeAnim?: number[];
  followed?: boolean;
  /** 머리줄 [구독] 버튼(2026-11-24) — 시청 화면에서 넣어 준다 */
  subscribeSlot?: React.ReactNode;
  productControls?: React.ReactNode;
  playbackReady?: boolean;
  muted?: boolean;
  isPaused?: boolean;
  iframeRef?: RefObject<HTMLIFrameElement | null>;
  /** 고정 공지·얼리기·느린 채팅(2026-12-16) */
  chatState?: PublicChatState | null;
  /** 진행자 본인인지 — 얼리기 중에도 입력할 수 있다 */
  isHost?: boolean;
  /** 영상 위에 겹치는 연출(방송 효과·좋아요 하트) — 화면 터치를 막지 않는다 */
  stageOverlay?: ReactNode;
}

// "chat" 탭 제거
type RailTab = "products" | "coupon" | "intro" | "benefits";

/** 시청 화면의 소개 바, 상품 목록과 장바구니에 같은 판매 상태를 표시한다. */
export function liveSaleLabel(state?: LiveSaleState) {
  if (state === "SOLD_OUT") return "품절";
  if (state === "WAIT") return "방송 시작 후 구매";
  if (state === "ENDED") return "판매 종료";
  return null;
}

export function LiveProductActions({
  productId, saleState, onAddToCart, onBuyClick, cartLoading, list = false, dark = false,
}: Pick<PCDirectorSuiteProps, "onAddToCart" | "onBuyClick" | "cartLoading"> & {
  productId: string; saleState?: LiveSaleState; list?: boolean; dark?: boolean;
}) {
  const blocked = !!liveSaleLabel(saleState);
  const size = list ? "h-10 px-3 text-xs" : "h-11 px-2.5 text-xs lg:px-4 lg:text-sm";
  const button = `inline-flex items-center justify-center gap-1 whitespace-nowrap rounded-lg font-bold transition-colors disabled:cursor-not-allowed disabled:opacity-50 ${size}`;
  return (
    <div className={`flex shrink-0 gap-1.5 ${list ? "flex-col" : "items-center"}`} onClick={e => e.stopPropagation()}>
      {onAddToCart && (
        <button
          type="button"
          title="장바구니 담기"
          data-testid={list ? "live-list-cart" : undefined}
          disabled={blocked || !!cartLoading}
          onClick={() => onAddToCart(productId)}
          className={`${button} ${dark ? "border border-brand-400/60 text-brand-200 enabled:hover:bg-brand-500/20" : "bg-brand-50 text-brand-700 enabled:hover:bg-brand-100"}`}
        >
          {cartLoading === productId ? <Loader2 size={15} className="animate-spin" /> : <ShoppingCart size={15} />}
          담기
        </button>
      )}
      <button
        type="button"
        data-testid={list ? "live-list-buy" : undefined}
        disabled={blocked || !onBuyClick}
        onClick={() => onBuyClick?.(productId)}
        className={`${button} bg-brand-600 text-white enabled:hover:bg-brand-700`}
      >
        구매하기
      </button>
    </div>
  );
}

export default function PCDirectorSuiteComponent({
  channel,
  liveStream,
  products,
  coupons,
  youtubeUrl,
  videoNode,
  videoDelay,
  noSignal,
  onBack,
  onOpenCart,
  onAddToCart,
  onBuyClick,
  onClaimCoupon,
  onShare,
  onOpenNotices,
  onFollowToggle,
  onLike,
  onChatSend,
  onMuteToggle,
  onPauseToggle,
  onRewindToggle,
  rewinding = false,
  onSystemPip,
  cartCount = 0,
  cartLoading = null,
  couponClaimed = {},
  couponClaimLoading = null,
  chatMessages = [],
  liked = false,
  likeAnim = [],
  followed = false,
  subscribeSlot,
  productControls,
  playbackReady = false,
  muted = false,
  isPaused = false,
  iframeRef,
  chatState,
  isHost = false,
  stageOverlay,
}: PCDirectorSuiteProps) {
  const [rightTab, setRightTab] = useState<RailTab>("products");
  const [chatInput, setChatInput] = useState("");
  const chatEndRef = useRef<HTMLDivElement>(null);
  const localIframeRef = useRef<HTMLIFrameElement>(null);
  const frameRef = iframeRef ?? localIframeRef;

  const seller = channel ?? liveStream?.seller;
  const presenter = liveStream?.appearSeller ?? channel?.appearSeller;
  const roomName = liveStream?.roomTitle || liveStream?.siteTitle || seller?.shopName;
  const isLive = liveStream?.status === "LIVE";
  const isEnded = liveStream?.status === "ENDED";
  const isScheduled = liveStream?.status === "SCHEDULED";
  // 예약 방송 시각(2026-12-17)
  const scheduleText = isScheduled ? liveScheduleText(liveStream?.scheduledAt) : null;

  const exposedProduct = products.find((p: any) => p.isActive) ?? null;

  const externalLinkUrl = !youtubeUrl && !videoNode && !noSignal && liveStream?.externalUrl ? liveStream.externalUrl : null;
  // 채팅 얼리기 중에는 진행자만 입력할 수 있다(2026-12-16)
  const chatFrozen = isLive && !!chatState?.frozen && !isHost;

  // 채팅 자동 스크롤 — 위로 올려 지난 채팅을 읽는 중이면 끌어내리지 않는다
  const chatScrollRef = useRef<HTMLDivElement>(null);
  useChatAutoScroll(chatScrollRef, chatMessages?.[0]?.id);

  const sending = useRef(false);
  const handleChat = async () => {
    if (!chatInput.trim() || sending.current || !onChatSend) return;
    sending.current = true;
    try {
      if (!await onChatSend(chatInput.trim())) return;
      setChatInput(current => current === chatInput ? "" : current);
    } finally {
      sending.current = false;
    }
    setTimeout(() => {
      const el = chatScrollRef.current;
      if (el) el.scrollTop = el.scrollHeight;
    }, 100);
  };

  // ── LEFT RAIL (chat 탭 제거) ────────────────────────────────────
  const railItems = [
    { tab: "products" as RailTab, icon: <ShoppingBag size={20} />, label: "상품" },
    { tab: "coupon" as RailTab, icon: <Ticket size={20} />, label: "쿠폰" },
    { tab: "intro" as RailTab, icon: <Info size={20} />, label: "라이브 소개" },
    { tab: "benefits" as RailTab, icon: <Gift size={20} />, label: "혜택" },
  ];

  // ── 상품 목록 렌더 ──────────────────────────────────────────────
  const renderProducts = () => (
    <div>
      <div className="px-4 py-2.5 flex items-center justify-between border-b border-white/10">
        <span className="text-[11px] font-bold text-white/60 tracking-wider uppercase">상품 목록</span>
        <span className="text-[11px] font-bold text-brand-200">{products.length}개</span>
      </div>
      {products.map((lp: any) => {
        const dp = lp.livePrice
          ? Math.round(((lp.product.basePrice - Number(lp.livePrice)) / lp.product.basePrice) * 100)
          : 0;
        const price = Number(lp.livePrice) || lp.product.basePrice;
        const unavailable = liveSaleLabel(lp.saleState);
        return (
          <div
            key={lp.id}
            className={`flex items-center gap-3 border-b border-white/[0.06] border-l-[3px] px-3 py-3 ${lp.isActive ? "border-l-brand-400 bg-brand-500/10" : "border-l-transparent"}`}
          >
            <div
              role="button" tabIndex={unavailable ? -1 : 0} aria-disabled={!!unavailable}
              onClick={() => { if (!unavailable) onBuyClick?.(lp.product.id); }}
              onKeyDown={e => {
                if (!unavailable && (e.key === "Enter" || e.key === " ")) {
                  e.preventDefault();
                  onBuyClick?.(lp.product.id);
                }
              }}
              className={`flex min-w-0 flex-1 items-center gap-3 rounded-xl text-left focus-visible:outline-brand-300 ${unavailable ? "cursor-default" : "cursor-pointer hover:bg-white/[0.04]"}`}
            >
              <div className="relative flex-shrink-0">
                {/* 썸네일 배경은 밝게 유지 — no-image.png 등 투명 PNG 는 어두운 회색 선화라
                    어두운 배경 위에 올리면 거의 보이지 않는다 (불투명 사진은 영향 없음) */}
                <div className="w-[68px] h-[68px] rounded-xl bg-gray-100 border border-white/10 overflow-hidden relative">
                  {lp.product.thumbnail
                    ? <img
                        src={nameCardDisplaySrc(lp.product.thumbnail)}
                        alt=""
                        className="absolute inset-0 w-full h-full object-cover"
                        loading="eager"
                        onError={e => { e.currentTarget.src = '/no-image.png'; }}
                      />
                    : <NoImagePlaceholder className="absolute inset-0 w-full h-full" />
                  }
                </div>
                {lp.isActive && isLive && (
                  <span className="absolute -top-1.5 -left-1.5 text-white text-[8px] font-bold px-1.5 py-0.5 rounded-md leading-none" style={{ backgroundColor: "#ff3b5c" }}>LIVE</span>
                )}
                <span className="absolute -top-1.5 -right-1.5 text-white text-[9px] font-bold min-w-[18px] h-[18px] px-1 rounded-full flex items-center justify-center leading-none" style={{ backgroundColor: AMBER }}>#{lp.sortOrder + 1}</span>
              </div>
              <div className="flex-1 min-w-0 flex flex-col justify-center">
                <p className="text-[13px] text-white font-semibold line-clamp-2 leading-[1.45]">{lp.product.name}</p>
                <div className="flex flex-wrap items-baseline gap-x-1.5 mt-1.5">
                  {dp > 0 && <span className="text-[14px] font-bold" style={{ color: "#ff3b5c" }}>{dp}%</span>}
                  <span className="text-[14px] font-bold text-white">{price.toLocaleString()}원</span>
                </div>
                {lp.livePrice && lp.product.basePrice !== Number(lp.livePrice) && (
                  <span className="text-[11px] text-white/60 line-through mt-0.5">{lp.product.basePrice.toLocaleString()}원</span>
                )}
                <div className="mt-1.5">
                  {unavailable ? (
                    <span className="text-xs font-bold text-rose-200">{unavailable}</span>
                  ) : (
                    <span className="inline-flex items-center gap-1 rounded bg-emerald-900/30 px-1.5 py-0.5 text-[11px] font-medium text-emerald-300"><Truck size={12} className="shrink-0" />{shippingLabel(lp.product, price)}</span>
                  )}
                </div>
              </div>
            </div>
            <LiveProductActions list dark productId={lp.product.id} saleState={lp.saleState}
              onAddToCart={onAddToCart} onBuyClick={onBuyClick} cartLoading={cartLoading} />
          </div>
        );
      })}
      {products.length === 0 && (
        <div className="flex flex-col items-center justify-center py-16 text-white/60">
          <Package size={36} className="mb-3" />
          <p className="text-[13px]">등록된 상품이 없습니다</p>
        </div>
      )}
    </div>
  );

  // ── 쿠폰 렌더 ──────────────────────────────────────────────────
  const renderCoupons = () => (
    <div className="px-4 py-4 space-y-4 min-h-0">
      {coupons && coupons.length > 0 ? coupons.map((coupon: any) => {
        const isSoldOut = coupon.maxCount !== null && coupon.issuedCount >= coupon.maxCount;
        const isClaimed = couponClaimed[coupon.id];
        return (
          <div key={coupon.id} className="relative overflow-hidden border-2 border-dashed rounded-2xl p-4"
            style={{ borderColor: isSoldOut ? "#ffffff15" : AMBER }}>
            <div className="absolute right-3 top-3 opacity-[0.06]"><Ticket size={52} style={{ color: AMBER }} /></div>
            <div className="mb-2">
              <span className="text-[24px] font-black" style={{ color: isSoldOut ? "#ffffff25" : AMBER }}>
                {coupon.discountValue.toLocaleString()}{coupon.discountType === "PERCENT" ? "%" : "원"}
              </span>
              <span className="text-sm text-white/60 ml-1.5">할인</span>
            </div>
            <div className="flex items-center gap-2 bg-white/10 rounded-xl px-3 py-2 mb-3">
              <code className="text-sm font-mono font-bold text-white/80 flex-1 tracking-wider">{coupon.code}</code>
              <button
                onClick={() => { navigator.clipboard.writeText(coupon.code); }}
                className="flex items-center gap-1 text-[11px] font-semibold px-2.5 py-1 rounded-lg"
                style={{ color: AMBER, backgroundColor: AMBER_BG }}
              >
                <Copy size={11} /> 복사
              </button>
            </div>
            <div className="space-y-0.5 mb-3">
              <p className="text-[11px] text-white/60">· 유효기간: 라이브 종료 후 {coupon.validDays}일</p>
              {coupon.minOrderAmount != null && coupon.minOrderAmount > 0 && (
                <p className="text-[11px] text-white/60">· 최소 주문금액: {coupon.minOrderAmount.toLocaleString()}원 이상</p>
              )}
              {coupon.maxCount != null && (
                <p className="text-[11px] text-white/60">· 발급: {coupon.issuedCount}/{coupon.maxCount}개 {isSoldOut && <span className="text-red-400 font-medium">매진</span>}</p>
              )}
            </div>
            {isSoldOut && !isClaimed ? (
              <div className="w-full py-2.5 text-center text-sm font-bold text-white/25 bg-white/5 rounded-xl">매진</div>
            ) : isClaimed ? (
              <div className="w-full py-2.5 text-center text-sm font-bold flex items-center justify-center gap-1.5 rounded-xl" style={{ color: AMBER, backgroundColor: AMBER_BG }}>
                <CheckCircle size={15} /> 발급 완료
              </div>
            ) : (
              <button
                onClick={() => onClaimCoupon?.(coupon.id)}
                disabled={couponClaimLoading === coupon.id}
                className="w-full py-2.5 text-sm font-bold text-white rounded-xl transition-opacity hover:opacity-90 disabled:opacity-60 flex items-center justify-center gap-1.5"
                style={{ backgroundColor: AMBER }}
              >
                {couponClaimLoading === coupon.id ? <Loader2 size={14} className="animate-spin" /> : <Ticket size={14} />}
                쿠폰 받기
              </button>
            )}
          </div>
        );
      }) : (
        <div className="py-12 text-center">
          <Ticket size={40} className="text-white/10 mx-auto mb-3" />
          <p className="text-[14px] font-bold text-white/60">쿠폰 없음</p>
          <p className="text-[12px] text-white/60 mt-1">현재 사용 가능한 쿠폰이 없습니다.</p>
        </div>
      )}
    </div>
  );

  // ── 소개 렌더 ──────────────────────────────────────────────────
  const renderIntro = () => (
    <div className="px-4 py-4 space-y-5 min-h-0">
      <div>
        <h3 className="text-[13px] font-bold text-white/60 mb-2 flex items-center gap-1.5">
          <Info size={13} style={{ color: AMBER }} /> 라이브 소개
        </h3>
        <div className="bg-white/5 rounded-xl p-4">
          <p className="break-words text-xs font-semibold text-blue-200">{roomName}</p>
          <p className="mt-1 break-words text-[15px] font-bold text-white">{liveStream?.title}</p>
          {liveStream?.description && <p className="mt-2 whitespace-pre-wrap text-[13px] leading-relaxed text-white/70">{liveStream.description}</p>}
        </div>
      </div>
      <div>
        <h3 className="text-[13px] font-bold text-white/60 mb-2 flex items-center gap-1.5">
          <ShoppingBag size={13} style={{ color: AMBER }} /> 셀러 정보
        </h3>
        <Link href={`/shop/${seller?.slug}`} className="flex items-center gap-3 p-4 bg-white/5 rounded-xl hover:bg-white/[0.08] transition-colors">
          <LiveSellerAvatar seller={seller} appear={presenter} className="h-12 w-12 shrink-0 border border-white/20" />
          <div className="flex-1 min-w-0">
            <p className="text-[14px] font-bold text-white truncate">{seller?.shopName}</p>
            {presenter && <p className="mt-1 truncate text-xs font-semibold text-blue-300">진행 {presenter.shopName}</p>}
            <p className="text-[11px] text-white/60 mt-0.5">{seller?.fanCount != null && <>전체 팬 {fmt(seller.fanCount)}명 · </>}라이브 {seller?._count?.liveStreams ?? 0}회</p>
          </div>
          <ChevronRight size={16} className="text-white/60 flex-shrink-0" />
        </Link>
      </div>
      <div>
        <h3 className="text-[13px] font-bold text-white/60 mb-2 flex items-center gap-1.5">
          <Eye size={13} style={{ color: AMBER }} /> 방송 통계
        </h3>
        <div className="grid grid-cols-3 gap-2">
          {[
            { label: "시청자", value: fmt(liveStream?.viewerCount ?? 0), color: AMBER },
            { label: "최고 시청", value: fmt(liveStream?.peakViewerCount ?? 0), color: "#ffffff" },
            { label: "좋아요", value: fmt(liveStream?.likeCount ?? 0), color: "#ff3e3e" },
          ].map((s, i) => (
            <div key={i} className="text-center p-3 bg-white/5 rounded-xl">
              <p className="text-[17px] font-bold" style={{ color: s.color }}>{s.value}</p>
              <p className="text-[11px] text-white/60 mt-0.5">{s.label}</p>
            </div>
          ))}
        </div>
      </div>
    </div>
  );

  // ── 혜택 렌더 ──────────────────────────────────────────────────
  const renderBenefits = () => (
    <div className="px-4 py-4 space-y-3 min-h-0">
      {[
        { icon: Truck, label: "배송비", desc: "상품별 배송 조건을 확인해 주세요", textCls: "text-blue-400", bgCls: "bg-blue-900/20" },
        { icon: Tag, label: "라이브 특가", desc: "방송 중에만 적용되는 특별 할인가", textCls: "text-red-400", bgCls: "bg-red-900/20" },
        { icon: Gift, label: "정품 보장", desc: "브랜드 공식 정품만 판매합니다", textCls: "text-emerald-400", bgCls: "bg-emerald-900/20" },
        { icon: Package, label: "교환·반품", desc: "상품 상세에서 조건을 확인해 주세요", textCls: "text-purple-400", bgCls: "bg-purple-900/20" },
        { icon: Star, label: "멤버 혜택", desc: "멤버 가입 시 추가 적립", textCls: "text-amber-400", bgCls: "bg-amber-900/20" },
      ].map((b, i) => (
        <div key={i} className={`flex items-center gap-3 p-4 rounded-xl ${b.bgCls}`}>
          <div className={`w-10 h-10 rounded-full ${b.bgCls} flex items-center justify-center flex-shrink-0`}>
            <b.icon size={18} className={b.textCls} />
          </div>
          <div>
            <p className={`text-[13px] font-bold ${b.textCls}`}>{b.label}</p>
            <p className="text-[11px] text-white/60 mt-0.5">{b.desc}</p>
          </div>
        </div>
      ))}
    </div>
  );

  // ──────────────────────────────────────────────────────────────
  return (
    <div className="flex h-dvh overflow-hidden bg-[#080a10]">

      {/* ── LEFT: 아이콘 레일 (64px) ──────────────────────────── */}
      <div className="w-16 flex-shrink-0 flex flex-col items-center overflow-y-auto py-4 gap-1 border-r border-white/[0.07]" style={{ background: "rgba(5,5,5,0.85)" }}>
        {/* 뒤로 */}
        <button
          onClick={onBack}
          className="w-10 h-10 rounded-2xl flex items-center justify-center text-white/70 hover:text-white hover:bg-white/10 transition-all mb-3"
          aria-label="뒤로 가기" title="뒤로 가기"
        >
          <ArrowLeft size={18} />
        </button>

        <div className="flex-1 flex flex-col items-center gap-1 w-full">
          {railItems.map(({ tab, icon, label }) => (
            <button
              key={tab}
              onClick={() => setRightTab(tab)}
              title={label} aria-pressed={rightTab === tab}
              className={`relative w-11 h-11 rounded-2xl flex items-center justify-center transition-all ${
                rightTab === tab ? "text-brand-400 bg-brand-400/10" : "text-white/60 hover:text-white/90 hover:bg-white/10"
              }`}
            >
              {icon}
              {rightTab === tab && <span className="absolute right-0 top-1/2 -translate-y-1/2 w-0.5 h-6 rounded-full" style={{ backgroundColor: AMBER }} />}
            </button>
          ))}
        </div>

        <div className="flex flex-col items-center gap-1 mt-auto">
          {/* 장바구니 */}
          <button onClick={onOpenCart} title="장바구니" className="relative w-11 h-11 rounded-2xl flex items-center justify-center text-white/60 hover:text-white/90 hover:bg-white/10 transition-all">
            <ShoppingCart size={20} />
            {cartCount > 0 && (
              <span className="absolute -top-1 -right-1 min-w-[16px] h-4 px-1 rounded-full bg-red-500 text-white text-[9px] font-bold flex items-center justify-center border border-[#050505]">
                {cartCount > 9 ? "9+" : cartCount}
              </span>
            )}
          </button>
          {/* 공지 */}
          <button onClick={onOpenNotices} title="공지사항" className="w-11 h-11 rounded-2xl flex items-center justify-center text-white/60 hover:text-white/90 hover:bg-white/10 transition-all">
            <Bell size={20} />
          </button>
          {/* 공유 */}
          <button onClick={onShare} title="공유" className="w-11 h-11 rounded-2xl flex items-center justify-center text-white/60 hover:text-white/90 hover:bg-white/10 transition-all">
            <Share2 size={20} />
          </button>
          {/* 샵 */}
          <Link href={`/shop/${seller?.slug}`} title="셀러 샵" className="w-11 h-11 rounded-2xl flex items-center justify-center text-white/60 hover:text-white/90 hover:bg-white/10 transition-all">
            <Store size={20} />
          </Link>
        </div>
      </div>

      {/* 방송 정보와 조작을 영상 밖에 고정해 영상·자막·상품을 가리지 않는다. */}
      <main className="flex min-w-0 flex-1 flex-col bg-[#06080c]">
        <header aria-label="방송 정보 및 재생" className="flex min-h-16 shrink-0 items-center gap-4 border-b border-white/10 bg-[#101218] px-5 py-2 text-white">
          {isLive ? (
            <div className="inline-flex shrink-0 items-center gap-2.5">
              {liveStream?.isPaused ? (
                <span className="inline-flex items-center gap-1.5 rounded-full bg-amber-500 px-2.5 py-1 text-[11px] font-bold text-black">휴식 중</span>
              ) : (
                <span className="inline-flex items-center gap-1.5 rounded-full bg-[#dc2347] px-2.5 py-1 text-[11px] font-bold">
                  <span className="h-1.5 w-1.5 rounded-full bg-white" />LIVE
                </span>
              )}
              <span className="inline-flex items-center gap-1.5 text-xs font-medium tabular-nums text-white/80">
                <Eye size={15} aria-hidden />{fmt(liveStream?.viewerCount ?? 0)}명
              </span>
            </div>
          ) : (
            <span className="shrink-0 rounded-full bg-white/10 px-3 py-1 text-xs font-semibold">
              {isScheduled ? "방송 예정" : youtubeUrl || videoNode ? "다시보기" : "방송 종료"}
            </span>
          )}
          <div className="min-w-0 flex-1 border-l border-white/15 pl-4">
            <p className="truncate text-[12px] font-semibold text-blue-200" title={roomName}>{roomName}</p>
            <h1 className="truncate text-[17px] font-bold tracking-tight" title={liveStream?.title}>{liveStream?.title}</h1>
          </div>
          {playbackReady && <PlaybackControls muted={muted} paused={isPaused} onPause={onPauseToggle} onMute={onMuteToggle} onRewind={onRewindToggle} rewinding={rewinding} onPip={onSystemPip} />}
          {isLive && <LiveHeart count={fmt(liveStream?.likeCount ?? 0)} liked={liked} animations={likeAnim} onLike={onLike} />}
        </header>
        <div data-testid="live-video-stage" className="relative isolate flex min-h-0 flex-1 items-center justify-center overflow-hidden bg-[radial-gradient(ellipse_at_center,#141d30_0%,#080a10_55%,#050609_100%)]">
          <div className="relative h-full max-w-full aspect-[9/16]">
            {noSignal ? (
              <NoSignalScreen />
            ) : videoNode ? (
              videoNode
            ) : youtubeUrl ? (
              <iframe
                ref={frameRef}
                src={youtubeUrl}
                className="absolute inset-0 w-full h-full"
                allow="accelerometer; autoplay; clipboard-write; encrypted-media; gyroscope; picture-in-picture"
                allowFullScreen
                title={liveStream?.title ?? "라이브 방송"}
              />
            ) : externalLinkUrl ? (
              <div className="absolute inset-0 flex flex-col items-center justify-center gap-4 bg-black">
                <Radio size={48} className="text-white/10" />
                <button
                  onClick={() => window.open(externalLinkUrl, "_blank", "noopener,noreferrer")}
                  className="flex items-center gap-2 px-5 py-3 text-white font-bold rounded-xl text-sm shadow-lg hover:opacity-90"
                  style={{ backgroundColor: AMBER }}
                >
                  <ExternalLink size={16} />
                  {liveStream?.platform === "FACEBOOK" ? "Facebook" : liveStream?.platform === "INSTAGRAM" ? "Instagram" : liveStream?.platform === "TIKTOK" ? "TikTok" : "외부"} 라이브 보기
                </button>
                <p className="text-white/60 text-xs">외부 플랫폼에서 라이브가 진행됩니다</p>
              </div>
            ) : (
              isLive ? <WaitingForVideo /> : null
            )}

            {/* 비방송 상태 */}
            {!isLive && (
              <div className="absolute inset-0 flex items-center justify-center pointer-events-none">
                {isScheduled && (
                  <div className="text-center glass-dark rounded-2xl p-6">
                    <Clock size={40} className="text-white/60 mx-auto mb-2" />
                    <p className="text-white text-lg font-bold">방송 예정</p>
                    <p className="text-white/70 text-xs mt-1">{scheduleText ? `${scheduleText} 시작` : "곧 라이브가 시작됩니다"}</p>
                  </div>
                )}
                {isEnded && !noSignal && !youtubeUrl && !videoNode && (
                  <div className="text-center glass-dark rounded-2xl p-6">
                    <p className="text-white text-lg font-bold">{liveStream?.isVodSaved ? "다시보기" : "방송 종료"}</p>
                    <p className="text-white/60 text-xs mt-1">최고 시청자 {fmt(liveStream?.peakViewerCount ?? 0)}명</p>
                  </div>
                )}
              </div>
            )}
            {stageOverlay}
          </div>
        </div>

        {/* 방송화면 하단 상품바 (isActive 상품이 있을 때만 표시) */}
        {exposedProduct && (() => {
          const lp = exposedProduct;
          const unavailable = liveSaleLabel(lp.saleState);
          const lpPrice = Number(lp.livePrice) || lp.product.basePrice;
          const lpDiscount = lp.livePrice && lp.product.basePrice
            ? Math.round(((lp.product.basePrice - Number(lp.livePrice)) / lp.product.basePrice) * 100)
            : 0;
          return (
            <div data-testid="live-featured-product" role="group" aria-label="소개 중인 상품"
              className="relative isolate mx-auto mt-2 flex w-full max-w-2xl shrink-0 items-center gap-3 border-t border-white/10 bg-[#101218] px-5 py-3 [&_button]:min-h-11 [&_button]:touch-manipulation">
              {/* 투명 PNG 가시성 확보를 위해 밝은 배경 (상품 목록 썸네일과 동일) */}
              <div className="w-12 h-12 rounded-xl bg-gray-100 flex-shrink-0 overflow-hidden relative">
                {lp.product.thumbnail
                  ? <img
                      src={nameCardDisplaySrc(lp.product.thumbnail)}
                      alt=""
                      className="absolute inset-0 w-full h-full object-cover"
                      loading="eager"
                      onError={e => { e.currentTarget.src = '/no-image.png'; }}
                    />
                  : <NoImagePlaceholder className="absolute inset-0 w-full h-full" />
                }
              </div>
              <div className="flex-1 min-w-0">
                <p className="truncate text-[13px] font-semibold text-white"><span className="mr-2 text-blue-300">#{lp.sortOrder + 1}</span>{lp.product.name}</p>
                <div className="flex items-baseline gap-1 mt-0.5">
                  {lpDiscount > 0 && <span className="text-[11px] font-bold" style={{ color: "#ff3b5c" }}>{lpDiscount}%</span>}
                  <span className="text-[13px] font-bold text-white">{lpPrice.toLocaleString()}원</span>
                </div>
                {unavailable && <span role="status" className="text-xs font-bold text-rose-200">{unavailable}</span>}
              </div>
              <LiveProductActions dark productId={lp.product.id} saleState={lp.saleState}
                onAddToCart={onAddToCart} onBuyClick={onBuyClick} cartLoading={cartLoading} />
            </div>
          );
        })()}
      </main>

      {/* 상품과 채팅 */}
      <div className="w-[360px] flex-shrink-0 flex flex-col h-full border-l border-white/[0.07]" style={{ background: "#0E0F15" }}>

        {/* 셀러 헤더 - compact */}
        <div className="px-4 py-2 flex items-center gap-2.5 flex-shrink-0 border-b border-white/10 min-h-16">
          <Link href={`/shop/${seller?.slug}`} className="flex-shrink-0">
            <LiveSellerAvatar seller={seller} appear={presenter} className="h-10 w-10 ring-2 ring-blue-300/40" />
          </Link>
          <div className="flex-1 min-w-0">
            <div className="flex items-center gap-1.5">
              <Link href={`/shop/${seller?.slug}`} className="text-white font-bold text-[13px] hover:underline truncate" title={seller?.shopName}>
                {presenter ? <span data-testid="appear-seller-chip">진행 {presenter.shopName}</span> : seller?.shopName}
              </Link>
            </div>
            {seller?.fanCount != null && <span className="block truncate text-[11px] tabular-nums text-white/75" title={`전체 팬 ${seller.fanCount.toLocaleString("ko-KR")}명`}>전체 팬 {fmt(seller.fanCount)}명</span>}
          </div>
          {subscribeSlot}
          <button
            onClick={onFollowToggle}
            className={`px-3 py-1.5 rounded-full text-[11px] font-bold transition-all flex-shrink-0 ${followed ? "bg-white/10 text-white/60" : "text-white"}`}
            style={followed ? {} : { backgroundColor: AMBER }}
          >
            {followed ? "알림 받는 중" : "알림 받기"}
          </button>
        </div>

        {productControls && (
          <div className="shrink-0 border-b border-white/10 px-4 py-3">{productControls}</div>
        )}

        {/* 탭 (chat 탭 제거, '소개' → '라이브 소개') */}
        <div className="flex border-b border-white/[0.07] flex-shrink-0">
          {(["products", "coupon", "intro", "benefits"] as const).map(tab => {
            const labels: Record<RailTab, string> = {
              products: "상품",
              coupon: "쿠폰",
              intro: "라이브 소개",
              benefits: "혜택",
            };
            return (
              <button
                key={tab}
                aria-pressed={rightTab === tab}
                onClick={() => setRightTab(tab)}
                className={`flex-1 py-2.5 text-[11px] font-bold transition-all ${rightTab === tab ? "text-brand-400 border-b-2 border-brand-400" : "text-white/60 hover:text-white/70"}`}
              >
                {labels[tab]}
              </button>
            );
          })}
        </div>

        {/* 낮은 화면에서도 채팅 입력 영역을 남긴다. */}
        <div
          className="flex-shrink-0 overflow-y-auto"
          style={{ height: "clamp(112px, 36dvh, 420px)", scrollbarWidth: "thin", scrollbarColor: "rgba(255,255,255,0.08) transparent" }}
        >
          {rightTab === "products" && renderProducts()}
          {rightTab === "coupon" && renderCoupons()}
          {rightTab === "intro" && renderIntro()}
          {rightTab === "benefits" && renderBenefits()}
        </div>

        {/* 채팅 섹션 (flex-1, 남은 공간 채우기) */}
        <div className="flex-1 min-h-0 flex flex-col border-t border-white/[0.07]">
          {isLive && chatState?.pin && (
            <div className="flex-shrink-0 px-3 pt-2">
              <ChatPinBar pin={chatState.pin} tone="dark" />
            </div>
          )}
          {/* 채팅 메시지 목록 */}
          <div
            ref={chatScrollRef}
            className="flex-1 overflow-y-auto overscroll-contain px-4 py-2.5 space-y-1"
            style={{ scrollbarWidth: "thin", scrollbarColor: "rgba(255,255,255,0.08) transparent" }}
          >
            {chatMessages.length === 0 && (
              <p className="text-[11px] text-white/60 text-center py-1">첫 채팅을 입력해보세요</p>
            )}
            {/* chatMessages 는 최신순(desc) — 최신 100개를 시간순으로 표시 */}
            {[...chatMessages].slice(0, 100).reverse().map((msg: any) => (
              <ChatLine key={msg.id} msg={msg} tone="panel" />
            ))}
            <div ref={chatEndRef} />
          </div>

          {/* 시청자 참여 게임 버튼 */}
          <WatchGame code={isLive ? liveStream?.shareCode : undefined} videoDelay={videoDelay} />
          {/* 채팅 입력창 (항상 하단 고정) */}
          <div className="border-t border-white/[0.07] flex-shrink-0 px-4 py-3 flex items-center gap-2">
          {isEnded ? (
            /* 끝난 방송은 채팅을 보낼 수 없어 입력창 대신 안내만(2026-12-17) */
            <p className="min-w-0 flex-1 text-[13px] rounded-full px-4 py-2 text-white/60 text-center"
              style={{ backgroundColor: "rgba(255,255,255,0.05)", border: "1px solid rgba(255,255,255,0.1)" }}>
              방송이 끝나 채팅은 닫혔어요
            </p>
          ) : (
          <>
          <input
            type="text"
            value={chatInput}
            onChange={e => setChatInput(e.target.value)}
            onKeyDown={e => e.key === "Enter" && !e.nativeEvent.isComposing && handleChat()}
            aria-label="채팅 메시지" placeholder={chatFrozen ? FROZEN_NOTICE : chatState?.slowSeconds ? `느린 채팅 · ${chatState.slowSeconds}초에 한 번` : "채팅 입력..."}
            disabled={chatFrozen}
            className="min-w-0 flex-1 text-[13px] rounded-full px-4 py-2 text-white placeholder-white/60 focus-visible:ring-2 focus-visible:ring-blue-400 disabled:cursor-not-allowed"
            style={{ backgroundColor: "rgba(255,255,255,0.07)", border: "1px solid rgba(255,255,255,0.12)" }}
          />
          <button
            onClick={handleChat} aria-label="채팅 보내기" disabled={!chatInput.trim() || chatFrozen}
            className="w-9 h-9 rounded-full text-white flex items-center justify-center flex-shrink-0 hover:opacity-90 disabled:opacity-50"
            style={{ backgroundColor: AMBER }}
          >
            <Send size={14} />
          </button>
          </>
          )}
          </div>
        </div>
      </div>
    </div>
  );
}
