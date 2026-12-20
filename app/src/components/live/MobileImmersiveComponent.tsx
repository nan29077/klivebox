"use client";

import { BrandSymbol } from "@/components/shared/BrandProvider";
import { liveScheduleText } from "@/lib/live/scheduleText";
import LiveSellerAvatar from "./LiveSellerAvatar";
import AppearSellerChip from "@/components/live/AppearSellerChip";
import { useState, useRef, useEffect, useCallback, RefObject } from "react";
import Link from "next/link";
import {
  Share2, ShoppingCart, Send, Radio,
  Eye, Loader2,
  Package,
  Gift, Info,
  ShoppingBag,
  ArrowLeft, Ticket, CheckCircle,
  ExternalLink, Clock, Youtube, Gamepad2, Minimize2,
  EyeOff, Bell,
} from "lucide-react";
import { PCDirectorSuiteProps } from "./PCDirectorSuiteComponent";
import { LiveHeart, PlaybackControls, WaitingForVideo } from "./WatchControls";
import NoSignalScreen from "./NoSignalScreen";
import { useChatAutoScroll } from "@/lib/useChatAutoScroll";
import ChatAvatar from "./ChatAvatar";
import ChatPinBar from "./ChatPinBar";
import { OWNER_NAME_COLOR } from "./PCDirectorSuiteComponent";
import { FROZEN_NOTICE } from "@/lib/live/chatShared";

const headerIconClass = "relative inline-flex h-8 w-8 shrink-0 items-center justify-center rounded-full border border-white/25 bg-black/45 text-white backdrop-blur-sm";

// 같은 Props 타입 재사용
type MobileImmersiveProps = PCDirectorSuiteProps & {
  onOpenMobilePurchase?: () => void;
  onOpenMobileInfoSheet?: (type: "coupon" | "intro" | "benefits") => void;
  onOpenMyPage?: () => void;
  onPipToggle?: () => void;
};

const AMBER = "#0050C8";
const AMBER_BG = "rgba(0,80,200,0.12)";

const fmt = (n: number) =>
  n >= 10000 ? `${(n / 10000).toFixed(1)}만` : n >= 1000 ? `${(n / 1000).toFixed(1)}천` : n.toLocaleString();

const getImageUrl = (url: string | null | undefined): string => {
  if (!url || url.trim() === '') return '';
  if (url.startsWith('http') || url.startsWith('blob') || url.startsWith('data')) return url;
  return url.startsWith('/') ? url : `/${url}`;
};

export default function MobileImmersiveComponent({
  channel,
  liveStream,
  products,
  coupons,
  youtubeUrl,
  videoNode,
  noSignal,
  onBack,
  onOpenCart,
  onAddToCart,
  onBuyClick,
  onShare,
  onFollowToggle,
  onLike,
  onChatSend,
  onMuteToggle,
  onPauseToggle,
  onRewindToggle,
  rewinding = false,
  playbackReady = false,
  isPaused = false,
  onOpenMobilePurchase,
  onOpenMobileInfoSheet,
  onPipToggle,
  cartCount = 0,
  cartLoading = null,
  chatMessages = [],
  liked = false,
  likeAnim = [],
  followed = false,
  subscribeSlot,
  productControls,
  muted = false,
  iframeRef,
  chatState,
  isHost = false,
  stageOverlay,
}: MobileImmersiveProps) {
  const [chatInput, setChatInput] = useState("");
  const [productImgErr, setProductImgErr] = useState(false);
  const localIframeRef = useRef<HTMLIFrameElement>(null);
  const frameRef = iframeRef ?? localIframeRef;
  // 영상 위 채팅: 손가락으로 위아래로 끌어 지난 채팅을 볼 수 있고, 읽는 중에는 아래로 끌어내리지 않는다
  const chatScrollRef = useRef<HTMLDivElement>(null);
  useChatAutoScroll(chatScrollRef, chatMessages[0]?.id);

  // 화면 정리: 영상 위 상단 바·우측 아이콘·채팅이 유튜브 화면을 가릴 때 한꺼번에 숨긴다 ("메뉴 보기" 버튼만 남김)
  // 시청자별 선택은 브라우저에 기억한다 (저장소를 못 쓰는 환경이면 기본값으로 동작)
  const [hideOverlay, setHideOverlay] = useState(false);
  useEffect(() => {
    try { setHideOverlay(localStorage.getItem("liveWatch.hideOverlay") === "1"); } catch {}
  }, []);
  const toggleOverlay = () => {
    setHideOverlay((v) => {
      try { localStorage.setItem("liveWatch.hideOverlay", v ? "0" : "1"); } catch {}
      return !v;
    });
  };
  const chatVisible = !hideOverlay;
  // 숨겼던 채팅을 다시 보이면 최신 채팅 위치로
  useEffect(() => {
    const el = chatScrollRef.current;
    if (chatVisible && el) el.scrollTop = el.scrollHeight;
  }, [chatVisible]);

  // 시청자 참여 게임 폴링
  const [activeGame, setActiveGame] = useState<{ id: string; type: string; title: string } | null>(null);
  const pollActiveGame = useCallback(async () => {
    const code = liveStream?.shareCode;
    if (!code) return;
    try {
      const res = await fetch(`/api/live/${code}/active-game`, { cache: "no-store" });
      if (res.ok) {
        const data = await res.json();
        setActiveGame(data.game ?? null);
      }
    } catch {}
  }, [liveStream?.shareCode]);

  useEffect(() => {
    pollActiveGame();
    const t = setInterval(pollActiveGame, 5000);
    return () => clearInterval(t);
  }, [pollActiveGame]);

  const seller = channel ?? liveStream?.seller;
  const isLive = liveStream?.status === "LIVE";
  const isEnded = liveStream?.status === "ENDED";
  const isScheduled = liveStream?.status === "SCHEDULED";
  // 예약 방송 시각(2026-12-17)
  const scheduleText = isScheduled ? liveScheduleText(liveStream?.scheduledAt) : null;

  const exposedProduct = products.find((p: any) => p.isActive) ?? null;
  const discountPct = exposedProduct?.livePrice && exposedProduct?.product?.basePrice
    ? Math.round(((exposedProduct.product.basePrice - Number(exposedProduct.livePrice)) / exposedProduct.product.basePrice) * 100)
    : 0;
  const displayPrice = exposedProduct ? (Number(exposedProduct.livePrice) || exposedProduct.product.basePrice) : 0;

  const externalLinkUrl = !youtubeUrl && !videoNode && !noSignal && liveStream?.externalUrl ? liveStream.externalUrl : null;
  // 2026-12-16: 영상 아래쪽에 재생 막대가 있는 경우(유튜브·페이스북·다시보기)만 채팅을 막대 위로 띄운다.
  // 자체 송출 방송 중이거나 영상이 없으면 상품 카드 바로 위(바닥 10px)부터 쌓는다.
  // 2026-12-20: 자체 송출 돌려보기 중에도 아래쪽에 돌려보기 막대가 생긴다
  const hasPlayerBar = !noSignal && !liveStream?.isPaused && (!!youtubeUrl || (!!videoNode && (liveStream?.platform === "FACEBOOK" || isEnded || rewinding)));
  const lowChat = !hasPlayerBar;
  // 채팅 얼리기 중에는 진행자만 입력할 수 있다(2026-12-16)
  const chatFrozen = isLive && !!chatState?.frozen && !isHost;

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
  };

  return (
    <div className="bg-black" style={{ position: "fixed", inset: 0, overflow: "hidden", display: "flex", flexDirection: "column" }}>
      <div className="relative flex-1 min-h-0 bg-gradient-to-b from-slate-900 to-black">

        {/* ── 전체화면 비디오 ──────────────────────────────────── */}
        {noSignal ? (
          <NoSignalScreen />
        ) : videoNode ? (
          videoNode
        ) : youtubeUrl ? (
          <iframe
            ref={frameRef}
            src={youtubeUrl}
            className="w-full h-full absolute inset-0"
            allow="accelerometer; autoplay; clipboard-write; encrypted-media; gyroscope; picture-in-picture"
            allowFullScreen
            title={liveStream?.title ?? "라이브 방송"}
          />
        ) : externalLinkUrl ? (
          <div className="absolute inset-0 bg-gradient-to-b from-gray-900 to-black flex flex-col items-center justify-center gap-4">
            <Radio size={40} className="text-gray-600" />
            <button
              onClick={() => window.open(externalLinkUrl, "_blank", "noopener,noreferrer")}
              className="flex items-center gap-2 px-5 py-3 text-white font-bold rounded-xl text-sm shadow-lg hover:opacity-90"
              style={{ backgroundColor: AMBER }}
            >
              <ExternalLink size={16} />
              {liveStream?.platform === "FACEBOOK" ? "Facebook" : liveStream?.platform === "INSTAGRAM" ? "Instagram" : liveStream?.platform === "TIKTOK" ? "TikTok" : "외부"} 라이브 보기
            </button>
            <p className="text-white/40 text-xs">외부 플랫폼에서 라이브가 진행됩니다</p>
          </div>
        ) : (
          isLive ? <WaitingForVideo /> : null
        )}

        {/* 그라디언트 오버레이 */}
        {!hideOverlay && (
          <div className="absolute inset-0 bg-gradient-to-t from-black/75 via-transparent to-black/35 pointer-events-none" />
        )}

        {/* 화면 정리 중: 다시 메뉴를 펼치는 버튼만 남긴다 */}
        {hideOverlay && (
          <button
            onClick={toggleOverlay}
            className="absolute right-3 top-[18%] z-50 flex flex-col items-center gap-0.5"
            aria-label="메뉴 보기"
          >
            <span className="w-10 h-10 rounded-full bg-black/45 backdrop-blur-sm flex items-center justify-center text-white">
              <Eye size={18} />
            </span>
            <span className="text-white/80 text-[9px] font-medium drop-shadow">메뉴 보기</span>
          </button>
        )}

        {/* 상단 바 */}
        <header
          aria-label="라이브 방송 메뉴"
          className={`absolute inset-x-0 top-0 pointer-events-none [&_button]:pointer-events-auto [&_a]:pointer-events-auto px-3 pb-3 bg-gradient-to-b from-black/60 to-transparent text-white ${hideOverlay ? "hidden" : ""}`}
          style={{ paddingTop: "max(0.5rem, env(safe-area-inset-top))" }}
        >
          <div className="flex items-center gap-2">
            <button type="button" onClick={onBack} aria-label="뒤로 가기" className={headerIconClass}>
              <ArrowLeft size={17} />
            </button>
            <Link href={`/shop/${seller?.slug}`} className="flex min-w-0 flex-1 items-center gap-1.5">
              <LiveSellerAvatar seller={seller} className="h-8 w-8 shrink-0 ring-1 ring-white/40" />
              <div className="min-w-0 leading-tight drop-shadow">
                <span className="block truncate text-[13px] font-bold" title={liveStream?.siteTitle || seller?.shopName}>{liveStream?.siteTitle || seller?.shopName}</span>
                {seller?.fanCount != null && (
                  <span className="block truncate text-[10px] tabular-nums text-white/85" aria-label={`전체 팬 ${seller.fanCount.toLocaleString("ko-KR")}명`}>전체 팬 {fmt(seller.fanCount)}명</span>
                )}
                <AppearSellerChip appear={(liveStream as any)?.appearSeller ?? (channel as any)?.appearSeller} tone="overlay" className="mt-0.5" />
              </div>
            </Link>
            <div className="flex shrink-0 items-center gap-1 whitespace-nowrap [&>button]:h-8">
              {subscribeSlot}
              <button
                type="button"
                onClick={onFollowToggle}
                aria-pressed={followed}
                className="inline-flex items-center justify-center gap-1 rounded-full border border-white/35 bg-black/55 px-2 text-[11px] font-semibold text-white backdrop-blur-sm aria-pressed:bg-white aria-pressed:text-slate-900"
              >
                <Bell size={13} aria-hidden="true" />
                {followed ? "알림 받는 중" : "알림 받기"}
              </button>
            </div>
          </div>
          <div className="mt-2 flex min-w-0 items-center gap-2">
            {isLive && (
              <div className="flex min-w-0 items-center overflow-hidden rounded-full text-[10px] font-semibold text-white">
                {liveStream?.isPaused
                  ? <span className="bg-amber-500 px-2 py-0.5 text-black">휴식 중</span>
                  : <span className="bg-[#dd2448] px-2 py-0.5">LIVE</span>}
                <span className="truncate bg-black/55 px-2 py-0.5" aria-label={`시청자 ${fmt(liveStream?.viewerCount ?? 0)}명`}>{fmt(liveStream?.viewerCount ?? 0)}</span>
              </div>
            )}
            <div className="ml-auto flex shrink-0 items-center gap-1">
              {playbackReady && <PlaybackControls paused={isPaused} muted={muted} onPause={onPauseToggle} onMute={onMuteToggle} onRewind={onRewindToggle} rewinding={rewinding} />}
              <button type="button" onClick={toggleOverlay} className={headerIconClass} aria-label="화면 정리" title="화면 정리 (메뉴·채팅 숨기기)">
                <EyeOff size={16} />
              </button>
              {onPipToggle && (
                <button type="button" onClick={onPipToggle} className={headerIconClass} aria-label="미니 플레이어" title="미니 플레이어">
                  <Minimize2 size={16} />
                </button>
              )}
              <button type="button" onClick={onOpenCart} className={headerIconClass} aria-label="장바구니">
                <ShoppingCart size={16} />
                {cartCount > 0 && <span className="absolute -right-1 -top-1 flex h-4 min-w-4 items-center justify-center rounded-full bg-red-500 px-0.5 text-[9px] font-bold text-white">{cartCount > 9 ? "9+" : cartCount}</span>}
              </button>
            </div>
          </div>
          {productControls && <div className="relative z-[51] mt-2 mr-12">{productControls}</div>}
        </header>

        {/* ── 비방송 오버레이 ─────────────────────────────────── */}
        {!isLive && (
          <div className="absolute inset-0 flex items-center justify-center pointer-events-none">
            {isScheduled && (
              <div className="text-center bg-black/50 backdrop-blur-md rounded-2xl px-8 py-6">
                <Clock size={36} className="text-white/70 mx-auto mb-2" />
                <p className="text-white text-lg font-bold">방송 예정</p>
                {scheduleText && <p className="text-white/80 text-sm font-semibold mt-1">{scheduleText} 시작</p>}
              </div>
            )}
            {isEnded && !noSignal && !youtubeUrl && !videoNode && (
              <div className="text-center bg-black/50 backdrop-blur-md rounded-2xl px-8 py-6">
                <p className="text-white text-lg font-bold">{liveStream?.isVodSaved ? "다시보기" : "방송 종료"}</p>
                <p className="text-white/40 text-sm mt-1">최고 {fmt(liveStream?.peakViewerCount ?? 0)}명</p>
              </div>
            )}
          </div>
        )}

        {/* 방송 효과·좋아요 하트 — 화면 터치를 막지 않는다 */}
        {stageOverlay}

        {/* ── 우측 세로 아이콘 ────────────────────────────────── */}
        <div aria-label="방송 참여 메뉴" role="group"
          className={`absolute bottom-3 right-2 z-20 flex flex-col items-center gap-2 overflow-y-auto overscroll-contain px-1 [scrollbar-width:none] [&>button]:shrink-0 ${hideOverlay ? "hidden" : ""}`}
          style={{ top: `max(${productControls ? 132 : 92}px, calc(env(safe-area-inset-top) + ${productControls ? 124 : 84}px))` }}>
          {isLive && <LiveHeart count={fmt(liveStream?.likeCount ?? 0)} liked={liked} animations={likeAnim} onLike={onLike} />}
          {/* 쿠폰 */}
          <button onClick={() => onOpenMobileInfoSheet?.("coupon")} className="flex flex-col items-center gap-0.5">
            <div className="w-10 h-10 rounded-full bg-black/35 backdrop-blur-sm flex items-center justify-center text-white">
              <Ticket size={18} />
            </div>
            <span className="text-white/90 text-[10px] font-medium">쿠폰</span>
          </button>
          {/* 소개 */}
          <button onClick={() => onOpenMobileInfoSheet?.("intro")} className="flex flex-col items-center gap-0.5">
            <div className="w-10 h-10 rounded-full bg-black/35 backdrop-blur-sm flex items-center justify-center text-white">
              <Info size={18} />
            </div>
            <span className="text-white/90 text-[10px] font-medium">소개</span>
          </button>
          {/* 혜택 */}
          <button onClick={() => onOpenMobileInfoSheet?.("benefits")} className="flex flex-col items-center gap-0.5">
            <div className="w-10 h-10 rounded-full bg-black/35 backdrop-blur-sm flex items-center justify-center text-white">
              <Gift size={18} />
            </div>
            <span className="text-white/90 text-[10px] font-medium">혜택</span>
          </button>
          {/* 공유 */}
          <button onClick={onShare} className="flex flex-col items-center gap-0.5">
            <div className="w-10 h-10 rounded-full bg-black/35 backdrop-blur-sm flex items-center justify-center text-white">
              <Share2 size={18} />
            </div>
            <span className="text-white/90 text-[10px] font-medium">공유</span>
          </button>
        </div>

        {/* ── 채팅 메시지 (영상 위 오버레이) ──────────────────────
             YouTube 시크바(영상 하단에서 약 75px 위)와 그 위 재생시간·전체화면 줄(약 106px 위)을 가리지 않도록 그 위로 띄움 */}
        <div className={`absolute ${lowChat ? "bottom-[10px]" : "bottom-[124px]"} left-0 right-14 z-50 pl-3 pointer-events-none ${chatVisible ? "" : "hidden"}`}>
          {isLive && chatState?.pin && <ChatPinBar pin={chatState.pin} className="mb-1.5 max-w-[92%]" />}
          {/* 채팅 영역만 터치를 받아 위아래 드래그 스크롤 (바깥은 영상 조작이 되도록 pointer-events-none 유지) */}
          <div
            ref={chatScrollRef}
            className={`space-y-0.5 overflow-y-auto overscroll-contain pointer-events-auto ${lowChat ? "" : "max-h-[120px]"}`}
            style={{
              scrollbarWidth: "none", touchAction: "pan-y", WebkitOverflowScrolling: "touch",
              // 낮게 쌓을 때는 지난 채팅이 위로 갈수록 흐려지게(위쪽 16px 투명 처리)
              ...(lowChat ? {
                maxHeight: "min(168px, 34vh)",
                WebkitMaskImage: "linear-gradient(to bottom, transparent 0, #000 16px)",
                maskImage: "linear-gradient(to bottom, transparent 0, #000 16px)",
              } : {}),
            }}
          >
            {/* chatMessages 는 최신순(desc) — 최신 50개를 시간순으로 표시 */}
            {[...chatMessages].slice(0, 50).reverse().map((msg: any) => (
              <div key={msg.id} className="text-[11px] leading-snug animate-fade-in">
                {msg.isManager ? (
                  <span className="inline-flex items-center gap-1 backdrop-blur-sm text-white px-2 py-0.5 rounded-md" style={{ backgroundColor: `${AMBER}CC` }}>
                    {msg.isOwner && <ChatAvatar avatar={msg.avatar} fallback={msg.avatarFallback} size={16} owner />}
                    <span className="font-bold" style={msg.isOwner ? { color: OWNER_NAME_COLOR } : undefined}>{msg.nickname}</span>
                    <span className="ml-1">{msg.message}</span>
                  </span>
                ) : msg.isSystem ? (
                  <span className="text-white/30">{msg.message}</span>
                ) : (
                  <span className="inline-flex items-baseline gap-1">
                    {/* 출처 배지: YouTube 실시간 채팅 vs K 라이브 박스 앱 채팅 */}
                    {msg.isFacebook ? (
                      <span title="Facebook 댓글" className="inline-flex items-center justify-center h-[13px] px-0.5 rounded bg-[#1877F2] flex-shrink-0 self-center min-w-[13px] text-white text-[9px] font-black leading-none">f</span>
                    ) : msg.isYoutube ? (
                      <span title="YouTube 채팅" className="inline-flex items-center justify-center h-[13px] px-0.5 rounded bg-[#FF0000] flex-shrink-0 self-center">
                        <Youtube size={9} className="text-white" />
                      </span>
                    ) : msg.avatar || msg.avatarFallback ? (
                      <ChatAvatar avatar={msg.avatar} fallback={msg.avatarFallback} size={16} owner={msg.isOwner} className="self-center" />
                    ) : (
                      <BrandSymbol dark alt="K-livebox" title="K-livebox 채팅" className="w-[13px] h-[13px] object-contain flex-shrink-0 self-center" />
                    )}
                    <span className={msg.isOwner ? "font-bold drop-shadow" : "font-semibold text-white/70"} style={msg.isOwner ? { color: OWNER_NAME_COLOR } : undefined}>{msg.nickname}</span>
                    <span className="text-white/50">{msg.message}</span>
                  </span>
                )}
              </div>
            ))}
          </div>
        </div>
      </div>

      {/* ── 하단 고정 영역 (상품 바 + 입력창) ──────────────────
           영상 위에 겹치면 YouTube 시크바를 덮어 다른 시간대로 이동할 수 없으므로 영상 아래에 배치 */}
      <div className="flex-shrink-0 relative z-50">
        {/* 현재 방송 중인 상품 바 */}
        {exposedProduct && (
          <div
            className="bg-white px-3 py-2.5 flex items-center gap-2.5 shadow-[0_-4px_16px_rgba(0,0,0,0.18)] cursor-pointer"
            onClick={onOpenMobilePurchase}
          >
            <div className="flex-shrink-0 relative">
              {(exposedProduct.product.thumbnail && !productImgErr)
                ? <img
                    src={getImageUrl(exposedProduct.product.thumbnail)}
                    alt=""
                    className="w-11 h-11 rounded-lg object-cover border border-gray-100"
                    onError={() => setProductImgErr(true)}
                  />
                : <div className="w-11 h-11 rounded-lg bg-gray-100 flex items-center justify-center"><Package size={14} className="text-gray-300" /></div>
              }
              <span className="absolute -top-1 -right-1 min-w-5 px-1 h-5 text-white text-[10px] font-bold rounded-full flex items-center justify-center" style={{ backgroundColor: AMBER }}>#{exposedProduct.sortOrder + 1}</span>
            </div>
            <div className="flex-1 min-w-0">
              <p className="line-clamp-2 break-keep [overflow-wrap:anywhere] text-balance text-xs font-medium leading-snug text-gray-800">{exposedProduct.product.name}</p>
              <div className="flex flex-wrap items-center gap-x-1.5 mt-0.5">
                {discountPct > 0 && <span className="text-[13px] font-bold" style={{ color: "#ff3b5c" }}>{discountPct}%</span>}
                <span className="whitespace-nowrap text-[13px] font-bold text-gray-900">{displayPrice.toLocaleString()}원</span>
              </div>
            </div>
            <div className="flex items-center gap-1.5 flex-shrink-0" onClick={e => e.stopPropagation()}>
              {/* 담기 동작이 연결된 화면에서만 장바구니 버튼을 보여 준다(방송 화면은 장바구니 결제 연결 전까지 숨김) */}
              {onAddToCart && (
              <button
                title="장바구니 담기"
                onClick={() => onAddToCart?.(exposedProduct.product.id)}
                disabled={cartLoading === exposedProduct.product.id}
                className="h-9 px-2.5 rounded-lg flex items-center justify-center gap-1 text-[12px] font-bold whitespace-nowrap disabled:opacity-60"
                style={{ backgroundColor: AMBER_BG, color: AMBER }}
              >
                {cartLoading === exposedProduct.product.id ? <Loader2 size={16} className="animate-spin" /> : <ShoppingCart size={16} />}
                담기
              </button>
              )}
              <button
                onClick={() => onBuyClick?.(exposedProduct.product.id)}
                className="px-2.5 py-2 text-white text-[12px] font-bold rounded-lg"
                style={{ backgroundColor: AMBER }}
              >
                구매하기
              </button>
            </div>
          </div>
        )}

        {/* 채팅 입력창 + 라이브상품 버튼 (한 줄, 맨 하단) */}
        <div
          className="px-3 flex items-center gap-2"
          style={{ paddingTop: "0.5rem", paddingBottom: "max(0.625rem, env(safe-area-inset-bottom))" }}
        >
          {/* 게임 참여 FAB */}
          {activeGame && (
            <a
              href={`/game/${activeGame.id}/join`}
              target="_blank"
              rel="noopener noreferrer"
              className="w-10 h-10 rounded-full flex items-center justify-center flex-shrink-0 shadow-lg hover:opacity-90 transition-opacity"
              style={{ backgroundColor: "#7c3aed" }}
              title={`게임 참여하기 · ${activeGame.title}`}
            >
              <Gamepad2 size={16} className="text-white" />
            </a>
          )}
          {/* 라이브상품 버튼 */}
          <button
            onClick={onOpenMobilePurchase}
            className="h-10 px-3 rounded-full flex items-center gap-1.5 text-white relative flex-shrink-0 shadow-lg"
            style={{ backgroundColor: AMBER }}
          >
            <ShoppingBag size={15} />
            <span className="text-[11px] font-bold whitespace-nowrap text-white">라이브상품</span>
            {products.length > 0 && (
              <span className="absolute -top-1 -right-1 w-4 h-4 bg-white text-[7px] font-bold rounded-full flex items-center justify-center" style={{ color: AMBER }}>{products.length}</span>
            )}
          </button>
          {isEnded ? (
            /* 끝난 방송은 채팅을 보낼 수 없어 입력창 대신 안내만(2026-12-17) */
            <p className="min-w-0 flex-1 rounded-full px-4 py-2.5 text-[12px] text-white/70 text-center"
              style={{ backgroundColor: "rgba(0,0,0,0.45)", border: "1px solid rgba(255,255,255,0.12)" }}>
              방송이 끝나 채팅은 닫혔어요
            </p>
          ) : (
          <>
          {/* 채팅 입력 */}
          <input
            type="text"
            value={chatInput}
            onChange={e => setChatInput(e.target.value)}
            onKeyDown={e => e.key === "Enter" && !e.nativeEvent.isComposing && handleChat()}
            aria-label="채팅 메시지" placeholder={chatFrozen ? FROZEN_NOTICE : chatState?.slowSeconds ? `느린 채팅 · ${chatState.slowSeconds}초에 한 번` : "채팅을 입력해주세요"}
            disabled={chatFrozen}
            className="min-w-0 flex-1 rounded-full px-4 py-2 text-[12px] text-white placeholder-white/60 caret-white focus-visible:ring-2 focus-visible:ring-blue-400"
            style={{ position: "relative", zIndex: 60, backgroundColor: "rgba(0,0,0,0.6)", border: "1px solid rgba(255,255,255,0.2)", color: "white" }}
          />
          {/* 보내기 */}
          <button
            onClick={handleChat} aria-label="채팅 보내기" disabled={!chatInput.trim() || chatFrozen}
            className="w-10 h-10 rounded-full flex items-center justify-center text-white flex-shrink-0 shadow-lg bg-white/15 backdrop-blur-sm border border-white/15"
          >
            <Send size={16} />
          </button>
          </>
          )}
        </div>
      </div>
    </div>
  );
}
