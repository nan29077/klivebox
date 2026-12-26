"use client";
import { nameCardDisplaySrc } from "@/lib/live/nameCardShared";
import ViewerPurchase, {type ViewerAlerts} from "@/components/live/ViewerPurchase";
import {RoomLayer, type EffectSource} from "@/components/live/RoomEffect";

import { liveRoomPath, liveShareCard, liveSharePath, liveShareTitle } from "@/lib/live/share";

import { shippingLabel, computeProductShipping } from "@/lib/shipping";
import type { AppearSeller } from "@/components/live/AppearSellerChip";
import LiveSellerAvatar from "@/components/live/LiveSellerAvatar";

import { useState, useEffect, useRef, useCallback, useMemo } from "react";
import { useRouter, useSearchParams } from "next/navigation";
import DelayMonitor from "@/components/live/DelayMonitor";
import { useSession } from "next-auth/react";
import dynamic from "next/dynamic";
import Link from "next/link";
import {
  Heart, Share2, ShoppingCart, Send, Radio,
  ChevronDown, X, Minus, Plus, Truck,
  Eye, Video, Loader2,
  ChevronRight, Volume2, VolumeX, Package,
  HelpCircle, Gift, Info, Tag, Clock, Bell,
  ShoppingBag, Star,
  ArrowLeft, Copy, Ticket, CheckCircle,
  ChevronUp, ExternalLink, Store, Pin,
  Play, Pause, Minimize2, Maximize2,
} from "lucide-react";
import PCDirectorSuiteComponent, { LiveProductActions, liveSaleLabel } from "@/components/live/PCDirectorSuiteComponent";
import { LIVE_CART_ENABLED } from "@/lib/live/price";
import { useLiveProductEvents } from "@/lib/live/useLiveProductEvents";
import MobileImmersiveComponent from "@/components/live/MobileImmersiveComponent";
import { GAME_CHANGED_EVENT } from "@/lib/live/gameEvent";
import IvsPlayer, { noGestureYet, type IvsPlayerHandle } from "@/components/live/IvsPlayer";
import { detailUrl, EntryPlayer, EntryYouTube, useLiveEntry, youtubeEmbedUrl as getYoutubeEmbedUrl } from "@/components/live/LiveEntry";
import { useLiveCart } from "@/lib/live/useLiveCart";
import {usePurchaseStock} from "@/lib/usePurchaseStock";
import { CART_CHECKOUT_LIMIT } from "@/lib/cartLimits";
import { liveCartQuestion } from "@/lib/live/cartQuestion";
import { useAppDialog } from "@/components/shared/AppDialog";
import FacebookPlayer from "@/components/live/FacebookPlayer";
import { isFacebookUrl } from "@/lib/livePlatform";
import LiveLoading from "@/components/live/LiveLoading";
import MallWatchNavigation from "@/components/mall/MallWatchNavigation";
import WatchMyPageSheet from "@/components/live/WatchMyPageSheet";
import PickSellerButton from "@/components/shared/PickSellerButton";
import { useStaggeredChat } from "@/lib/useStaggeredChat";
import LiveBreakScreen from "@/components/live/LiveBreakScreen";
import LiveChatEffect from "@/components/live/LiveChatEffect";
import { LikePlumeLayer, LIKE_PLUME_MAX, LIKE_PLUME_MS } from "@/components/live/WatchActions";
import { useLiveChatEffects } from "@/lib/live/useLiveChatEffects";
import { useLiveScreenWakeLock } from "@/lib/live/useLiveScreenWakeLock";
import { closeMiniLive, openMiniLive, systemPipSupported, type MiniLiveInfo } from "@/lib/live/miniLive";
import type { LiveChatEffectEvent } from "@/lib/live/productEvents";
import type { PublicChatState } from "@/lib/live/chatShared";

// useStaggeredChat 에 매 렌더마다 새 배열([])을 넘기지 않기 위한 고정 참조
const EMPTY_CHAT: never[] = [];
// 좋아요 하트는 영상 위 LikePlumeLayer 로 보여 주므로 버튼 자체의 작은 하트는 쓰지 않는다
const EMPTY_LIKES: number[] = [];
const LiveProductControls = dynamic(() => import("@/components/seller/live/LiveProductControls"), { ssr: false });

// ── 앱 테마 (amber) ───────────────────────────────────────────
const HONEY = "#0050C8";
const HONEY_DARK = "#3A6FC4";
const HONEY_BG = "rgba(0,80,200,0.12)";
const PRIMARY = HONEY;

// ── 타입 ───────────────────────────────────────────────────────────
interface LiveCoupon {
  id: string; code: string; discountType: string; discountValue: number;
  validDays: number; maxCount: number | null; minOrderAmount: number | null; issuedCount: number;
}

interface LiveData extends EffectSource {
  roomTitle: string;
  appearSeller: AppearSeller;
  purchaseAlerts?:ViewerAlerts|null;
  shareSlogan: string | null; siteTitle?: string;
  id: string; title: string; description: string | null; thumbnailImage: string | null;
  status: string; shareCode: string; viewerCount: number; peakViewerCount: number;
  likeCount: number; isVodSaved: boolean; startedAt: string | null; endedAt: string | null;
  theme?: string;
  platform?: string | null;
  externalUrl?: string | null;
  ytUnavailable?: boolean; // 지난 방송인데 유튜브 영상이 삭제·비공개됨 (서버 oEmbed 확인)
  priceGraceUntil?: string | null; // 끝난 지 30분 안이면 특가 유예 끝 시각(2026-12-17)
  hadSignal?: boolean; // 자체 송출 방송 중 영상이 한 번이라도 들어왔는지(2026-12-22)
  playbackUrl?: string | null; // 자체 송출(IVS): 진행 중이면 채널 HLS, 종료면 녹화 다시보기 URL
  rewindUrl?: string | null; // 자체 송출 방송 중 돌려보기용 녹화 주소(2026-12-20, 녹화 공개 주소 설정 시만)
  seller: { id: string; shopName: string; shopLogo: string | null; slug: string; totalFans: number; fanCount?: number | null; _count: { followers: number; liveStreams: number } };
  products: { id: string; product: { id: string; name: string; thumbnail: string | null; basePrice: number; comparePrice: number | null; badges: any; hasVariants: boolean; shippingFee: number; freeShipping: boolean; freeShippingThreshold: number | null; description?: string }; livePrice: number | null; upcomingLivePrice?: number | null; sortOrder: number; isActive: boolean; saleState?: "ON" | "SOLD_OUT" | "ENDED" | "WAIT" }[];
  chatMessages: { id: string; nickname: string; message: string; isManager: boolean; isSystem: boolean; isBot?: boolean; isYoutube?: boolean; isFacebook?: boolean; isSms?: boolean; createdAt: string; userId?: string | null; avatar?: string | null; avatarFallback?: string | null; isOwner?: boolean }[];
  coupons: LiveCoupon[];
  /** 일시정지 중(2026-12-16) — 영상 주소가 비어 오고 휴식 화면을 보여 준다 */
  isPaused?: boolean;
  /** 고정 공지·얼리기·느린 채팅(2026-12-16) */
  chatState?: PublicChatState | null;
  /** 최근 20초의 방송 효과(2026-12-16) */
  chatEffects?: LiveChatEffectEvent[];
}

// 같은 셀러의 샵에서 담은 줄도 현재 방송에 노출된 상품이면 주문할 수 있다.
// 가격은 각 장바구니 줄에 적용된 특가·옵션가를 그대로 쓴다(결제 화면과 동일).
function broadcastCart(live: LiveData, items: ReturnType<typeof useLiveCart>["cartItems"]) {
  const products = new Map(live.products.map(lp => [lp.product.id, lp]));
  // 같은 옵션을 샵과 방송에서 따로 담은 경우도 재고는 함께 센다.
  const variantCount = new Map<string, number>();
  for (const item of items) {
    if (item.sellerId === live.seller.id && products.has(item.productId)) {
      const id = item.variant?.id ?? "product:"+item.productId;
      variantCount.set(id, (variantCount.get(id) ?? 0) + item.quantity);
    }
  }
  const rows = items.map(item => {
    const lp = products.get(item.productId);
    const variant = item.variant;
    const quantity = variantCount.get(variant?.id ?? "product:"+item.productId) ?? item.quantity;
    const left=variant?.stock ?? item.product.stock;
    const excluded = item.sellerId !== live.seller.id ? "다른 셀러 상품"
      : !lp ? "이 방송에 없는 상품"
      : liveSaleLabel(lp.saleState) ?? (
        lp.product.hasVariants && !variant ? "옵션 선택 필요"
        : variant && (!lp.product.hasVariants || variant.stock <= 0) ? "옵션 품절"
        : quantity > left ? `남은 수량 ${left}개 · 수량 조정 필요`
        : null
      );
    const amount = (item.livePrice ?? variant?.price ?? item.product.basePrice) * item.quantity;
    const atLimit = !!excluded || item.quantity >= 999 || quantity >= left;
    return { item, amount, excluded, atLimit };
  });
  const order = rows.filter(row => !row.excluded);
  return {
    rows,
    ids: order.map(row => row.item.id),
    quantity: order.reduce((total, row) => total + row.item.quantity, 0),
    subtotal: order.reduce((total, row) => total + row.amount, 0),
  };
}

/** 입장 이후 채팅만 보여 줄 때 들어오기 직전 여유 */
const CHAT_FROM_GRACE_MS = 30_000;
/** 실시간으로 받은 채팅을 조회 결과와 함께 보여 줄 시간 */
const PUSHED_CHAT_KEEP_MS = 4_000;
/** 화면에 들고 있을 채팅 수 */
const CHAT_KEEP = 200;
const sortChat = (list: LiveData["chatMessages"]) =>
  list.sort((a, b) => new Date(b.createdAt).getTime() - new Date(a.createdAt).getTime());
/** 같은 탭에서 이 시간 안에 새로고침하면 처음 들어온 시각을 이어 쓴다 */
const CHAT_FROM_KEEP_MS = 120_000;

interface Notice {
  id: string; title: string; content: string; isPinned: boolean; createdAt: string;
}

// ── 숫자 포맷 ─────────────────────────────────────────────────────
const formatNum = (n: number) =>
  n >= 10000 ? `${(n / 10000).toFixed(1)}만` : n >= 1000 ? `${(n / 1000).toFixed(1)}천` : n.toLocaleString();

// ── 사이드 아이콘 버튼 (PC 좌측 사이드바용) ────────────────────────
function SideIconBtn({
  onClick, href, title, active, badge, children,
}: {
  onClick?: () => void; href?: string; title?: string;
  active?: boolean; badge?: number; children: React.ReactNode;
}) {
  const cls = `relative w-11 h-11 rounded-2xl flex items-center justify-center transition-all
    ${active
      ? "text-brand-400"
      : "text-white/50 hover:text-white/90 hover:bg-white/10"
    }`;
  const content = (
    <>
      {children}
      {badge != null && badge > 0 && (
        <span className="absolute -top-1 -right-1 min-w-[16px] h-4 px-1 rounded-full bg-red-500 text-white text-[9px] font-bold flex items-center justify-center border border-[#0a0a16]">
          {badge > 9 ? "9+" : badge}
        </span>
      )}
    </>
  );
  if (href) return <Link href={href} title={title} className={cls}>{content}</Link>;
  return <button onClick={onClick} title={title} className={cls}>{content}</button>;
}

// ── 모달 바텀시트 ──────────────────────────────────────────────────
function BottomSheet({ title, onClose, children }: { title: string; onClose: () => void; children: React.ReactNode }) {
  return (
    <div className="fixed inset-0 z-[80]" onClick={onClose}>
      <div className="absolute inset-0 bg-black/50 backdrop-blur-sm" />
      <div
        className="fixed bottom-0 left-0 right-0 bg-white rounded-t-3xl max-h-[78vh] flex flex-col animate-sheet-up"
        style={{ borderTop: `4px solid ${HONEY}` }}
        onClick={e => e.stopPropagation()}
      >
        <div className="flex justify-center pt-2.5 pb-1">
          <div className="w-10 h-1 rounded-full bg-brand-100" />
        </div>
        <div className="px-5 py-3 flex items-center justify-between border-b border-brand-50">
          <h3 className="text-[15px] font-bold text-gray-900">{title}</h3>
          <button onClick={onClose} className="w-8 h-8 rounded-full bg-brand-50 flex items-center justify-center">
            <X size={16} className="text-brand-500" />
          </button>
        </div>
        <div className="flex-1 overflow-y-auto px-5 py-4">{children}</div>
      </div>
    </div>
  );
}

// ══════════════════════════════════════════════════════════════════
export default function LiveWatchPage({ params }: { params: { code: string; roomId?: string; roomTitle?: string } }) {
  const { code, roomId } = params;
  const measureDelay = useSearchParams()?.get("latency") === "1";
  const { appConfirm } = useAppDialog();
  const entry = useLiveEntry();
  const router = useRouter();
  const watchUrl = roomId ? liveRoomPath(roomId, "watch") : liveSharePath(code, "watch");
  const { data: session } = useSession();

  // ── 기본 상태 ────────────────────────────────────────────────
  const [detail, setLive] = useState<LiveData | null>(null);
  const live = useMemo(() => detail && params.roomTitle !== undefined
    ? { ...detail, roomTitle: params.roomTitle } : detail, [detail, params.roomTitle]);
  const [productAccess, setProductAccess] = useState<{ liveId: string; userId: string; canRegister: boolean } | null>(null);
  const sellerUserId = session?.user.role === "SELLER" ? session.user.id : null;
  const runningId = live?.status === "LIVE" ? live.id : null;
  useEffect(() => {
    if (!sellerUserId || !runningId) return;
    const controller = new AbortController();
    fetch(`/api/live?mode=product_access&liveId=${encodeURIComponent(runningId)}`, { cache: "no-store", signal: controller.signal })
      .then(res => res.ok ? res.json() : null)
      .then(access => {
        if (!controller.signal.aborted && access?.canManage) {
          setProductAccess({ liveId: runningId, userId: sellerUserId, canRegister: access.canRegister });
        }
      })
      .catch(() => {});
    return () => controller.abort();
  }, [runningId, sellerUserId]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState("");
  const [liked, setLiked] = useState(false);
  const [likeAnim, setLikeAnim] = useState<number[]>([]);
  const [muted, setMuted] = useState(false);
  // 유튜브·페이스북 영상의 소리 자동 재생이 막혀 소리를 끄고 재생 중(2026-12-26) → 영상 가운데 [소리 켜기]
  const [soundBlocked, setSoundBlocked] = useState(false);
  const [isPip, setIsPip] = useState(false);
  const [isPaused, setIsPaused] = useState(false);
  // 유튜브 플레이어가 "영상 없음/비공개/퍼가기 금지" 오류를 보고함 (서버 확인을 빠져나간 경우 대비)
  const [ytPlayerError, setYtPlayerError] = useState(false);
  const [sidebarTab, setSidebarTab] = useState<"products" | "coupon" | "intro" | "benefits">("products");
  const [showMobilePurchase, setShowMobilePurchase] = useState(false);
  const [followed, setFollowed] = useState(false);
  const [toast, setToast] = useState<{ message: string; cartName?: string; id: number } | null>(null);
  const toastTimer = useRef<ReturnType<typeof setTimeout> | null>(null);
  const purchaseFrame = useRef<HTMLIFrameElement>(null);
  const [showSharePopup, setShowSharePopup] = useState(false);
  const [showFaq, setShowFaq] = useState(false);
  const [couponClaimed, setCouponClaimed] = useState<Record<string, boolean>>({});
  const buyerId = session?.user?.id;
  useEffect(() => {
    let active = true;
    setCouponClaimed({});
    if (buyerId) fetch("/api/live?mode=claimed_coupons&code=" + encodeURIComponent(code), { cache: "no-store" })
      .then(r => r.ok ? r.json() : null).then(data => {
        if (active && data?.ids) setCouponClaimed(current => ({ ...current, ...Object.fromEntries(data.ids.map((id: string) => [id, true])) }));
      }).catch(() => {});
    return () => { active = false; };
  }, [buyerId, code]);
  const [couponClaimLoading, setCouponClaimLoading] = useState<string | null>(null);
  const [selectedProductId, setSelectedProductId] = useState<string | null>(null);
  const liveRef = useRef(live);
  liveRef.current = live;
  const [cartLoading, setCartLoading] = useState<string | null>(null);
  const [mobileInfoSheet, setMobileInfoSheet] = useState<null | "coupon" | "intro" | "benefits">(null);
  const [showCart, setShowCart] = useState(false);
  const [externalConfirmUrl, setExternalConfirmUrl] = useState<string | null>(null);
  const [showMyPage, setShowMyPage] = useState(false);
  const [pcSelectedProductId, setPcSelectedProductId] = useState<string | null>(null);
  const [pcPurchaseQty, setPcPurchaseQty] = useState(1);
  const pcInventory=usePurchaseStock(pcSelectedProductId?[pcSelectedProductId]:[],true).get(pcSelectedProductId??"");
  // 상품 구매 창(상품 상세 → 결제)에 넘길 수량 — PC 구매창에서 고른 수량을 그대로 이어간다
  const [buySheetQty, setBuySheetQty] = useState(1);
  // 구매 창을 연 순간의 방송 ID(방송 중일 때만) — 창이 열려 있는 동안 방송이 끝나도 주소가 바뀌지 않게 고정한다
  // (주소가 바뀌면 결제 중이던 창이 처음 화면으로 돌아가 버린다)
  const [buySheetLiveId, setBuySheetLiveId] = useState<string | null>(null);
  const { cartItems, cartCount, cartFetching, fetchCart } = useLiveCart(showCart);
  // 장바구니 주문 창(2026-12-20): 방송을 보면서 장바구니 상품을 결제한다(방송 화면을 떠나지 않음)
  const [cartCheckoutUrl, setCartCheckoutUrl] = useState<string | null>(null);
  const [cartItemLoading, setCartItemLoading] = useState<string | null>(null);
  // 공지사항
  const [showNotices, setShowNotices] = useState(false);
  const [notices, setNotices] = useState<Notice[] | null>(null);
  const [noticesLoading, setNoticesLoading] = useState(false);
  // 하울링 방지: PC/모바일 중 하나만 iframe 마운트
  const [isDesktop, setIsDesktop] = useState<boolean | null>(null);
  const [playerReady, setPlayerReady] = useState(false);
  // 자체 송출 방송 중 돌려보기(2026-12-20): 켜면 녹화 주소를 재생하고 [실시간 보기]로 돌아온다
  const [recording, setRecording] = useState<{ id: string; url: string } | null>(null);
  const rewinding = !!recording && recording.id === live?.id;
  // 화면 속 작은 창을 쓸 수 있는 브라우저인지(처음 한 번 확인)
  const [pipSupported, setPipSupported] = useState(false);
  useEffect(() => { setPipSupported(systemPipSupported(document.createElement("video"))); }, []);
  useEffect(() => {
    setPlayerReady(false);
    setIsPaused(false);
    setYtPlayerError(false);
  }, [isDesktop, live?.id, live?.externalUrl, live?.playbackUrl]);
  // 8초마다 갱신되는 상세 응답에서 녹화 주소가 일시적으로 빠져도 선택한 재생 위치를 유지한다.
  useEffect(() => {
    if (recording && (recording.id !== live?.id || live.status !== "LIVE" || live.isPaused)) setRecording(null);
  }, [recording, live?.id, live?.status, live?.isPaused]);

  const chatEndRef = useRef<HTMLDivElement>(null);
  const pcIframeRef = useRef<HTMLIFrameElement>(null);
  const mobileIframeRef = useRef<HTMLIFrameElement>(null);
  const pipIframeRef = useRef<HTMLIFrameElement>(null);
  // 자체 송출(IVS) 플레이어 제어(소리·일시정지) — PC/모바일 중 한쪽에만 마운트된다
  // 미리보기 포털의 이전 플레이어가 뒤늦게 해제돼도 새 녹화 조작 연결을 지우지 않도록 분리한다.
  const livePlayer = useRef<IvsPlayerHandle>(null);
  const recordingPlayer = useRef<IvsPlayerHandle>(null);
  const ivsPlayerRef = rewinding ? recordingPlayer : livePlayer;
  // PC·모바일 레이아웃은 서로 다른 iframe 이라 화면 폭이 1024px 경계를 넘으면 플레이어가 새로 로드된다.
  // 보던 위치를 기억했다가 새 플레이어가 준비되면 그 위치로 이동시킨다.
  const ytPosRef = useRef({ time: 0, atLiveHead: false });
  const pendingSeekRef = useRef<number | null>(null);
  // 채팅을 영상 재생 위치에 맞춰 보여주기 위한 상태
  //  - ytTime: 유튜브 플레이어의 현재 재생 위치(초)
  //  - chatReplay: 유튜브 실제 방송 시작 시각(ms) + 이 방송의 전체 채팅(최신순)
  const [ytTime, setYtTime] = useState<number | null>(null);
  const [chatReplay, setChatReplay] = useState<{ startMs: number; messages: LiveData["chatMessages"] } | null>(null);

  // ── 전체 스크롤 비활성화 ────────────────────────────────────
  useEffect(() => {
    const orig = document.body.style.overflow;
    document.body.style.overflow = "hidden";
    document.body.style.height = "100%";
    document.documentElement.style.height = "100%";
    document.documentElement.style.overflow = "hidden";
    return () => {
      document.body.style.overflow = orig;
      document.body.style.height = "";
      document.documentElement.style.height = "";
      document.documentElement.style.overflow = "";
    };
  }, []);

  // ── 라이브 데이터 패치 ────────────────────────────────────────
  const liveRequest = useRef<AbortController | null>(null);
  // 서버 시각 − 기기 시각(ms). 처음 받은 값으로 고정한다(null = 아직 모름)
  const [clockOffset, setClockOffset] = useState<number | null>(null);
  // 실시간으로 먼저 받은 채팅(2026-12-22). 조금 전에 읽기 시작한 조회 결과가 덮어써 사라졌다 다시 나타나지 않게 잠깐만 함께 보여 준다.
  const pushedChat = useRef(new Map<string, { at: number; message: LiveData["chatMessages"][number] }>());
  const withPushedChat = useCallback((list: LiveData["chatMessages"]) => {
    const now = Date.now();
    pushedChat.current.forEach((v, id) => { if (now - v.at > PUSHED_CHAT_KEEP_MS) pushedChat.current.delete(id); });
    const extra = Array.from(pushedChat.current.values(), v => v.message).filter(m => !list.some(x => x.id === m.id));
    return extra.length ? sortChat([...list, ...extra]) : list;
  }, []);
  const fetchLive = useCallback(async () => {
    if (liveRequest.current) return;
    const request = new AbortController();
    liveRequest.current = request;
    try {
      const early = await entry?.take(code);
      if (request.signal.aborted) return;
      const res = early ?? await fetch(detailUrl(code), { signal: request.signal, cache: "no-store" });
      if (request.signal.aborted) return;
      if ([401, 403, 404, 410].includes(res.status)) setLive(null);
      const data = await res.json();
      if (request.signal.aborted) return;
      if (!res.ok || data.error || !data.live) {
        setError(data.error || "라이브 정보를 불러올 수 없습니다.");
        return;
      }
      setLive({ ...data.live, chatMessages: withPushedChat(data.live.chatMessages) });
      // 서버 시계와 이 기기 시계의 차이(2026-12-17) — 입장 후 채팅 기준 시각을 서버 시계로 맞춘다
      if (typeof data.serverTime === "number") setClockOffset(prev => prev ?? data.serverTime - Date.now());
      setError("");
    } catch {
      if (!request.signal.aborted) setError("라이브 정보를 불러올 수 없습니다.");
    } finally {
      if (liveRequest.current === request) {
        liveRequest.current = null;
        setLoading(false);
      }
    }
  }, [code, entry, withPushedChat]);

  useEffect(() => {
    pushedChat.current.clear();
    setLive(null);
    setError("");
    setLoading(true);
    let active = true;
    queueMicrotask(() => { if (active) void fetchLive(); });
    return () => {
      active = false;
      liveRequest.current?.abort();
      liveRequest.current = null;
    };
  }, [fetchLive]);
  const refreshProducts = useCallback(() => {
    liveRequest.current?.abort();
    liveRequest.current = null;
    void fetchLive();
  }, [fetchLive]);
  // 방송 효과(2026-12-16): 실시간 연결로 받은 효과와 주기 조회로 받은 최근 효과를 한 번씩만 재생
  const { playing: playingEffect, receive: receiveEffects } = useLiveChatEffects(runningId, clockOffset ?? 0);
  useEffect(() => { receiveEffects(live?.chatEffects, "poll"); }, [live?.chatEffects, receiveEffects]);
  // 일시정지 신호를 받으면 다시 읽기 전에 영상·소리부터 바로 끈다
  const stopPlayersNow = useRef<() => void>(() => {});
  useLiveProductEvents(runningId ? code : undefined, refreshProducts, {
    onPause: () => stopPlayersNow.current(),
    onChatEffect: (effect) => receiveEffects([effect], "live"),
    onChat: (messages) => {
      const at = Date.now();
      messages.forEach(message => pushedChat.current.set(message.id, { at, message }));
      setLive(prev => prev && { ...prev, chatMessages: withPushedChat(prev.chatMessages).slice(0, CHAT_KEEP) });
    },
    onGame: () => window.dispatchEvent(new Event(GAME_CHANGED_EVENT)),
  });
  useEffect(() => {
    if (live?.status !== "LIVE" && live?.status !== "SCHEDULED") return;
    const refresh = () => { if (!document.hidden) void fetchLive(); };
    const interval = setInterval(fetchLive, 8000);
    document.addEventListener("visibilitychange", refresh);
    return () => {
      clearInterval(interval);
      document.removeEventListener("visibilitychange", refresh);
    };
  }, [live?.status, fetchLive]);

  // ── YouTube 실시간 채팅 수집 트리거 ─────────────────────────────
  // 라이브(YouTube) 진행 중, 서버가 서비스 공용 키로 YouTube 채팅을 폴링해
  // 앱 채팅에 병합하도록 주기적으로 요청한다. 서버가 window 당 1회만 실제 폴링하므로
  // 여러 시청자가 동시에 호출해도 쿼터가 낭비되지 않는다. (수신 결과는 위 8초 폴링으로 표시)
  useEffect(() => {
    // YouTube 방송, 또는 자체 송출(IVS)을 셀러 YouTube 로 동시 송출 중일 수 있는 방송(서버가 동시 송출 여부를 판단)
    if (live?.status !== "LIVE" || (live?.platform !== "YOUTUBE" && live?.platform !== "IVS") || !live?.id) return;
    const liveId = live.id;
    const ping = () => {
      // 화면을 보고 있지 않은 탭은 수집을 요청하지 않는다(쿼터 절약)
      if (typeof document !== "undefined" && document.visibilityState === "hidden") return;
      fetch("/api/live/youtube-sync", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ liveId }),
      }).catch(() => {});
    };
    ping();
    const interval = setInterval(ping, 5000);
    return () => clearInterval(interval);
  }, [live?.status, live?.platform, live?.id]);

  // ── Facebook 라이브 댓글 수집 트리거 (2026-11-30) ─────────────────
  // Facebook 방송 진행 중이면 서버가 셀러 페이지의 새 댓글을 읽어 채팅에 넣도록 5초마다 요청한다(라이브당 한 번만 실제 조회).
  useEffect(() => {
    if (live?.status !== "LIVE" || live?.platform !== "FACEBOOK" || !live?.id) return;
    const liveId = live.id;
    const ping = () => {
      if (typeof document !== "undefined" && document.visibilityState === "hidden") return;
      fetch("/api/live/facebook-sync", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ liveId }),
      }).catch(() => {});
    };
    ping();
    const interval = setInterval(ping, 5000);
    return () => clearInterval(interval);
  }, [live?.status, live?.platform, live?.id]);

  // 폴링 배치로 몰려온 YouTube·Facebook 채팅을 순차 표시 (앱 채팅은 즉시 표시)
  const staggeredChatMessages = useStaggeredChat(live?.chatMessages ?? EMPTY_CHAT, {
    shouldStagger: (m) => Boolean(m.isYoutube || m.isFacebook),
  });

  // 유튜브 영상이면 전체 채팅과 유튜브 실제 방송 시작 시각을 한 번 받아 둔다
  const isYoutubeLive = !!live?.externalUrl && !!getYoutubeEmbedUrl(live.externalUrl);
  useEffect(() => {
    if (!isYoutubeLive) return;
    let cancelled = false;
    fetch(`/api/live?mode=chat_replay&code=${code}`)
      .then((r) => r.json())
      .then((d) => {
        const startMs = d?.ytStartedAt ? new Date(d.ytStartedAt).getTime() : NaN;
        if (!cancelled && Number.isFinite(startMs)) setChatReplay({ startMs, messages: d.messages ?? [] });
      })
      .catch(() => {});
    return () => { cancelled = true; };
  }, [isYoutubeLive, code]);

  // 영상 재생 위치에 맞춘 채팅: 화면에 보이는 장면의 실제 시각(방송 시작 + 재생 위치)까지 올라온 채팅만 보여준다.
  //  - 라이브를 실시간으로 볼 때는 유튜브 지연만큼 채팅도 늦게 떠서 영상과 맞고,
  //    지난 장면(되감기·다시보기)을 볼 때는 그 시점의 채팅이 나온다.
  //  - 페이지를 연 뒤 새로 올라온 사이트 채팅(내가 보낸 채팅 포함)은 기다리지 않고 바로 보여준다.
  const chatReplayIds = useMemo(() => new Set((chatReplay?.messages ?? []).map((m) => m.id)), [chatReplay]);
  const playbackWallMs = chatReplay && ytTime !== null ? chatReplay.startMs + ytTime * 1000 : null;
  const playbackSecond = playbackWallMs !== null ? Math.floor(playbackWallMs / 1000) : null;
  const syncedChatMessages = useMemo(() => {
    // 재생 위치를 알 수 없거나 계산이 현재 시각보다 앞서면(시작 시각 오류) 기존 방식으로 표시
    if (!chatReplay || playbackSecond === null || playbackSecond * 1000 > Date.now() + 60_000) return null;
    const limit = playbackSecond * 1000 + 999;
    const byId = new Map<string, LiveData["chatMessages"][number]>();
    for (const m of chatReplay.messages) byId.set(m.id, m);
    for (const m of live?.chatMessages ?? []) byId.set(m.id, m);
    const replayIds = chatReplayIds;
    return Array.from(byId.values())
      .filter((m) => {
        if (!m.isYoutube && !replayIds.has(m.id)) return true;
        return new Date(m.createdAt).getTime() <= limit;
      })
      .sort((a, b) => new Date(b.createdAt).getTime() - new Date(a.createdAt).getTime());
  }, [chatReplay, chatReplayIds, playbackSecond, live?.chatMessages]);
  // 입장 이후 채팅만(2026-12-16): 방송 중에 들어온 시청자는 들어온 순간(직전 30초 여유) 이후 채팅만 본다.
  // 같은 탭에서 2분 안에 새로고침하면 처음 들어온 시각을 이어 쓴다. 끝난 방송(다시보기)은 전체 채팅.
  // 2026-12-17: 기준 시각은 서버 시계로 잡는다(기기 시계가 빠르거나 느려도 새 채팅이 가려지지 않게).
  const [chatFrom, setChatFrom] = useState<number | null>(null);
  const clockKnown = clockOffset !== null;
  useEffect(() => {
    if (typeof window === "undefined" || !clockKnown) return;
    const key = `liveWatch.chatFrom.v2.${code}`;
    const now = Date.now();
    let from = now + (clockOffset ?? 0) - CHAT_FROM_GRACE_MS;
    try {
      const saved = JSON.parse(sessionStorage.getItem(key) || "null");
      if (saved && typeof saved.from === "number" && typeof saved.seen === "number" && now - saved.seen < CHAT_FROM_KEEP_MS) from = saved.from;
    } catch {}
    setChatFrom(from);
    const save = () => { try { sessionStorage.setItem(key, JSON.stringify({ from, seen: Date.now() })); } catch {} };
    save();
    const t = setInterval(save, 15_000);
    window.addEventListener("pagehide", save);
    return () => { clearInterval(t); window.removeEventListener("pagehide", save); save(); };
  }, [code, clockKnown]);
  // 금칙어에 걸려 다른 사람에게 가려진 내 채팅은 내 화면에만 남긴다
  const [myHiddenChats, setMyHiddenChats] = useState<LiveData["chatMessages"]>([]);
  const mergedChatMessages = syncedChatMessages ?? staggeredChatMessages;
  const displayChatMessages = useMemo(() => {
    let list = mergedChatMessages;
    if (myHiddenChats.length) {
      list = [...list, ...myHiddenChats.filter(h => !list.some(m => m.id === h.id))]
        .sort((a, b) => new Date(b.createdAt).getTime() - new Date(a.createdAt).getTime());
    }
    if (live?.status !== "LIVE") return list;
    // 입장 기준 시각을 정하기 전에는 예전 채팅이 잠깐 보였다 사라지지 않게 비워 둔다
    if (chatFrom === null) return [];
    return list.filter(m => new Date(m.createdAt).getTime() >= chatFrom);
  }, [mergedChatMessages, myHiddenChats, live?.status, chatFrom]);

  useEffect(() => {
    chatEndRef.current?.scrollIntoView({ behavior: "smooth" });
  }, [displayChatMessages.length]);

  useEffect(() => {
    let current: boolean | null = null;
    const check = () => {
      const next = window.innerWidth >= 1024;
      if (next === current) return;
      if (current !== null) {
        // 라이브 실시간 지점을 보던 중이면 새 플레이어도 실시간으로 두고, 되감아 보던 중일 때만 이어보기
        const { time, atLiveHead } = ytPosRef.current;
        pendingSeekRef.current = !atLiveHead && time > 1 ? time : null;
      }
      current = next;
      setIsDesktop(next);
    };
    check();
    window.addEventListener("resize", check);
    return () => window.removeEventListener("resize", check);
  }, []);

  // ── PICK 초기 상태 서버에서 조회 ─────────────────────────────
  useEffect(() => {
    if (!live?.seller?.id || !session) return;
    fetch(`/api/sellers/pick?sellerId=${live.seller.id}`)
      .then(r => r.json())
      .then(d => { if (typeof d.picked === "boolean") setFollowed(d.picked); })
      .catch(() => {});
  }, [live?.seller?.id, session]);

  // ── YouTube postMessage 음소거 제어 (일시정지와 독립 동작) ────────
  const postYouTubeCommand = (iframe: HTMLIFrameElement | null, func: string, args: unknown[] = []) => {
    iframe?.contentWindow?.postMessage(JSON.stringify({ event: "command", func, args }), "*");
  };

  const sendYouTubeCommand = useCallback((command: string) => {
    [pcIframeRef.current, mobileIframeRef.current, pipIframeRef.current].forEach(iframe =>
      postYouTubeCommand(iframe, command)
    );
  }, []);

  const mutedRef = useRef(muted);
  mutedRef.current = muted;

  // 새로고침 직후 소리 있는 재생이 막히면 소리를 끄고 재생한다(2026-12-26). 영상마다 한 번만 바꿔 준다.
  const liveNowRef = useRef(false);
  liveNowRef.current = live?.status === "LIVE" && !live.isPaused;
  const isPausedRef = useRef(isPaused);
  isPausedRef.current = isPaused;
  const ytStart = useRef<{ frame: HTMLIFrameElement; state: number; fellBack: boolean; timer?: ReturnType<typeof setTimeout> } | null>(null);
  const playMuted = useCallback((frame: HTMLIFrameElement) => {
    mutedRef.current = true;
    setMuted(true);
    setSoundBlocked(true);
    setIsPaused(false);
    postYouTubeCommand(frame, "mute");
    postYouTubeCommand(frame, "playVideo");
  }, []);
  const watchYouTubeStart = useCallback((frame: HTMLIFrameElement) => {
    if (ytStart.current?.frame === frame) return ytStart.current;
    clearTimeout(ytStart.current?.timer);
    const start: NonNullable<typeof ytStart.current> = { frame, state: -1, fellBack: false };
    let checks = 0;
    const check = () => {
      if (ytStart.current !== start || !frame.isConnected || start.state === 1 || isPausedRef.current || ++checks > 10) return;
      // 3: 불러오는 중 — 조금 더 기다린다
      if (start.state !== 3 && !document.hidden && !start.fellBack) {
        start.fellBack = true;
        if (mutedRef.current) postYouTubeCommand(frame, "playVideo");
        else playMuted(frame);
      }
      start.timer = setTimeout(check, 1000);
    };
    start.timer = setTimeout(check, 1500);
    ytStart.current = start;
    return start;
  }, [playMuted]);
  useEffect(() => () => { clearTimeout(ytStart.current?.timer); ytStart.current = null; }, []);

  // YouTube 플레이어 상태 변화 리스너: 영상 내부 클릭으로 정지해도 소리 멈춤
  useEffect(() => {
    const handleYTMessage = (event: MessageEvent) => {
      try {
        const data = typeof event.data === "string" ? JSON.parse(event.data) : event.data;
        if (!data?.event) return;
        // 화면에 보이는 플레이어의 메시지만 처리 (PiP 전환 시 숨겨진 플레이어가 일시정지되며 보내는 이벤트 무시)
        const source = [pcIframeRef.current, mobileIframeRef.current, pipIframeRef.current].find(
          f => f?.contentWindow && f.contentWindow === event.source
        );
        if (!source || source.getClientRects().length === 0) return;

        // 방송 중 영상만 자동 재생을 확인한다(지난 방송·예정 방송은 직접 재생)
        const start = source === pipIframeRef.current || !liveNowRef.current ? null : watchYouTubeStart(source);

        // 100: 영상 없음(삭제·비공개), 101/150: 소유자가 퍼가기를 막음
        if (data.event === "onError" && [100, 101, 150].includes(Number(data.info))) {
          setPlayerReady(false);
          setYtPlayerError(true);
          return;
        }

        if (data.event === "onReady") {
          setPlayerReady(true);
          postYouTubeCommand(source, mutedRef.current ? "mute" : "unMute");
          if (pendingSeekRef.current !== null) {
            postYouTubeCommand(source, "seekTo", [pendingSeekRef.current, true]);
            pendingSeekRef.current = null;
          }
        } else if (pendingSeekRef.current === null && data.info) {
          // 이어보기 대기 중에는 새 플레이어의 0초 보고로 덮어쓰지 않음
          if (typeof data.info.currentTime === "number") {
            ytPosRef.current.time = data.info.currentTime;
            // 초당 여러 번 오는 보고를 0.5초 단위로만 반영해 불필요한 렌더를 줄인다
            const t = data.info.currentTime as number;
            setYtTime((prev) => (prev !== null && Math.abs(prev - t) < 0.5 ? prev : t));
          }
          if (typeof data.info.progressState?.isAtLiveHead === "boolean") {
            ytPosRef.current.atLiveHead = data.info.progressState.isAtLiveHead;
          }
        }

        let playerState: number | null = null;
        // onStateChange: data.info = number (1=playing, 2=paused, 0=ended)
        if (data.event === "onStateChange" && typeof data.info === "number") {
          playerState = data.info;
        } else if (data.event === "infoDelivery" && data.info?.playerState !== undefined) {
          playerState = data.info.playerState;
        }
        if (playerState === null) return;
        setPlayerReady(true);
        if (start) {
          start.state = playerState;
          // 소리를 켜는 순간 브라우저가 멈춘 경우(아직 아무것도 누르지 않음) — 일시정지로 보지 않는다
          if (playerState === 2 && !start.fellBack && !mutedRef.current && !isPausedRef.current && noGestureYet()) {
            start.fellBack = true;
            playMuted(source);
            return;
          }
        }
        if (playerState === 2 || playerState === 0) {
          // 일시정지 / 종료 → 소리 확실히 끔
          setIsPaused(true);
          postYouTubeCommand(source, "mute");
        } else if (playerState === 1) {
          // 재생 재개 → 사용자가 음소거하지 않았다면 소리 복구
          setIsPaused(false);
          if (!mutedRef.current) postYouTubeCommand(source, "unMute");
        }
      } catch {}
    };
    window.addEventListener("message", handleYTMessage);
    return () => window.removeEventListener("message", handleYTMessage);
  }, [playMuted, watchYouTubeStart]);

  // 현재 보이는 플레이어에 이벤트 구독(listening) 요청 → 재생 위치(infoDelivery)·onReady 수신
  useEffect(() => {
    if (!isPip && live?.status === "LIVE") return; // 실시간 영상은 EntryYouTube가 직접 구독한다.
    const iframe = isPip ? pipIframeRef.current : isDesktop ? pcIframeRef.current : mobileIframeRef.current;
    if (!iframe) return;
    const subscribe = () =>
      iframe.contentWindow?.postMessage(JSON.stringify({ event: "listening", id: 1, channel: "widget" }), "*");
    iframe.addEventListener("load", subscribe);
    subscribe();
    return () => iframe.removeEventListener("load", subscribe);
  }, [isDesktop, isPip, live?.externalUrl, live?.status]);

  // ── PiP 전환: 미니 플레이어도 별도 iframe 이므로 보던 위치를 넘겨주고, 숨는 쪽은 멈춘다 ──
  const openPip = () => {
    const { time, atLiveHead } = ytPosRef.current;
    pendingSeekRef.current = !atLiveHead && time > 1 ? time : null;
    postYouTubeCommand(mobileIframeRef.current, "pauseVideo");
    setIsPip(true);
  };

  const closePip = () => {
    const mobile = mobileIframeRef.current;
    if (ytPosRef.current.time > 1) postYouTubeCommand(mobile, "seekTo", [ytPosRef.current.time, true]);
    postYouTubeCommand(mobile, "playVideo");
    setIsPip(false);
  };

  // ── 핸들러 ────────────────────────────────────────────────────
  const showToast = useCallback((message: string, cartName?: string) => {
    if (toastTimer.current) clearTimeout(toastTimer.current);
    setToast({ message, cartName, id: Date.now() });
    toastTimer.current = setTimeout(() => setToast(null), cartName !== undefined ? 3200 : 2500);
  }, []);
  useEffect(() => () => {
    if (toastTimer.current) clearTimeout(toastTimer.current);
  }, []);

  const handleSendChat = useCallback(async (msg: string) => {
    if (!msg.trim() || !live) return false;
    try {
      const nick = session?.user?.name || session?.user?.email?.split("@")[0] || "익명";
      const response = await fetch("/api/live", {
        method: "POST", headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ action: "chat", liveId: live.id, message: msg, nickname: nick }),
      });
      if (!response.ok) {
        const data = await response.json().catch(() => ({}));
        showToast(response.status === 401 ? "로그인 후 채팅을 보낼 수 있어요." : data.error || "채팅을 보내지 못했어요.");
        return false;
      }
      const sent = await response.json().catch(() => null);
      if (sent?.hidden && sent.message) {
        setMyHiddenChats(prev => [...prev.slice(-19), {
          id: sent.message.id, nickname: sent.message.nickname, message: sent.message.message,
          createdAt: sent.message.createdAt, isManager: false, isSystem: false, userId: sent.message.userId,
        }]);
      }
      void fetchLive();
      return true;
    } catch {
      showToast("채팅을 보내지 못했어요. 다시 시도해 주세요.");
      return false;
    }
  }, [live, session, fetchLive]);
  const handleClaimCoupon = async (couponId: string) => {
    setCouponClaimLoading(couponId);
    try {
      const res = await fetch("/api/live", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ action: "claim_coupon", couponId }),
      });
      const data = await res.json();
      if (data.success) {
        setCouponClaimed(prev => ({ ...prev, [couponId]: true }));
        navigator.clipboard?.writeText(data.couponCode).catch(() => {});
        showToast(`쿠폰 발급 완료: ${data.couponCode}`);
        fetchLive();
      } else if (data.alreadyClaimed) {
        setCouponClaimed(prev => ({ ...prev, [couponId]: true }));
        showToast("이미 받으신 쿠폰입니다.");
      } else {
        showToast(data.error || "쿠폰 발급에 실패했습니다.");
      }
    } catch {
      showToast("쿠폰 발급 중 오류가 발생했습니다.");
    } finally {
      setCouponClaimLoading(null);
    }
  };

  const handleAddToCart = async (productId: string, quantity = 1) => {
    if (!live || cartLoading || saleBlocked(productId)) return;
    const product = live.products.find(lp => lp.product.id === productId)?.product;
    if (!product) return;
    if (product?.hasVariants) {
      setPcSelectedProductId(null);
      openBuySheet(productId, quantity);
      return;
    }
    setCartLoading(productId);
    try {
      if (!await appConfirm(liveCartQuestion(product.name, quantity))) return;
      const latest = liveRef.current;
      const item = latest?.products.find(lp => lp.product.id === productId);
      if (!latest || latest.id !== live.id || !item || liveSaleLabel(item.saleState)) {
        showToast("현재 담을 수 없는 상품이에요.");
        return;
      }
      const res = await fetch("/api/cart", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ productId, sellerId: live.seller.id, quantity, liveStreamId: live.id }),
      });
      if (res.ok) { showToast("장바구니에 담았어요.", product.name); void fetchCart(true); }
      else if (res.status === 401) showToast("로그인이 필요합니다.");
      else { const d = await res.json().catch(() => ({})); showToast(d.error || "장바구니 추가에 실패했습니다."); }
    } catch { showToast("장바구니 추가 중 오류가 발생했습니다."); }
    finally { setCartLoading(null); }
  };

  const openCart = () => {
    setShowCart(true);
    // 종료된 방송은 주기 조회가 없어 장바구니를 열 때 판매 가능 여부를 다시 읽는다.
    if (live?.status === "ENDED") refreshProducts();
  };
  useEffect(() => {
    const onMessage = (e: MessageEvent) => {
      if (e.origin !== window.location.origin || !purchaseFrame.current || e.source !== purchaseFrame.current.contentWindow ||
          e.data?.type !== "klb:cart-added" || e.data.productId !== selectedProductId) return;
      const added = live?.products.find(lp => lp.product.id === selectedProductId);
      showToast("장바구니에 담았어요.", added?.product.name ?? "");
      void fetchCart(true);
    };
    window.addEventListener("message", onMessage);
    return () => window.removeEventListener("message", onMessage);
  }, [showToast, selectedProductId, live?.products, fetchCart]);

  const handleCartQtyChange = async (itemId: string, quantity: number) => {
    if (quantity < 1) return;
    setCartItemLoading(itemId);
    try {
      const res = await fetch("/api/cart", { method: "PATCH", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ itemId, quantity }) });
      if (!res.ok) showToast((await res.json()).error || "수량 변경에 실패했습니다.");
      await fetchCart(res.ok);
    } catch { showToast("수량 변경에 실패했습니다."); } finally { setCartItemLoading(null); }
  };

  const handleCartDelete = async (itemId: string) => {
    setCartItemLoading(itemId);
    try {
      const res = await fetch("/api/cart", { method: "DELETE", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ itemId }) });
      await fetchCart(res.ok);
    } catch {} finally { setCartItemLoading(null); }
  };

  const handleMuteToggle = useCallback(() => {
    const next = !muted;
    setMuted(next);
    sendYouTubeCommand(next ? "mute" : "unMute");
    ivsPlayerRef.current?.setMuted(next);
  }, [sendYouTubeCommand, muted, ivsPlayerRef]);

  // 일시정지: pauseVideo + mute 동시 전송 (state updater 밖에서 side effect 처리)
  const handlePauseToggle = useCallback(() => {
    const next = !isPaused;
    setIsPaused(next);
    if (next) {
      sendYouTubeCommand("pauseVideo");
      sendYouTubeCommand("mute");
      ivsPlayerRef.current?.pause();
      ivsPlayerRef.current?.setMuted(true);
    } else {
      sendYouTubeCommand("playVideo");
      if (!muted) sendYouTubeCommand("unMute");
      // 자체 송출 방송 중이면 멈춘 장면이 아니라 지금 방송 중인 장면으로 이어 보고, 소리도 함께 켠다(2026-12-20)
      if (live?.platform === "IVS" && live?.status === "LIVE" && !rewinding && ivsPlayerRef.current?.goLive) {
        setMuted(false);
        ivsPlayerRef.current.setMuted(false);
        ivsPlayerRef.current.goLive();
      } else {
        ivsPlayerRef.current?.play();
        ivsPlayerRef.current?.setMuted(muted);
      }
    }
  }, [isPaused, sendYouTubeCommand, muted, live?.platform, live?.status, rewinding, ivsPlayerRef]);

  // 일시정지 신호(2026-12-16): 다시 읽기 전에 영상·소리를 바로 끈다
  stopPlayersNow.current = () => {
    sendYouTubeCommand("pauseVideo");
    sendYouTubeCommand("mute");
    ivsPlayerRef.current?.pause();
    ivsPlayerRef.current?.setMuted(true);
  };

  // ── 실시간 시청자 수: 방송 중이면 20초마다 "보는 중" 신호를 보내고, 떠날 때 알린다 ──
  const isLiveNow = live?.status === "LIVE";

  // ── 방송 미니 플레이어(2026-12-20): 방송 중에 이 화면을 떠나 사이트 안 다른 화면으로 가면 구석 작은 창으로 이어 본다 ──
  const miniRef = useRef<Omit<MiniLiveInfo, "openedAt"> | null>(null);
  {
    const ytEmbed = live?.externalUrl ? getYoutubeEmbedUrl(live.externalUrl) : null;
    miniRef.current = live && live.status === "LIVE" && !live.isPaused
      ? (live.platform === "IVS" && live.playbackUrl
          ? { code, title: live.title, platform: "IVS", src: live.playbackUrl, sellerName: live.seller?.shopName ?? null }
          : ytEmbed ? { code, title: live.title, platform: "YOUTUBE", src: ytEmbed, sellerName: live.seller?.shopName ?? null } : null)
      : null;
  }
  useEffect(() => {
    // 시청 화면에 들어오면 작은 창은 닫는다(같은 방송을 크게 보거나 다른 방송으로 옮김)
    closeMiniLive();
    return () => {
      const info = miniRef.current;
      if (info && (!roomId || window.location.pathname !== watchUrl)) {
        openMiniLive({ ...info, roomId, muted: mutedRef.current });
      }
    };
  }, [code, roomId, watchUrl]);

  // 방송 중 휴대폰 화면이 꺼지지 않게(2026-12-16) — 버튼 없이 자동, 방송이 끝나면 푼다
  useLiveScreenWakeLock(isLiveNow);
  useEffect(() => {
    if (!isLiveNow) return;
    // 같은 브라우저의 여러 탭은 한 명으로 센다 (저장소를 못 쓰면 이 페이지에서만 쓰는 키)
    let viewerKey = "";
    try { viewerKey = localStorage.getItem("liveWatch.viewerKey") || ""; } catch {}
    if (!/^[A-Za-z0-9_-]{8,64}$/.test(viewerKey)) {
      viewerKey = `v${Date.now().toString(36)}${Math.random().toString(36).slice(2, 10)}`;
      try { localStorage.setItem("liveWatch.viewerKey", viewerKey); } catch {}
    }
    const url = `/api/live/${code}/viewers`;
    const beat = () =>
      fetch(url, { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ viewerKey }) })
        .then((r) => r.json())
        .then((d) => {
          if (typeof d?.viewerCount !== "number") return;
          setLive((prev) => prev && { ...prev, viewerCount: d.viewerCount, peakViewerCount: d.peakViewerCount, likeCount: Math.max(prev.likeCount, d.likeCount ?? 0) });
        })
        .catch(() => {});
    beat();
    const t = setInterval(beat, 20_000);
    const leave = () => {
      const payload = new Blob([JSON.stringify({ viewerKey, leave: true })], { type: "application/json" });
      navigator.sendBeacon?.(url, payload);
    };
    window.addEventListener("pagehide", leave);
    return () => {
      clearInterval(t);
      window.removeEventListener("pagehide", leave);
      leave();
    };
  }, [isLiveNow, code]);

  // ── 좋아요: 계정마다 방송당 한 번(2026-12-26) ──
  const likeBusy = useRef(false);
  useEffect(() => {
    setLiked(false);
    if (!buyerId) return;
    const request = new AbortController();
    fetch(`/api/live/${code}/like`, { signal: request.signal, cache: "no-store" })
      .then(r => r.json())
      .then(d => { if (!request.signal.aborted && d?.liked) setLiked(true); })
      .catch(() => {});
    return () => request.abort();
  }, [code, buyerId]);

  const handleLike = () => {
    if (liked) { showToast("좋아요는 방송마다 한 번만 누를 수 있어요."); return; }
    if (live?.status !== "LIVE" || likeBusy.current) return;
    likeBusy.current = true;
    setLive(prev => prev && { ...prev, likeCount: prev.likeCount + 1 });
    fetch(`/api/live/${code}/like`, { method: "POST" })
      .then(async r => {
        const d = await r.json();
        if (typeof d?.likeCount !== "number") throw new Error(d?.error);
        // 다른 기기에서 이미 누른 계정이면 방금 더한 하나를 되돌린다
        setLive(prev => prev?.shareCode === code ? { ...prev, likeCount: d.added ? Math.max(prev.likeCount, d.likeCount) : d.likeCount } : prev);
      })
      .catch(() => {
        setLiked(false);
        setLive(prev => prev?.shareCode === code ? { ...prev, likeCount: Math.max(0, prev.likeCount - 1) } : prev);
        showToast("좋아요를 저장하지 못했어요. 다시 눌러 주세요.");
      })
      .finally(() => { likeBusy.current = false; });
    setLiked(true);
    // 좋아요 하트: 화면 아래에서 피어오른다(동시에 최대 6개, 2.6초)
    const id = Date.now() + Math.random();
    setLikeAnim(prev => [...prev, id].slice(-LIKE_PLUME_MAX));
    setTimeout(() => setLikeAnim(prev => prev.filter(a => a !== id)), LIKE_PLUME_MS);
  };

  // ── PICK 토글 (서버 API 호출) ─────────────────────────────────
  const handleFollowToggle = async () => {
    if (!live?.seller?.id) return;
    try {
      const res = await fetch("/api/sellers/pick", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ sellerId: live.seller.id }),
      });
      if (res.status === 401) { showToast("로그인이 필요합니다"); return; }
      const data = await res.json();
      if (typeof data.picked === "boolean") {
        setFollowed(data.picked);
        showToast(data.picked ? "라이브 알림을 켰어요!" : "라이브 알림을 껐어요");
      }
    } catch {
      showToast("잠시 후 다시 시도해주세요");
    }
  };

  const shareUrl = typeof window !== "undefined" ? window.location.origin + watchUrl : "";
  const handleCopyUrl = () => {
    navigator.clipboard.writeText(shareUrl)
      .then(() => { setShowSharePopup(false); showToast("링크가 복사되었습니다."); })
      .catch(() => { setShowSharePopup(false); showToast("링크 복사에 실패했습니다."); });
  };

  const handleNativeShare = () => {
    if (navigator.share && live) {
      navigator.share({
        title: liveShareTitle("watch", live.roomTitle || live.siteTitle || live.seller.shopName, live.title),
        text: liveShareCard("watch", code, live.shareSlogan).slogan, url: shareUrl,
      }).catch(() => {});
    }
    setShowSharePopup(false);
  };

  // 상품 구매 창 열기 — 여는 순간의 수량·방송 ID(방송 중일 때만)를 고정해 둔다. 구매 창은 꼭 이 함수로 연다.
  // 품절·판매 종료 상품은 구매 창을 열지 않고 알려 준다(2026-12-03)
  const saleBlocked = (productId: string): boolean => {
    const st = live?.products.find((p) => p.product.id === productId)?.saleState;
    if (st === "WAIT") {
      showToast("방송이 시작되면 구매할 수 있어요.");
      return true;
    }
    if (st === "SOLD_OUT" || st === "ENDED") {
      showToast(st === "SOLD_OUT" ? "품절된 상품이에요." : "판매가 끝난 상품이에요.");
      return true;
    }
    return false;
  };

  const openBuySheet = (productId: string, qty = 1) => {
    if (!live) return;
    if (saleBlocked(productId)) return;
    setBuySheetQty(Math.max(1, qty));
    // 방송 중이거나, 끝난 지 30분 안(특가 유예)이면 방송 ID를 넘겨 창에도 같은 특가가 보이게 한다(2026-12-17)
    const inGrace = live.status === "ENDED" && !!live.priceGraceUntil && new Date(live.priceGraceUntil).getTime() > Date.now();
    setBuySheetLiveId(live.status === "LIVE" || inGrace ? live.id : null);
    setSelectedProductId(productId);
  };

  const handleBuyClick = (productId: string) => {
    if (!live) return;
    if (saleBlocked(productId)) return;
    const isMobile = typeof window !== "undefined" && window.innerWidth < 1024;
    if (isMobile) openBuySheet(productId);
    else { setPcPurchaseQty(1); setPcSelectedProductId(productId); }
  };

  // PC 구매창의 "바로 구매" — 고른 수량을 들고 상품 상세(옵션 선택) → 결제 화면으로 이어간다.
  // 방송 중이면 방송 ID 가 함께 넘어가 방송 특가가 결제까지 같은 값으로 적용된다.
  const handlePcBuyNow = (productId: string) => {
    setPcSelectedProductId(null);
    openBuySheet(productId, pcPurchaseQty);
  };

  const openNotices = async () => {
    setShowNotices(true);
    if (notices) return;
    setNoticesLoading(true);
    try {
      const res = await fetch(`/api/live/${code}/notices`);
      const data = await res.json();
      setNotices(data.notices || []);
    } catch { setNotices([]); }
    finally { setNoticesLoading(false); }
  };

  // ── 로딩 / 에러 ──────────────────────────────────────────────
  if (loading) return <LiveLoading />;

  if (!live) return (
    <div className="fixed inset-0 flex flex-col items-center justify-center bg-[#0f0f1a] text-white p-6">
      <Video size={48} className="text-white/20 mb-4" />
      <p className="text-lg font-bold mb-2">라이브를 찾을 수 없습니다</p>
      <p className="text-sm text-white/40 mb-6">{error || "잘못된 주소이거나 종료된 라이브입니다."}</p>
      <button type="button" onClick={fetchLive} className="mb-4 underline text-sm">다시 시도</button>
      <Link href={roomId ? liveRoomPath(roomId, "channel") : liveSharePath(code, "channel")} className="px-5 py-2.5 text-white rounded-xl text-sm font-bold hover:opacity-80" style={{ backgroundColor: "#e8f1ff", color: "#0050C8", boxShadow: "inset 0 0 0 1px #c9dcfb" }}>
        채널로 이동
      </Link>
    </div>
  );

  // ── 파생 상태 ─────────────────────────────────────────────────
  const exposedProduct = live.products.find(p => p.isActive) || null;
  const currentProduct = exposedProduct;
  const discountPercent = currentProduct?.livePrice && currentProduct?.product?.basePrice
    ? Math.round(((currentProduct.product.basePrice - Number(currentProduct.livePrice)) / currentProduct.product.basePrice) * 100) : 0;
  const displayPrice = currentProduct ? (Number(currentProduct.livePrice) || currentProduct.product.basePrice) : 0;
  const isLive = live.status === "LIVE";
  const productControls = isLive && productAccess?.liveId === live.id && productAccess.userId === sellerUserId ? (
    <LiveProductControls liveId={live.id} isLive canRegister={productAccess.canRegister} onChanged={message => {
      showToast(message);
      refreshProducts();
    }} />
  ) : null;
  const isEnded = live.status === "ENDED";
  const isScheduled = live.status === "SCHEDULED";
  // 일시정지 중(2026-12-16): 서버가 영상 주소를 비워 보내고, 영상 자리에 휴식 화면을 둔다(채팅·구매·쿠폰은 그대로)
  const livePaused = isLive && !!live.isPaused;
  const isHost = isLive && productAccess?.liveId === live.id && productAccess.userId === sellerUserId;
  const youtubeVideoUrl = live.externalUrl ? getYoutubeEmbedUrl(live.externalUrl) : null;
  // 지난 방송인데 유튜브 영상이 내려갔으면 플레이어 대신 노시그널 화면
  const noSignal = isEnded && !!youtubeVideoUrl && (!!live.ytUnavailable || ytPlayerError);
  const youtubeEmbedUrl = noSignal ? null : youtubeVideoUrl;
  const externalLinkUrl = !youtubeVideoUrl && live.externalUrl ? live.externalUrl : null;
  // 자체 송출(IVS): 유튜브 iframe 대신 IVS 플레이어. 하울링 방지를 위해 레이아웃이 정해진 뒤 한쪽에만 마운트한다.
  const ivsSrc = live.platform === "IVS" && live.playbackUrl ? live.playbackUrl : null;
  // 방송 중 돌려보기(2026-12-20): 녹화 주소가 있을 때만 버튼을 보여 준다
  const canRewind = !!ivsSrc && live.status === "LIVE" && !live.isPaused && (rewinding || !!live.rewindUrl);
  const timeshiftOn = canRewind && rewinding;
  const ivsPlayer = ivsSrc ? (
      <IvsPlayer
        key={timeshiftOn ? "timeshift" : "live"}
        ref={ivsPlayerRef}
        src={timeshiftOn && recording ? recording.url : ivsSrc}
        isVod={isEnded}
        onControlReady={setPlayerReady}
        muted={muted}
        title={live.title}
        bufferingIndicator={<LiveLoading compact label="영상을 불러오는 중" />}
        watchMode
        paused={isPaused}
        onMutedChange={setMuted}
        timeshift={timeshiftOn}
        onGoLive={() => { setRecording(null); setIsPaused(false); }}
        interrupted={isLive && !!live.hadSignal}
      />
  ) : null;
  // 게임 결과를 영상과 맞추기 위한 지연(초). 돌려보기 중에는 실시간 결과를 늦출 기준이 없어 그대로 둔다.
  const videoDelay = () => ivsPlayerRef.current?.liveDelay?.() ?? null;
  const ivsNode = ivsPlayer ? (
    <div className="absolute inset-0" data-mall-live-video>
      {isLive && !timeshiftOn
        ? <EntryPlayer id={live.id + ":ivs:" + ivsSrc}>{ivsPlayer}</EntryPlayer>
        : ivsPlayer}
    </div>
  ) : null;
  const youtubeNode = isLive && youtubeEmbedUrl && isDesktop !== null ? (
    <EntryPlayer id={live.id + ":yt:" + youtubeEmbedUrl}>
      <EntryYouTube src={youtubeEmbedUrl} title={live.title} frame={isDesktop ? pcIframeRef : mobileIframeRef} />
    </EntryPlayer>
  ) : null;
  const handleRewindToggle = canRewind ? () => {
    setIsPaused(false);
    if (rewinding) {
      ivsPlayerRef.current?.rewindTen?.();
      if (isPaused) ivsPlayerRef.current?.play();
    } else if (live.rewindUrl) setRecording({ id: live.id, url: live.rewindUrl });
  } : undefined;
  // 휴대폰 홈·다른 앱 위 작은 창(화면 속 화면, 2026-12-20) — 자체 송출 방송 중, 지원하는 브라우저만
  const handleSystemPip = ivsSrc && isLive && !livePaused && pipSupported ? () => { void ivsPlayerRef.current?.togglePip?.(); } : undefined;
  // Facebook 방송: 공식 삽입 플레이어. IVS 처럼 레이아웃이 정해진 뒤 한쪽에만 마운트한다(소리 겹침 방지). 같은 ref 로 소리·일시정지 제어.
  const fbUrl = !ivsNode && live.platform === "FACEBOOK" && live.externalUrl && isFacebookUrl(live.externalUrl) ? live.externalUrl : null;
  const videoPlayerNode = livePaused
    ? <LiveBreakScreen />
    : ivsNode ?? youtubeNode ?? (fbUrl ? <div className="absolute inset-0" data-mall-live-video><FacebookPlayer onControlReady={setPlayerReady} ref={ivsPlayerRef} url={fbUrl} muted={muted} onSoundBlocked={() => { setMuted(true); setSoundBlocked(true); }} title={live.title} /></div> : null);
  // 방송 효과·좋아요 하트 — 영상 위에 겹치고 화면 터치를 막지 않는다
  const stageOverlay = (
    <>
      <RoomLayer live={live} />
      {isLive && !livePaused && live.purchaseAlerts && <ViewerPurchase key={live.id} alerts={live.purchaseAlerts} />}
      <LiveChatEffect play={isLive ? playingEffect : null} />
      <LikePlumeLayer plumes={likeAnim} />
      {isLive && !livePaused && soundBlocked && muted && !isPaused && !ivsNode && (youtubeEmbedUrl || fbUrl) && (
        <button type="button" data-testid="live-unmute" onClick={() => { setSoundBlocked(false); handleMuteToggle(); }}
          className="pointer-events-auto absolute left-1/2 top-1/2 z-30 inline-flex -translate-x-1/2 -translate-y-1/2 items-center gap-2 whitespace-nowrap rounded-full bg-white/95 px-4 py-2.5 text-[13px] font-bold text-gray-900 shadow-xl">
          <VolumeX size={17} className="text-[#dd2448]" /> 소리 켜기
        </button>
      )}
    </>
  );
  const selectedLp = selectedProductId ? live.products.find(p => p.product.id === selectedProductId) : null;
  const pcSelectedLp = pcSelectedProductId ? live.products.find(p => p.product.id === pcSelectedProductId) : null;
  const pcLimit=pcInventory?.variants.length ? Math.max(...pcInventory.variants.map(v=>v.stock)) : pcInventory?.stock ?? 99;
  const pcUnavailable = liveSaleLabel(pcSelectedLp?.saleState) ?? (pcPurchaseQty>pcLimit ? (pcLimit?"수량을 줄여 주세요":"품절") : null);
  const cart = showCart ? broadcastCart(live, cartItems) : null;
  const pcSubtotal = pcSelectedLp ? Number(pcSelectedLp.livePrice ?? pcSelectedLp.product.basePrice) * pcPurchaseQty : 0;
  const myNickname = session?.user?.name || (session?.user?.email ? session.user.email.split("@")[0] : "익명");

  // ── 공통 쿠폰 렌더 ────────────────────────────────────────────
  const renderCoupons = () => (
    <div className="space-y-4">
      {live.coupons && live.coupons.length > 0 ? live.coupons.map(coupon => {
        const isSoldOut = coupon.maxCount !== null && coupon.issuedCount >= coupon.maxCount;
        const isClaimed = couponClaimed[coupon.id];
        return (
          <div key={coupon.id} className="relative overflow-hidden border-2 border-dashed rounded-2xl p-4"
            style={{ borderColor: isSoldOut ? "#e5e7eb" : HONEY }}>
            <div className="absolute right-3 top-3 opacity-[0.07]"><Ticket size={52} style={{ color: HONEY }} /></div>
            <div className="mb-2">
              <span className="text-[26px] font-black" style={{ color: isSoldOut ? "#9ca3af" : PRIMARY }}>
                {coupon.discountValue.toLocaleString()}{coupon.discountType === "PERCENT" ? "%" : "원"}
              </span>
              <span className="text-sm text-gray-500 ml-1.5">할인</span>
            </div>
            <div className="flex items-center gap-2 bg-gray-50 rounded-xl px-3 py-2 mb-3">
              <code className="text-sm font-mono font-bold text-gray-800 flex-1 tracking-wider">{coupon.code}</code>
              <button onClick={() => { navigator.clipboard.writeText(coupon.code); showToast("쿠폰 코드가 복사되었습니다."); }}
                className="flex items-center gap-1 text-[11px] font-semibold px-2.5 py-1 rounded-lg transition-colors"
                style={{ color: PRIMARY, backgroundColor: HONEY_BG }}>
                <Copy size={11} /> 복사
              </button>
            </div>
            <div className="space-y-0.5 mb-3">
              <p className="text-[11px] text-gray-400">· 유효기간: 라이브 종료 후 {coupon.validDays}일</p>
              {coupon.minOrderAmount != null && coupon.minOrderAmount > 0 && (
                <p className="text-[11px] text-gray-400">· 최소 주문금액: {coupon.minOrderAmount.toLocaleString()}원 이상</p>
              )}
              {coupon.maxCount != null && (
                <p className="text-[11px] text-gray-400">
                  · 발급 현황: {coupon.issuedCount}/{coupon.maxCount}개
                  {isSoldOut && <span className="ml-1 text-red-400 font-medium">매진</span>}
                </p>
              )}
            </div>
            {isSoldOut && !isClaimed ? (
              <div className="w-full py-2.5 text-center text-sm font-bold text-gray-400 bg-gray-100 rounded-xl">매진</div>
            ) : isClaimed ? (
              <div className="w-full py-2.5 text-center text-sm font-bold flex items-center justify-center gap-1.5 rounded-xl"
                style={{ color: PRIMARY, backgroundColor: HONEY_BG }}>
                <CheckCircle size={15} /> 발급 완료
              </div>
            ) : (
              <button onClick={() => handleClaimCoupon(coupon.id)} disabled={couponClaimLoading === coupon.id}
                className="w-full py-2.5 text-sm font-bold text-white rounded-xl transition-opacity hover:opacity-90 disabled:opacity-60 flex items-center justify-center gap-1.5"
                style={{ backgroundColor: PRIMARY }}>
                {couponClaimLoading === coupon.id ? <Loader2 size={14} className="animate-spin" /> : <Ticket size={14} />}
                쿠폰 받기
              </button>
            )}
          </div>
        );
      }) : (
        <div className="py-12 text-center">
          <Ticket size={40} className="text-gray-200 mx-auto mb-3" />
          <p className="text-[14px] font-bold text-gray-400">쿠폰 없음</p>
          <p className="text-[12px] text-gray-300 mt-1">현재 사용 가능한 쿠폰이 없습니다.</p>
        </div>
      )}
    </div>
  );

  // ── 공통 혜택 렌더 ────────────────────────────────────────────
  const renderBenefits = () => (
    <div className="space-y-3">
      {[
        { icon: Truck, label: "배송비", desc: "상품별 배송 조건을 확인해 주세요", color: "bg-blue-50 text-blue-500" },
        { icon: Tag, label: "라이브 특가", desc: "방송 중에만 적용되는 특별 할인가", color: "bg-red-50 text-red-500" },
        { icon: Gift, label: "정품 보장", desc: "브랜드 공식 정품만 판매합니다", color: "bg-green-50 text-green-600" },
        { icon: Package, label: "교환·반품", desc: "상품 상세에서 조건을 확인해 주세요", color: "bg-purple-50 text-purple-500" },
        { icon: Star, label: "멤버 혜택", desc: "멤버 가입 시 추가 적립", color: "bg-yellow-50 text-yellow-600" },
      ].map((b, i) => {
        const [bgCls, textCls] = b.color.split(" ");
        return (
          <div key={i} className={`flex items-center gap-3 p-4 rounded-xl ${bgCls}`}>
            <div className={`w-10 h-10 rounded-full ${bgCls} flex items-center justify-center flex-shrink-0`}>
              <b.icon size={18} className={textCls} />
            </div>
            <div>
              <p className={`text-[13px] font-bold ${textCls}`}>{b.label}</p>
              <p className="text-[11px] text-gray-500 mt-0.5">{b.desc}</p>
            </div>
          </div>
        );
      })}
    </div>
  );

  // ── 공통 소개 렌더 ────────────────────────────────────────────
  const renderIntro = () => (
    <div className="space-y-5">
      <div>
        <h3 className="text-[13px] font-bold text-gray-800 mb-2 flex items-center gap-1.5">
          <Info size={13} style={{ color: PRIMARY }} /> 라이브 소개
        </h3>
        <div className="bg-gray-50 rounded-xl p-4">
          <p className="break-words text-xs font-semibold text-blue-700">{live.roomTitle || live.siteTitle || live.seller.shopName}</p>
          <p className="mt-1 break-words text-[15px] font-bold text-slate-900">{live.title}</p>
          {live.description && <p className="mt-2 whitespace-pre-wrap text-[13px] leading-relaxed text-gray-600">{live.description}</p>}
        </div>
      </div>
      <div>
        <h3 className="text-[13px] font-bold text-gray-800 mb-2 flex items-center gap-1.5">
          <ShoppingBag size={13} style={{ color: PRIMARY }} /> 셀러 정보
        </h3>
        <Link href={`/shop/${live.seller.slug}`} className="flex items-center gap-3 p-4 bg-gray-50 rounded-xl hover:bg-gray-100 transition-colors">
          <LiveSellerAvatar seller={live.seller} appear={live.appearSeller} className="w-12 h-12 shrink-0 border border-slate-200" />
          <div className="flex-1 min-w-0">
            <p className="text-[14px] font-bold text-gray-900">{live.seller.shopName}</p>
            {live.appearSeller && <p className="mt-1 truncate text-xs font-semibold text-blue-700">진행 {live.appearSeller.shopName}</p>}
            <p className="text-[11px] text-gray-400 mt-0.5">{live.seller.fanCount != null && <>전체 팬 {formatNum(live.seller.fanCount)}명 · </>}라이브 {live.seller._count.liveStreams}회</p>
          </div>
          <ChevronRight size={16} className="text-gray-300 flex-shrink-0" />
        </Link>
      </div>
      <div>
        <h3 className="text-[13px] font-bold text-gray-800 mb-2 flex items-center gap-1.5">
          <Eye size={13} style={{ color: PRIMARY }} /> 방송 통계
        </h3>
        <div className="grid grid-cols-3 gap-2">
          {[
            { label: "시청자", value: formatNum(live.viewerCount), color: PRIMARY },
            { label: "최고 시청", value: formatNum(live.peakViewerCount), color: "#111827" },
            { label: "좋아요", value: formatNum(live.likeCount), color: "#ff3e3e" },
          ].map((stat, i) => (
            <div key={i} className="text-center p-3 bg-gray-50 rounded-xl">
              <p className="text-[18px] font-bold" style={{ color: stat.color }}>{stat.value}</p>
              <p className="text-[11px] text-gray-400 mt-0.5">{stat.label}</p>
            </div>
          ))}
        </div>
      </div>
    </div>
  );

  // ── 공통 상품 목록 렌더 ───────────────────────────────────────
  const renderProducts = () => (
    <div>
      <div className="px-4 py-2.5 bg-brand-50/80 border-b border-brand-100 flex items-center justify-between">
        <span className="text-[12px] font-bold text-gray-600">
          상품 <span style={{ color: PRIMARY }}>{live.products.length}</span>개
        </span>
        <button className="text-[11px] font-medium flex items-center gap-0.5" style={{ color: PRIMARY }}>
          전체 보기 <ChevronRight size={12} />
        </button>
      </div>
      {live.products.map(lp => {
        const dp = lp.livePrice ? Math.round(((lp.product.basePrice - Number(lp.livePrice)) / lp.product.basePrice) * 100) : 0;
        const price = Number(lp.livePrice) || lp.product.basePrice;
        return (
          <button key={lp.id} onClick={() => handleBuyClick(lp.product.id)}
            className={`w-full text-left flex gap-3 px-4 py-3.5 border-b border-gray-50 cursor-pointer transition-all hover:bg-brand-50/40 ${lp.isActive ? "border-l-[3px] bg-brand-50/50" : "border-l-[3px] border-l-transparent"}`}
            style={lp.isActive ? { borderLeftColor: PRIMARY } : {}}>
            <div className="relative flex-shrink-0">
              {lp.product.thumbnail
                ? <img src={nameCardDisplaySrc(lp.product.thumbnail)} alt="" className="w-[72px] h-[72px] rounded-xl object-cover border border-gray-100" />
                : <div className="w-[72px] h-[72px] rounded-xl bg-gray-100 flex items-center justify-center border border-gray-100"><Package size={22} className="text-gray-300" /></div>
              }
              {lp.isActive && isLive && (
                <span className="absolute -top-1.5 -left-1.5 text-white text-[8px] font-bold px-1.5 py-0.5 rounded-md leading-none shadow-sm" style={{ backgroundColor: "#ff3b5c" }}>LIVE</span>
              )}
              <span className="absolute -top-1.5 -right-1.5 text-white text-[9px] font-bold min-w-[18px] h-[18px] px-1 rounded-full flex items-center justify-center leading-none shadow-sm" style={{ backgroundColor: PRIMARY }}>#{lp.sortOrder + 1}</span>
            </div>
            <div className="flex-1 min-w-0 flex flex-col justify-center">
              <p className="text-[13px] text-gray-700 line-clamp-2 leading-[1.45] font-medium">{lp.product.name}</p>
              <div className="flex items-baseline gap-1.5 mt-1.5">
                {dp > 0 && <span className="text-[15px] font-bold" style={{ color: "#ff3b5c" }}>{dp}%</span>}
                <span className="text-[15px] font-bold text-gray-900">{price.toLocaleString()}원</span>
              </div>
              {lp.livePrice && lp.product.basePrice !== Number(lp.livePrice) && (
                <span className="text-[11px] text-gray-300 line-through mt-0.5">{lp.product.basePrice.toLocaleString()}원</span>
              )}
              {lp.saleState && lp.saleState !== "ON" && (
                <span className="block text-[10px] font-bold mt-0.5 text-gray-500">{lp.saleState === "SOLD_OUT" ? "품절" : lp.saleState === "WAIT" ? "방송 시작 후 구매" : "판매 종료"}</span>
              )}
              {lp.upcomingLivePrice != null && (
                <span className="block text-[10px] font-bold mt-0.5" style={{ color: "#ff3b5c" }}>방송 중 특가 {lp.upcomingLivePrice.toLocaleString()}원 예정</span>
              )}
              <div className="flex items-center gap-2 mt-1.5">
                <span className="text-[10px] text-emerald-600 bg-emerald-50 px-1.5 py-0.5 rounded font-medium flex items-center gap-0.5"><Truck size={9} /> {shippingLabel(lp.product, Number(lp.livePrice ?? lp.product.basePrice))}</span>
              </div>
            </div>
            <div className="self-center flex-shrink-0">
              <div className="w-9 h-9 rounded-full flex items-center justify-center text-white shadow-md" style={{ backgroundColor: PRIMARY }}>
                <ShoppingCart size={14} />
              </div>
            </div>
          </button>
        );
      })}
      {live.products.length === 0 && (
        <div className="flex flex-col items-center justify-center py-16 text-gray-300">
          <Package size={36} className="mb-3" />
          <p className="text-[13px]">등록된 상품이 없습니다</p>
        </div>
      )}
    </div>
  );

  // ── 방송 화면 하단 상품 바 (PC · 모바일 공통) ─────────────────
  const ProductBar = ({ onCartClick, onBuyClick }: { onCartClick: () => void; onBuyClick: () => void }) => (
    currentProduct ? (
      <div className="bg-white px-3 py-2.5 flex items-center gap-2.5 border-t border-gray-100 shadow-[0_-4px_16px_rgba(0,0,0,0.18)]">
        <div className="flex-shrink-0">
          {currentProduct.product.thumbnail
            ? <img src={nameCardDisplaySrc(currentProduct.product.thumbnail)} alt="" className="w-11 h-11 rounded-lg object-cover border border-gray-100" />
            : <div className="w-11 h-11 rounded-lg bg-gray-100 flex items-center justify-center"><Package size={14} className="text-gray-300" /></div>
          }
        </div>
        <div className="flex-1 min-w-0">
          <p className="text-[11px] text-gray-600 truncate">{currentProduct.product.name}</p>
          <div className="flex items-baseline gap-1.5 mt-0.5">
            {discountPercent > 0 && <span className="text-[13px] font-bold" style={{ color: "#ff3b5c" }}>{discountPercent}%</span>}
            <span className="text-[13px] font-bold text-gray-900">{displayPrice.toLocaleString()}원</span>
          </div>
        </div>
        <div className="flex items-center gap-1.5 flex-shrink-0">
          {LIVE_CART_ENABLED && (
          <button onClick={onCartClick} disabled={cartLoading === currentProduct.product.id}
            className="w-9 h-9 rounded-lg flex items-center justify-center disabled:opacity-60 transition-colors shadow-sm"
            style={{ backgroundColor: HONEY_BG, color: PRIMARY }}>
            {cartLoading === currentProduct.product.id ? <Loader2 size={15} className="animate-spin" /> : <ShoppingCart size={15} />}
          </button>
          )}
          <button onClick={onBuyClick}
            className="px-3.5 py-2 text-white text-[11px] font-bold rounded-lg shadow-sm"
            style={{ backgroundColor: PRIMARY }}>
            구매하기
          </button>
        </div>
      </div>
    ) : null
  );

  // ── PC 전용 다크 렌더 함수 ────────────────────────────────────
  const renderProductsPC = () => (
    <div>
      <div className="px-4 py-2.5 bg-white/5 border-b border-white/10 flex items-center justify-between">
        <span className="text-[12px] font-bold text-white/50">
          상품 <span style={{ color: PRIMARY }}>{live.products.length}</span>개
        </span>
        <button className="text-[11px] font-medium flex items-center gap-0.5" style={{ color: PRIMARY }}>
          전체 보기 <ChevronRight size={12} />
        </button>
      </div>
      {live.products.map(lp => {
        const dp = lp.livePrice ? Math.round(((lp.product.basePrice - Number(lp.livePrice)) / lp.product.basePrice) * 100) : 0;
        const price = Number(lp.livePrice) || lp.product.basePrice;
        return (
          <button key={lp.id} onClick={() => handleBuyClick(lp.product.id)}
            className={`w-full text-left flex gap-3 px-4 py-3.5 border-b border-white/10 cursor-pointer transition-all hover:bg-white/5 ${lp.isActive ? "border-l-[3px]" : "border-l-[3px] border-l-transparent"}`}
            style={lp.isActive ? { borderLeftColor: PRIMARY } : {}}>
            <div className="relative flex-shrink-0">
              {lp.product.thumbnail
                ? <img src={nameCardDisplaySrc(lp.product.thumbnail)} alt="" className="w-[72px] h-[72px] rounded-xl object-cover border border-white/10" />
                : <div className="w-[72px] h-[72px] rounded-xl bg-white/10 flex items-center justify-center border border-white/10"><Package size={22} className="text-white/30" /></div>
              }
              {lp.isActive && isLive && (
                <span className="absolute -top-1.5 -left-1.5 text-white text-[8px] font-bold px-1.5 py-0.5 rounded-md leading-none shadow-sm" style={{ backgroundColor: "#ff3b5c" }}>LIVE</span>
              )}
              <span className="absolute -top-1.5 -right-1.5 text-white text-[9px] font-bold min-w-[18px] h-[18px] px-1 rounded-full flex items-center justify-center leading-none shadow-sm" style={{ backgroundColor: PRIMARY }}>#{lp.sortOrder + 1}</span>
            </div>
            <div className="flex-1 min-w-0 flex flex-col justify-center">
              <p className="text-[13px] text-white/80 line-clamp-2 leading-[1.45] font-medium">{lp.product.name}</p>
              <div className="flex items-baseline gap-1.5 mt-1.5">
                {dp > 0 && <span className="text-[15px] font-bold" style={{ color: "#ff3b5c" }}>{dp}%</span>}
                <span className="text-[15px] font-bold text-white">{price.toLocaleString()}원</span>
              </div>
              {lp.livePrice && lp.product.basePrice !== Number(lp.livePrice) && (
                <span className="text-[11px] text-white/30 line-through mt-0.5">{lp.product.basePrice.toLocaleString()}원</span>
              )}
              {lp.saleState && lp.saleState !== "ON" && (
                <span className="block text-[10px] font-bold mt-0.5 text-gray-500">{lp.saleState === "SOLD_OUT" ? "품절" : lp.saleState === "WAIT" ? "방송 시작 후 구매" : "판매 종료"}</span>
              )}
              {lp.upcomingLivePrice != null && (
                <span className="block text-[10px] font-bold mt-0.5" style={{ color: "#ff3b5c" }}>방송 중 특가 {lp.upcomingLivePrice.toLocaleString()}원 예정</span>
              )}
              <div className="flex items-center gap-2 mt-1.5">
                <span className="text-[10px] text-emerald-400 bg-emerald-900/30 px-1.5 py-0.5 rounded font-medium flex items-center gap-0.5"><Truck size={9} /> {shippingLabel(lp.product, Number(lp.livePrice ?? lp.product.basePrice))}</span>
              </div>
            </div>
            <div className="self-center flex-shrink-0">
              <div className="w-9 h-9 rounded-full flex items-center justify-center text-white shadow-md" style={{ backgroundColor: PRIMARY }}>
                <ShoppingCart size={14} />
              </div>
            </div>
          </button>
        );
      })}
      {live.products.length === 0 && (
        <div className="flex flex-col items-center justify-center py-16 text-white/20">
          <Package size={36} className="mb-3" />
          <p className="text-[13px]">등록된 상품이 없습니다</p>
        </div>
      )}
    </div>
  );

  const renderCouponsPC = () => (
    <div className="space-y-4">
      {live.coupons && live.coupons.length > 0 ? live.coupons.map(coupon => {
        const isSoldOut = coupon.maxCount !== null && coupon.issuedCount >= coupon.maxCount;
        const isClaimed = couponClaimed[coupon.id];
        return (
          <div key={coupon.id} className="relative overflow-hidden border-2 border-dashed rounded-2xl p-4"
            style={{ borderColor: isSoldOut ? "#ffffff15" : HONEY }}>
            <div className="absolute right-3 top-3 opacity-[0.07]"><Ticket size={52} style={{ color: HONEY }} /></div>
            <div className="mb-2">
              <span className="text-[26px] font-black" style={{ color: isSoldOut ? "#ffffff25" : PRIMARY }}>
                {coupon.discountValue.toLocaleString()}{coupon.discountType === "PERCENT" ? "%" : "원"}
              </span>
              <span className="text-sm text-white/40 ml-1.5">할인</span>
            </div>
            <div className="flex items-center gap-2 bg-white/10 rounded-xl px-3 py-2 mb-3">
              <code className="text-sm font-mono font-bold text-white/80 flex-1 tracking-wider">{coupon.code}</code>
              <button onClick={() => { navigator.clipboard.writeText(coupon.code); showToast("쿠폰 코드가 복사되었습니다."); }}
                className="flex items-center gap-1 text-[11px] font-semibold px-2.5 py-1 rounded-lg transition-colors"
                style={{ color: PRIMARY, backgroundColor: HONEY_BG }}>
                <Copy size={11} /> 복사
              </button>
            </div>
            <div className="space-y-0.5 mb-3">
              <p className="text-[11px] text-white/30">· 유효기간: 라이브 종료 후 {coupon.validDays}일</p>
              {coupon.minOrderAmount != null && coupon.minOrderAmount > 0 && (
                <p className="text-[11px] text-white/30">· 최소 주문금액: {coupon.minOrderAmount.toLocaleString()}원 이상</p>
              )}
              {coupon.maxCount != null && (
                <p className="text-[11px] text-white/30">
                  · 발급 현황: {coupon.issuedCount}/{coupon.maxCount}개
                  {isSoldOut && <span className="ml-1 text-red-400 font-medium">매진</span>}
                </p>
              )}
            </div>
            {isSoldOut && !isClaimed ? (
              <div className="w-full py-2.5 text-center text-sm font-bold text-white/25 bg-white/5 rounded-xl">매진</div>
            ) : isClaimed ? (
              <div className="w-full py-2.5 text-center text-sm font-bold flex items-center justify-center gap-1.5 rounded-xl"
                style={{ color: PRIMARY, backgroundColor: HONEY_BG }}>
                <CheckCircle size={15} /> 발급 완료
              </div>
            ) : (
              <button onClick={() => handleClaimCoupon(coupon.id)} disabled={couponClaimLoading === coupon.id}
                className="w-full py-2.5 text-sm font-bold text-white rounded-xl transition-opacity hover:opacity-90 disabled:opacity-60 flex items-center justify-center gap-1.5"
                style={{ backgroundColor: PRIMARY }}>
                {couponClaimLoading === coupon.id ? <Loader2 size={14} className="animate-spin" /> : <Ticket size={14} />}
                쿠폰 받기
              </button>
            )}
          </div>
        );
      }) : (
        <div className="py-12 text-center">
          <Ticket size={40} className="text-white/10 mx-auto mb-3" />
          <p className="text-[14px] font-bold text-white/30">쿠폰 없음</p>
          <p className="text-[12px] text-white/20 mt-1">현재 사용 가능한 쿠폰이 없습니다.</p>
        </div>
      )}
    </div>
  );

  const renderIntroPC = () => (
    <div className="space-y-5">
      <div>
        <h3 className="text-[13px] font-bold text-white/70 mb-2 flex items-center gap-1.5">
          <Info size={13} style={{ color: PRIMARY }} /> 라이브 소개
        </h3>
        <div className="bg-white/5 rounded-xl p-4">
          <p className="break-words text-xs font-semibold text-blue-200">{live.roomTitle || live.siteTitle || live.seller.shopName}</p>
          <p className="mt-1 break-words text-[15px] font-bold text-white">{live.title}</p>
          {live.description && <p className="mt-2 whitespace-pre-wrap text-[13px] leading-relaxed text-white/70">{live.description}</p>}
        </div>
      </div>
      <div>
        <h3 className="text-[13px] font-bold text-white/70 mb-2 flex items-center gap-1.5">
          <ShoppingBag size={13} style={{ color: PRIMARY }} /> 셀러 정보
        </h3>
        <Link href={`/shop/${live.seller.slug}`} className="flex items-center gap-3 p-4 bg-white/5 rounded-xl hover:bg-white/10 transition-colors">
          <LiveSellerAvatar seller={live.seller} appear={live.appearSeller} className="w-12 h-12 shrink-0 border border-slate-200" />
          <div className="flex-1 min-w-0">
            <p className="text-[14px] font-bold text-white/80">{live.seller.shopName}</p>
            {live.appearSeller && <p className="mt-1 truncate text-xs font-semibold text-blue-300">진행 {live.appearSeller.shopName}</p>}
            <p className="text-[11px] text-white/30 mt-0.5">{live.seller.fanCount != null && <>전체 팬 {formatNum(live.seller.fanCount)}명 · </>}라이브 {live.seller._count.liveStreams}회</p>
          </div>
          <ChevronRight size={16} className="text-white/20 flex-shrink-0" />
        </Link>
      </div>
      <div>
        <h3 className="text-[13px] font-bold text-white/70 mb-2 flex items-center gap-1.5">
          <Eye size={13} style={{ color: PRIMARY }} /> 방송 통계
        </h3>
        <div className="grid grid-cols-3 gap-2">
          {[
            { label: "시청자", value: formatNum(live.viewerCount), color: PRIMARY },
            { label: "최고 시청", value: formatNum(live.peakViewerCount), color: "#ffffff" },
            { label: "좋아요", value: formatNum(live.likeCount), color: "#ff3e3e" },
          ].map((stat, i) => (
            <div key={i} className="text-center p-3 bg-white/5 rounded-xl">
              <p className="text-[18px] font-bold" style={{ color: stat.color }}>{stat.value}</p>
              <p className="text-[11px] text-white/30 mt-0.5">{stat.label}</p>
            </div>
          ))}
        </div>
      </div>
    </div>
  );

  const renderBenefitsPC = () => (
    <div className="space-y-3">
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
            <p className="text-[11px] text-white/40 mt-0.5">{b.desc}</p>
          </div>
        </div>
      ))}
    </div>
  );

  // ╔═══════════════════════════════════════════════════════════════
  // ║  렌더
  // ╚═══════════════════════════════════════════════════════════════
  return (
    <>

      {measureDelay && isLive && (
        <DelayMonitor player={ivsPlayerRef} direct={!!ivsSrc} live={!livePaused && !isPaused && !timeshiftOn && playerReady} />
      )}
      {live.platform === "IVS" && !isEnded && <MallWatchNavigation currentCode={code} />}      {/* ── Toast ─────────────────────────────────────────────── */}
      <div role="status" aria-live="polite" aria-atomic="true"
        className="pointer-events-none fixed inset-x-0 mx-auto top-[calc(max(0.5rem,env(safe-area-inset-top))+6rem)] lg:top-20 z-[9999] w-fit max-w-[90vw]">
        {toast && (
          <div key={toast.id} className={`flex items-center gap-3 px-5 py-3 text-white text-[14px] font-semibold shadow-2xl animate-fade-in ${toast.cartName !== undefined ? "rounded-2xl bg-[#0050c8] ring-1 ring-white/35" : "rounded-full bg-gray-900 text-center"}`}>
            {toast.cartName !== undefined && <CheckCircle size={22} className="shrink-0" aria-hidden />}
            <div className="min-w-0">
              {toast.message}
              {toast.cartName && <span className="block max-w-[min(60vw,300px)] truncate text-xs font-medium text-blue-100">{toast.cartName}</span>}
            </div>
          </div>
        )}
      </div>

      {/* ════════════════════════════════════════════════════════
           PC LAYOUT  (lg+)  — Director's Suite 다크 테마
          ════════════════════════════════════════════════════════ */}
      {isDesktop !== false && (
        <div className="hidden lg:block">
          <PCDirectorSuiteComponent
            productControls={productControls}
            channel={live.seller}
            liveStream={live}
            products={live.products}
            coupons={live.coupons}
            youtubeUrl={isDesktop === null ? undefined : youtubeEmbedUrl ?? undefined}
            videoNode={isDesktop === true && videoPlayerNode ? videoPlayerNode : undefined}
            playbackReady={playerReady && !noSignal && !isScheduled && !!(youtubeEmbedUrl || videoPlayerNode)}
            noSignal={noSignal}
            onBack={() => router.back()}
            onOpenCart={openCart}
            onAddToCart={LIVE_CART_ENABLED ? handleAddToCart : undefined}
            onBuyClick={handleBuyClick}
            onClaimCoupon={handleClaimCoupon}
            onShare={() => setShowSharePopup(true)}
            onOpenNotices={openNotices}
            onFollowToggle={handleFollowToggle}
            onLike={handleLike}
            onChatSend={handleSendChat}
            onMuteToggle={handleMuteToggle}
            onPauseToggle={handlePauseToggle}
            onRewindToggle={handleRewindToggle}
            rewinding={timeshiftOn}
            onSystemPip={handleSystemPip}
            cartCount={cartCount}
            cartLoading={cartLoading}
            couponClaimed={couponClaimed}
            couponClaimLoading={couponClaimLoading}
            chatMessages={displayChatMessages}
            liked={liked}
            likeAnim={EMPTY_LIKES}
            followed={followed}
            subscribeSlot={live.seller?.id ? <PickSellerButton sellerId={live.seller.id} sellerName={live.seller.shopName} variant="subscribe-chip" className="!px-2.5 !py-1 !text-[10px] !shadow-none" /> : null}
            muted={muted}
            isPaused={isPaused}
            iframeRef={pcIframeRef}
            chatState={live.chatState}
            isHost={isHost}
            stageOverlay={stageOverlay}
            videoDelay={videoDelay}
          />
        </div>
      )}

      {/* ════════════════════════════════════════════════════════
           MOBILE LAYOUT  (< lg)
          ════════════════════════════════════════════════════════ */}
      {isDesktop !== true && (
        <div className={`lg:hidden${isPip ? " hidden" : ""}`}>
          <MobileImmersiveComponent
            productControls={productControls}
            channel={live.seller}
            liveStream={live}
            products={live.products}
            coupons={live.coupons}
            youtubeUrl={isDesktop === null ? undefined : youtubeEmbedUrl ?? undefined}
            videoNode={isDesktop === false && videoPlayerNode ? videoPlayerNode : undefined}
            playbackReady={playerReady && !noSignal && !isScheduled && !!(youtubeEmbedUrl || videoPlayerNode)}
            noSignal={noSignal}
            onBack={() => router.back()}
            onOpenCart={openCart}
            onAddToCart={LIVE_CART_ENABLED ? handleAddToCart : undefined}
            onBuyClick={(id) => openBuySheet(id)}
            onShare={() => setShowSharePopup(true)}
            onFollowToggle={handleFollowToggle}
            onLike={handleLike}
            onChatSend={handleSendChat}
            onMuteToggle={handleMuteToggle}
            onPauseToggle={handlePauseToggle}
            onRewindToggle={handleRewindToggle}
            rewinding={timeshiftOn}
            onSystemPip={handleSystemPip}
            isPaused={isPaused}
            onOpenMobilePurchase={() => setShowMobilePurchase(true)}
            onOpenMobileInfoSheet={(type) => setMobileInfoSheet(type)}
            onOpenMyPage={() => setShowMyPage(true)}
            onPipToggle={youtubeEmbedUrl ? openPip : undefined}
            cartCount={cartCount}
            cartLoading={cartLoading}
            chatMessages={displayChatMessages}
            liked={liked}
            likeAnim={EMPTY_LIKES}
            followed={followed}
            subscribeSlot={live.seller?.id ? <PickSellerButton sellerId={live.seller.id} sellerName={live.seller.shopName} variant="subscribe-chip" className="!px-2.5 !py-1 !text-[10px] !shadow-none" /> : null}
            muted={muted}
            iframeRef={mobileIframeRef}
            chatState={live.chatState}
            isHost={isHost}
            stageOverlay={stageOverlay}
            videoDelay={videoDelay}
          />
        </div>
      )}

      {/* ════════════════════════════════════════════════════════
           PiP 미니 플레이어 (모바일 전용)
          ════════════════════════════════════════════════════════ */}
      {isPip && youtubeEmbedUrl && isDesktop !== true && (
        <div
          className="fixed z-[9999] lg:hidden"
          style={{
            bottom: "calc(1rem + env(safe-area-inset-bottom, 0px))",
            right: "1rem",
            width: "200px",
            borderRadius: "12px",
            overflow: "hidden",
            boxShadow: "0 8px 32px rgba(0,0,0,0.55)",
            background: "#000",
          }}
        >
          {/* 미니 플레이어 비디오 영역 (16:9) */}
          <div style={{ position: "relative", paddingTop: "56.25%" }}>
            <iframe
              ref={pipIframeRef}
              src={youtubeEmbedUrl}
              style={{ position: "absolute", inset: 0, width: "100%", height: "100%", border: "none" }}
              allow="accelerometer; autoplay; clipboard-write; encrypted-media; gyroscope; picture-in-picture"
              title={live.title}
            />
          </div>
          {/* 하단 컨트롤 바 */}
          <div
            style={{
              display: "flex",
              alignItems: "center",
              justifyContent: "space-between",
              padding: "6px 8px",
              background: "rgba(0,0,0,0.85)",
              gap: "6px",
            }}
          >
            <p
              style={{
                color: "#fff",
                fontSize: "11px",
                fontWeight: 600,
                flex: 1,
                overflow: "hidden",
                textOverflow: "ellipsis",
                whiteSpace: "nowrap",
              }}
            >
              {live.seller?.shopName ?? "라이브"}
            </p>
            <button
              onClick={closePip}
              aria-label="전체화면으로 돌아가기"
              style={{
                background: "rgba(255,255,255,0.15)",
                border: "none",
                borderRadius: "6px",
                padding: "4px",
                color: "#fff",
                cursor: "pointer",
                display: "flex",
                alignItems: "center",
                justifyContent: "center",
                flexShrink: 0,
              }}
            >
              <Maximize2 size={14} />
            </button>
            <button
              onClick={() => { setIsPip(false); router.back(); }}
              aria-label="방송 나가기"
              style={{
                background: "rgba(255,255,255,0.15)",
                border: "none",
                borderRadius: "6px",
                padding: "4px",
                color: "#fff",
                cursor: "pointer",
                display: "flex",
                alignItems: "center",
                justifyContent: "center",
                flexShrink: 0,
              }}
            >
              <X size={14} />
            </button>
          </div>
        </div>
      )}

      {/* ════════════════════════════════════════════════════════
           모달 / 팝업
          ════════════════════════════════════════════════════════ */}

      {/* 모바일 상품 목록 바텀시트 */}
      {showMobilePurchase && (
        <div className="lg:hidden fixed inset-0 z-[70]">
          <div className="absolute inset-0 bg-black/50" onClick={() => setShowMobilePurchase(false)} />
          <div className="fixed bottom-0 left-0 right-0 bg-white rounded-t-2xl max-h-[75vh] flex flex-col">
            <div className="flex justify-center py-2"><div className="w-9 h-1 bg-gray-200 rounded-full" /></div>
            <div className="px-4 pb-2 flex items-center justify-between">
              <span className="text-[14px] font-bold text-gray-900">
                라이브 상품 <span style={{ color: PRIMARY }}>{live.products.length}</span>
              </span>
              <button onClick={() => setShowMobilePurchase(false)}><X size={20} className="text-gray-400" /></button>
            </div>
            <div className="overflow-y-auto flex-1 border-t border-gray-100">
              {live.products.map(lp => {
                const dp = lp.livePrice ? Math.round(((lp.product.basePrice - Number(lp.livePrice)) / lp.product.basePrice) * 100) : 0;
                const price = Number(lp.livePrice) || lp.product.basePrice;
                const unavailable = liveSaleLabel(lp.saleState);
                const buy = () => {
                  if (unavailable) return;
                  setShowMobilePurchase(false);
                  openBuySheet(lp.product.id);
                };
                return (
                  <div key={lp.id} className="flex items-center gap-3 border-b border-gray-100 px-4 py-3">
                    <div role="button" tabIndex={unavailable ? -1 : 0} aria-disabled={!!unavailable} onClick={buy}
                      onKeyDown={e => { if (e.key === "Enter" || e.key === " ") { e.preventDefault(); buy(); } }}
                      className={`flex min-w-0 flex-1 items-center gap-3 rounded-lg text-left ${unavailable ? "cursor-default" : "cursor-pointer hover:bg-gray-50"}`}>
                      <div className="relative flex-shrink-0">
                        {lp.product.thumbnail
                          ? <img src={nameCardDisplaySrc(lp.product.thumbnail)} alt="" className="w-16 h-16 rounded-lg object-cover border border-gray-100" />
                          : <div className="w-16 h-16 rounded-lg bg-gray-100 flex items-center justify-center"><Package size={20} className="text-gray-300" /></div>
                        }
                        <span className="absolute -top-1 -left-1 text-white text-[9px] font-bold min-w-[18px] h-[18px] px-1 rounded-full flex items-center justify-center leading-none shadow-sm" style={{ backgroundColor: PRIMARY }}>#{lp.sortOrder + 1}</span>
                      </div>
                      <div className="flex-1 min-w-0">
                        <p className="text-[13px] text-gray-600 line-clamp-2 leading-[1.4]">{lp.product.name}</p>
                        <div className="flex flex-wrap items-baseline gap-x-1.5 mt-1.5">
                          {dp > 0 && <span className="text-[14px] font-bold" style={{ color: "#ff3b5c" }}>{dp}%</span>}
                          <span className="text-[14px] font-bold text-gray-900">{price.toLocaleString()}원</span>
                        </div>
                        {lp.livePrice && lp.product.basePrice !== Number(lp.livePrice) && (
                          <span className="text-[11px] text-gray-500 line-through">{lp.product.basePrice.toLocaleString()}원</span>
                        )}
                        {unavailable && <span className="mt-1 block text-xs font-bold text-rose-700">{unavailable}</span>}
                        {lp.upcomingLivePrice != null && (
                          <span className="block text-[10px] font-bold mt-0.5" style={{ color: "#ff3b5c" }}>방송 중 특가 {lp.upcomingLivePrice.toLocaleString()}원 예정</span>
                        )}
                        <span className="mt-0.5 block text-[11px] text-gray-600">{shippingLabel(lp.product, price)}</span>
                      </div>
                    </div>
                    <LiveProductActions list productId={lp.product.id} saleState={lp.saleState} cartLoading={cartLoading}
                      onAddToCart={LIVE_CART_ENABLED ? handleAddToCart : undefined} onBuyClick={buy} />
                  </div>
                );
              })}
            </div>
          </div>
        </div>
      )}

      {/* 모바일 정보 바텀시트 (쿠폰/소개/혜택) */}
      {mobileInfoSheet && (
        <div className="lg:hidden fixed inset-0 z-[75]">
          <div className="absolute inset-0 bg-black/50" onClick={() => setMobileInfoSheet(null)} />
          <div className="fixed bottom-0 left-0 right-0 bg-white rounded-t-2xl max-h-[78vh] flex flex-col"
            style={{ borderTop: `4px solid ${HONEY}` }}>
            <div className="flex justify-center py-2.5"><div className="w-9 h-1 bg-brand-100 rounded-full" /></div>
            <div className="px-4 pb-2.5 flex items-center justify-between border-b border-brand-50">
              <span className="text-[14px] font-bold text-gray-900 flex items-center gap-1.5">
                {mobileInfoSheet === "coupon"   && <><Ticket size={15} style={{ color: PRIMARY }} /> 쿠폰</>}
                {mobileInfoSheet === "intro"    && <><Info size={15} style={{ color: PRIMARY }} /> 라이브 소개</>}
                {mobileInfoSheet === "benefits" && <><Gift size={15} style={{ color: PRIMARY }} /> 혜택</>}
              </span>
              <button onClick={() => setMobileInfoSheet(null)} className="w-8 h-8 rounded-full bg-brand-50 flex items-center justify-center">
                <X size={16} className="text-brand-500" />
              </button>
            </div>
            <div className="overflow-y-auto flex-1 p-4">
              {mobileInfoSheet === "coupon"   && renderCoupons()}
              {mobileInfoSheet === "intro"    && renderIntro()}
              {mobileInfoSheet === "benefits" && renderBenefits()}
            </div>
          </div>
        </div>
      )}

      {/* 공지사항 바텀시트 */}
      {showNotices && (
        <BottomSheet title="공지사항" onClose={() => setShowNotices(false)}>
          {noticesLoading ? (
            <div className="py-12 flex flex-col items-center gap-2">
              <Loader2 size={22} className="animate-spin" style={{ color: HONEY }} />
              <p className="text-[12px] text-gray-300">불러오는 중...</p>
            </div>
          ) : !notices || notices.length === 0 ? (
            <div className="py-10 text-center">
              <Bell size={36} className="text-gray-200 mx-auto mb-3" />
              <p className="text-[13px] font-bold text-gray-400">등록된 공지사항이 없어요</p>
            </div>
          ) : (
            <div className="space-y-3">
              {notices.map(n => (
                <div key={n.id} className="p-3.5 rounded-xl border border-brand-100 bg-brand-50/40">
                  <div className="flex items-center gap-1.5 mb-1">
                    {n.isPinned && (
                      <span className="flex items-center gap-0.5 text-[9px] font-bold px-1.5 py-0.5 rounded-full"
                        style={{ backgroundColor: HONEY, color: "#fff" }}>
                        <Pin size={9} /> 고정
                      </span>
                    )}
                    <p className="text-[13px] font-bold flex-1 min-w-0 truncate text-gray-800">{n.title}</p>
                  </div>
                  <p className="text-[12px] text-gray-500 whitespace-pre-wrap leading-relaxed">{n.content}</p>
                  <p className="text-[10px] text-gray-300 mt-2">{new Date(n.createdAt).toLocaleDateString("ko-KR")}</p>
                </div>
              ))}
            </div>
          )}
        </BottomSheet>
      )}

      {/* 장바구니 — 휴대폰은 아래에서 올라오는 시트(2026-12-20, 방송이 위에 계속 보인다), PC는 오른쪽 패널 */}
      {cart && (
        <div className="fixed inset-0 z-[80] flex items-end lg:items-stretch lg:justify-end">
          <div className="absolute inset-0 bg-black/40" onClick={() => setShowCart(false)} />
          <div data-testid="live-cart-sheet" role="dialog" aria-label="장바구니"
            className="relative w-full h-[72vh] rounded-t-2xl overflow-hidden bg-white flex flex-col shadow-2xl animate-[klb-sheet-up_.22s_ease-out] lg:h-full lg:max-w-[360px] lg:rounded-none lg:animate-none">
            <div className="flex justify-center pt-2 flex-shrink-0 lg:hidden">
              <div className="w-9 h-1 bg-gray-200 rounded-full" />
            </div>
            <div className="flex items-center justify-between px-5 py-3 lg:py-4 border-b border-gray-100 flex-shrink-0">
              <div className="flex items-center gap-2">
                <ShoppingCart size={17} className="text-gray-700" />
                <span className="text-[15px] font-bold text-gray-900">장바구니</span>
                {cartCount > 0 && (
                  <span className="text-[12px] font-bold px-2 py-0.5 rounded-full text-white" style={{ backgroundColor: PRIMARY }}>{cartCount}</span>
                )}
              </div>
              <button aria-label="장바구니 닫기" onClick={() => setShowCart(false)} className="w-8 h-8 rounded-full bg-gray-100 hover:bg-gray-200 flex items-center justify-center">
                <X size={16} className="text-gray-500" />
              </button>
            </div>
            <div className="flex-1 overflow-y-auto">
              {cartFetching ? (
                <div className="flex items-center justify-center h-32">
                  <Loader2 size={22} className="animate-spin text-gray-300" />
                </div>
              ) : cartItems.length === 0 ? (
                <div className="flex flex-col items-center justify-center h-full py-16 text-gray-300">
                  <ShoppingCart size={40} className="mb-3" />
                  <p className="text-[14px]">장바구니가 비어있습니다</p>
                </div>
              ) : (
                <div className="divide-y divide-gray-100">
                  {cart.rows.map(({ item, amount, excluded, atLimit }) => (
                    <div key={item.id} className={`flex items-start gap-3 px-4 py-3.5 ${excluded ? "bg-slate-50" : ""}`}>
                      <div className="flex-shrink-0 w-[60px] h-[60px] rounded-lg overflow-hidden bg-gray-100 border border-gray-100">
                        {item.product.thumbnail
                          ? <img src={nameCardDisplaySrc(item.product.thumbnail)} alt="" className="w-full h-full object-cover" />
                          : <div className="w-full h-full flex items-center justify-center"><Package size={18} className="text-gray-300" /></div>
                        }
                      </div>
                      <div className="flex-1 min-w-0">
                        <p className="text-[13px] text-gray-700 line-clamp-2 leading-snug font-medium">{item.product.name}</p>
                        {item.variant && <p className="mt-0.5 text-xs text-gray-600">{item.variant.name}</p>}
                        <p className="text-xs text-gray-600">남은 수량 {item.variant?.stock ?? item.product.stock}개</p>
                        {excluded && item.variant && <a className="inline-block py-2 text-xs underline" href="/cart">장바구니에서 옵션 다시 선택</a>}
                        <p className={`mt-1 text-sm font-bold ${excluded ? "text-slate-500" : "text-gray-900"}`}>
                          {amount.toLocaleString("ko-KR")}원
                        </p>
                        {excluded && <p className="mt-1 text-xs font-semibold text-slate-600">{excluded} · 이번 주문 제외</p>}
                        <div className="flex items-center gap-1.5 mt-1.5">
                          <button onClick={() => handleCartQtyChange(item.id, Math.min(item.quantity - 1,item.variant?.stock ?? item.product.stock))}
                            aria-label={`${item.product.name} 수량 줄이기`}
                            disabled={item.quantity <= 1 || (item.variant?.stock ?? item.product.stock)<1 || !!cartItemLoading}
                            className="w-8 h-8 rounded-full border border-gray-200 flex items-center justify-center text-gray-600 hover:bg-gray-100 disabled:opacity-40">
                            <Minus size={11} />
                          </button>
                          <span className="text-[13px] font-bold text-gray-800 min-w-[20px] text-center">
                            {cartItemLoading === item.id ? <Loader2 size={11} className="animate-spin mx-auto" /> : item.quantity}
                          </span>
                          <button onClick={() => handleCartQtyChange(item.id, item.quantity + 1)}
                            aria-label={`${item.product.name} 수량 늘리기`}
                            disabled={atLimit || !!cartItemLoading}
                            className="w-8 h-8 rounded-full border border-gray-200 flex items-center justify-center text-gray-600 hover:bg-gray-100 disabled:opacity-40">
                            <Plus size={11} />
                          </button>
                          <button onClick={() => handleCartDelete(item.id)}
                            aria-label={`${item.product.name} 장바구니에서 삭제`}
                            disabled={!!cartItemLoading}
                            className="ml-auto w-8 h-8 rounded-full flex items-center justify-center text-gray-500 hover:text-red-600 hover:bg-red-50 disabled:opacity-40">
                            <X size={16} />
                          </button>
                        </div>
                      </div>
                    </div>
                  ))}
                </div>
              )}
            </div>
            {!cartFetching && cartItems.length > 0 && (
              <div className="border-t border-gray-100 px-4 py-4 flex-shrink-0">
                {cart.quantity > 0 ? (
                  <>
                    <div className="mb-3 flex flex-wrap items-center justify-between gap-1" aria-live="polite">
                      <span className="text-[13px] font-medium text-gray-700">주문 상품금액 <span className="text-xs text-gray-500">(배송비 별도)</span></span>
                      <strong data-testid="live-cart-subtotal" className="text-lg text-gray-900">{cart.subtotal.toLocaleString("ko-KR")}원</strong>
                    </div>
                    {cart.ids.length > CART_CHECKOUT_LIMIT ? (
                      <p role="alert" className="text-sm text-rose-700">전체 장바구니에서 상품을 {CART_CHECKOUT_LIMIT}줄 이하로 나누어 주문해 주세요.</p>
                    ) : (
                      <button type="button" data-testid="live-cart-checkout" disabled={!!cartItemLoading}
                        onClick={() => { setShowCart(false); setCartCheckoutUrl(`/checkout?cart=${encodeURIComponent(cart.ids.join(","))}&embedded=true`); }}
                        className="w-full h-12 rounded-xl flex items-center justify-center text-white font-bold text-[14px] transition-opacity hover:opacity-90 gap-2 disabled:opacity-50"
                        style={{ backgroundColor: PRIMARY }}>
                        <ShoppingCart size={16} /> 이 방송 상품 {cart.quantity}개 주문하기
                      </button>
                    )}
                  </>
                ) : (
                  <p role="status" className="text-center text-sm font-semibold text-slate-700">이 방송에서 주문할 수 있는 상품이 없어요.</p>
                )}
                <p className="mt-2 text-center text-xs text-gray-600">
                  {cart.ids.length < cart.rows.length ? "이번 주문에서 제외한 상품은 장바구니에 남아요." : "방송은 그대로 계속 볼 수 있어요"}
                </p>
              </div>
            )}
          </div>
        </div>
      )}

      {/* 공유 팝업 */}
      {showSharePopup && (
        <div className="fixed inset-0 z-[80] flex items-center justify-center p-4">
          <div className="absolute inset-0 bg-black/40 backdrop-blur-sm" onClick={() => setShowSharePopup(false)} />
          <div className="relative bg-white w-[320px] rounded-2xl shadow-2xl overflow-hidden">
            <div className="h-1" style={{ backgroundColor: HONEY }} />
            <div className="p-5 text-center">
              <div className="w-14 h-14 mx-auto mb-3 rounded-full flex items-center justify-center" style={{ backgroundColor: HONEY_BG }}>
                <Share2 size={24} style={{ color: PRIMARY }} />
              </div>
              <h3 className="text-[15px] font-bold text-gray-900 mb-1">공유하기</h3>
              <p className="text-[12px] text-gray-400">라이브 링크를 공유하세요</p>
            </div>
            <div className="px-5 pb-2">
              <div className="bg-gray-50 rounded-xl p-3 flex items-center gap-2">
                <span className="flex-1 text-[11px] text-gray-500 truncate">
                  {shareUrl}
                </span>
                <button onClick={handleCopyUrl}
                  className="flex-shrink-0 px-3 py-1.5 text-white text-[11px] font-bold rounded-lg flex items-center gap-1"
                  style={{ backgroundColor: "#e8f1ff", color: "#0050C8", boxShadow: "inset 0 0 0 1px #c9dcfb" }}>
                  <Copy size={12} /> 복사
                </button>
              </div>
            </div>
            <div className="p-5 pt-3 space-y-2">
              {typeof navigator !== "undefined" && typeof navigator.share === "function" && (
                <button onClick={handleNativeShare}
                  className="w-full py-3 text-sm font-bold rounded-xl bg-[#e8f1ff] text-[#0050c8] ring-1 ring-inset ring-[#c9dcfb] hover:bg-[#d9e8ff] transition-colors flex items-center justify-center gap-2">
                  <Share2 size={15} /> 다른 앱으로 공유
                </button>
              )}
              <button onClick={() => setShowSharePopup(false)}
                className="w-full py-3 bg-gray-100 text-gray-600 text-sm font-medium rounded-xl hover:bg-gray-200 transition-colors">
                닫기
              </button>
            </div>
          </div>
        </div>
      )}

      {/* 장바구니 주문 창(2026-12-20) — 구매 창과 같은 모양, 방송은 뒤에서 계속 나온다 */}
      {cartCheckoutUrl && (
        <div className="fixed inset-0 z-[75] lg:z-[86]">
          <div className="absolute inset-0 bg-black/50" onClick={() => { setCartCheckoutUrl(null); void fetchCart(); }} />
          <div className="fixed bottom-0 left-0 right-0 bg-white rounded-t-2xl h-[75vh] flex flex-col lg:left-1/2 lg:right-auto lg:bottom-auto lg:top-1/2 lg:-translate-x-1/2 lg:-translate-y-1/2 lg:w-[480px] lg:h-[88vh] lg:rounded-2xl lg:overflow-hidden lg:shadow-2xl">
            <div className="flex justify-center pt-2 pb-1 flex-shrink-0 lg:hidden">
              <div className="w-9 h-1 bg-gray-200 rounded-full" />
            </div>
            <div className="px-4 pb-2 lg:pt-3 flex items-center gap-2 flex-shrink-0">
              <p className="flex-1 text-[13px] font-bold text-gray-900 truncate pr-2">장바구니 주문</p>
              <button onClick={() => { setCartCheckoutUrl(null); void fetchCart(); }} aria-label="닫기" className="w-8 h-8 rounded-full bg-gray-100 flex items-center justify-center flex-shrink-0 text-gray-500">
                <X size={18} />
              </button>
            </div>
            <div className="flex-1 min-h-0 border-t border-gray-100">
              <iframe src={cartCheckoutUrl} data-testid="live-cart-checkout-frame" className="w-full h-full border-0" title="장바구니 주문" />
            </div>
          </div>
        </div>
      )}

      {/* 상품 구매 바텀시트 */}
      {selectedLp && (
        <div className="fixed inset-0 z-[75] lg:z-[86]">
          <div className="absolute inset-0 bg-black/50" onClick={() => setSelectedProductId(null)} />
          <div className="fixed bottom-0 left-0 right-0 bg-white rounded-t-2xl h-[75vh] flex flex-col lg:left-1/2 lg:right-auto lg:bottom-auto lg:top-1/2 lg:-translate-x-1/2 lg:-translate-y-1/2 lg:w-[480px] lg:h-[88vh] lg:rounded-2xl lg:overflow-hidden lg:shadow-2xl">
            <div className="flex justify-center pt-2 pb-1 flex-shrink-0 lg:hidden">
              <div className="w-9 h-1 bg-gray-200 rounded-full" />
            </div>
            <div className="px-4 pb-2 lg:pt-3 flex items-center gap-2 flex-shrink-0">
              <p className="flex-1 text-[13px] font-bold text-gray-900 truncate pr-2">{selectedLp.product.name}</p>
              <button onClick={() => setSelectedProductId(null)} className="w-8 h-8 rounded-full bg-gray-100 flex items-center justify-center flex-shrink-0 text-gray-500">
                <X size={18} />
              </button>
            </div>
            <div className="flex-1 min-h-0 border-t border-gray-100">
              <iframe src={`/products/${selectedLp.product.id}?from=live&sellerId=${live.seller.id}&embedded=true${buySheetLiveId ? `&live=${buySheetLiveId}` : ""}${buySheetQty > 1 ? `&qty=${buySheetQty}` : ""}`}
                ref={purchaseFrame} className="w-full h-full border-0" title="상품 상세" />
            </div>
          </div>
        </div>
      )}

      {/* PC 상품 팝업 모달 */}
      {pcSelectedLp && (
        <div className="hidden lg:flex fixed inset-0 z-[85] items-center justify-center">
          <div className="absolute inset-0 bg-black/80" onClick={() => setPcSelectedProductId(null)} />
          <div className="relative z-10 bg-[#0E0F15] rounded-2xl border border-white/10 overflow-hidden shadow-2xl max-w-2xl w-full" style={{ maxHeight: "85vh" }}>
            {/* 헤더 — 상품 이름은 본문에 한 번만 보여 준다(2026-12-16) */}
            <div className="flex items-center justify-between px-5 py-4 border-b border-white/[0.07] flex-shrink-0">
              <p className="text-white font-bold text-[15px]">상품 구매</p>
              <button
                onClick={() => setPcSelectedProductId(null)}
                aria-label="닫기"
                className="w-8 h-8 rounded-full bg-white/10 flex items-center justify-center text-white/60 hover:text-white flex-shrink-0 transition-colors"
              >
                <X size={16} />
              </button>
            </div>
            {/* 콘텐츠 */}
            <div className="overflow-y-auto" style={{ maxHeight: "calc(85vh - 64px)" }}>
              <div className="flex gap-6 p-6">
                {/* 좌: 상품 이미지 — 투명 PNG 가시성 확보를 위해 밝은 배경 (상품 목록 썸네일과 동일) */}
                <div className="flex-shrink-0 w-72 h-72 rounded-xl bg-gray-100 border border-white/10 overflow-hidden flex items-center justify-center">
                  {pcSelectedLp.product.thumbnail
                    ? <img
                        src={nameCardDisplaySrc(pcSelectedLp.product.thumbnail)}
                        alt=""
                        className="w-full h-full object-cover"
                        onError={e => { (e.currentTarget as HTMLImageElement).style.display = "none"; }}
                      />
                    : <Package size={48} className="text-white/20" />
                  }
                </div>
                {/* 우: 상품 정보 + 아래쪽 수량·예상 금액·버튼 */}
                <div className="flex-1 min-w-0 flex flex-col">
                  <p className="text-white text-[18px] font-bold leading-snug line-clamp-2 break-keep [overflow-wrap:anywhere]">{pcSelectedLp.product.name}</p>
                  {(() => {
                    const base = pcSelectedLp.product.basePrice;
                    const price = Number(pcSelectedLp.livePrice) || base;
                    const off = price < base ? Math.round(((base - price) / base) * 100) : 0;
                    return (
                      <div className="mt-3 flex items-baseline gap-2 whitespace-nowrap overflow-hidden">
                        {off > 0 && <span className="text-red-400 text-[18px] font-bold">{off}%</span>}
                        <span className="text-[22px] font-bold text-brand-400">{price.toLocaleString()}원</span>
                        {off > 0 && <span className="text-white/35 text-[13px] line-through">{base.toLocaleString()}원</span>}
                      </div>
                    );
                  })()}
                  <div className="mt-2 flex items-center gap-1.5">
                    <span className="text-[11px] text-emerald-400 bg-emerald-900/30 px-2 py-1 rounded font-medium flex items-center gap-1">
                      <Truck size={10} /> {shippingLabel(pcSelectedLp.product, pcSubtotal)}
                    </span>
                  </div>
                  {pcSelectedLp.product.description && (
                    <p className="mt-3 text-white/50 text-[13px] leading-relaxed line-clamp-3">{pcSelectedLp.product.description}</p>
                  )}
                  <div className="mt-auto pt-5 space-y-3">
                    {/* 수량 */}
                    <div className="flex items-center justify-between">
                      <span className="text-white/60 text-[13px]">수량 {pcInventory && (pcSelectedLp.product.hasVariants ? "· 옵션별 최대 " : "· 남은 수량 ")+pcLimit+"개"}</span>
                      <div className="flex items-center gap-1 bg-white/10 rounded-xl p-1">
                        <button
                          onClick={() => setPcPurchaseQty(q => Math.max(1, q - 1))}
                          aria-label="수량 줄이기"
                          disabled={pcPurchaseQty <= 1}
                          className="w-10 h-10 rounded-lg flex items-center justify-center text-white/70 hover:text-white hover:bg-white/10 disabled:opacity-30"
                        ><Minus size={16} /></button>
                        <span className="text-white font-bold text-[16px] min-w-[36px] text-center">{pcPurchaseQty}</span>
                        <button
                          onClick={() => setPcPurchaseQty(q => Math.min(99, q + 1))}
                          aria-label="수량 늘리기"
                          disabled={pcPurchaseQty >= Math.min(99,pcLimit)}
                          className="w-10 h-10 rounded-lg flex items-center justify-center text-white/70 hover:text-white hover:bg-white/10 disabled:opacity-30"
                        ><Plus size={16} /></button>
                      </div>
                    </div>
                    {/* 예상 금액 */}
                    <div className="flex items-center justify-between gap-3 px-3 py-2.5 bg-white/5 rounded-xl">
                      <span className="text-white/50 text-[13px] whitespace-nowrap">배송비 포함 예상 금액</span>
                      <span className="text-brand-400 text-[18px] font-bold whitespace-nowrap">
                        {(pcSubtotal + computeProductShipping(pcSelectedLp.product, pcSubtotal)).toLocaleString()}원
                      </span>
                    </div>
                    {/* 버튼 — 같은 높이(48px), 줄바꿈 없음 */}
                    {pcUnavailable && <p role="status" className="text-sm font-bold text-rose-200">{pcUnavailable}</p>}
                    <div className="flex gap-2.5">
                      {LIVE_CART_ENABLED && (
                      <button
                        onClick={() => { handleAddToCart(pcSelectedLp.product.id, pcPurchaseQty); }}
                        disabled={!!cartLoading || !!pcUnavailable}
                        className="flex-1 h-12 px-4 rounded-xl border border-brand-400 text-brand-400 font-bold text-[14px] whitespace-nowrap hover:bg-brand-400/10 transition-colors flex items-center justify-center gap-2 disabled:opacity-60"
                      >
                        {cartLoading === pcSelectedLp.product.id ? <Loader2 size={15} className="animate-spin" /> : <ShoppingCart size={16} />}
                        장바구니
                      </button>
                      )}
                      <button
                        onClick={() => handlePcBuyNow(pcSelectedLp.product.id)}
                        disabled={!!pcUnavailable}
                        className="flex-1 h-12 px-4 rounded-xl text-white font-bold text-[14px] whitespace-nowrap hover:opacity-90 transition-opacity flex items-center justify-center disabled:opacity-50"
                        style={{ backgroundColor: PRIMARY }}
                      >
                        바로 구매
                      </button>
                    </div>
                  </div>
                </div>
              </div>
            </div>
          </div>
        </div>
      )}

      {/* 외부 링크 이동 확인 팝업 */}
      {externalConfirmUrl && (
        <div className="fixed inset-0 z-[10100] flex items-center justify-center p-4">
          <div className="absolute inset-0 bg-black/50 backdrop-blur-[2px]" onClick={() => setExternalConfirmUrl(null)} />
          <div className="relative w-full max-w-[320px] bg-white rounded-2xl shadow-2xl overflow-hidden border-2 border-brand-200">
            <div className="h-1 bg-gradient-to-r from-brand-300 via-brand-400 to-brand-400" />
            <div className="px-6 pt-6 pb-2 text-center">
              <div className="w-14 h-14 mx-auto mb-4 rounded-2xl bg-brand-50 flex items-center justify-center">
                <ExternalLink size={26} className="text-brand-500" />
              </div>
              <h3 className="text-[15px] font-bold text-brand-700 mb-2">외부 링크 이동 확인</h3>
              <p className="text-[13px] text-gray-500 leading-relaxed">
                외부 플랫폼으로 이동합니다.<br />
                아래 링크를 확인 후 이동해주세요.
              </p>
              <div className="mt-3 mb-2 px-3 py-2 bg-brand-50 border border-brand-100 rounded-xl">
                <p className="text-[11px] font-mono text-brand-700 break-all">{externalConfirmUrl}</p>
              </div>
              <p className="text-[12px] text-brand-600 leading-relaxed">
                신뢰하는 사이트가 아니라면 이동을 취소하세요.
              </p>
            </div>
            <div className="p-4 pt-5 flex gap-2.5">
              <button onClick={() => setExternalConfirmUrl(null)}
                className="flex-1 py-3 text-[13px] font-semibold text-gray-500 bg-white border border-gray-200 rounded-xl hover:bg-gray-50 active:scale-[0.98] transition-all">
                취소
              </button>
              <button onClick={() => { window.open(externalConfirmUrl, "_blank", "noopener,noreferrer"); setExternalConfirmUrl(null); }}
                className="flex-1 py-3 text-[13px] font-bold text-white rounded-xl active:scale-[0.98] transition-all"
                style={{ backgroundColor: PRIMARY }}>
                이동하기
              </button>
            </div>
          </div>
        </div>
      )}

      {/* 마이페이지 바텀시트 */}
      <WatchMyPageSheet open={showMyPage} onClose={() => setShowMyPage(false)} />

      <style jsx global>{`
        @keyframes float-up {
          0%   { opacity: 1; transform: translateY(0) scale(1); }
          100% { opacity: 0; transform: translateY(-60px) scale(0.5); }
        }
        .animate-float-up { animation: float-up 1.4s ease-out forwards; }

        @keyframes fade-in {
          from { opacity: 0; transform: translate(-50%, -8px); }
          to   { opacity: 1; transform: translate(-50%, 0); }
        }
        .animate-fade-in { animation: fade-in 0.2s ease-out; }

        @keyframes sheet-up {
          from { transform: translateY(100%); }
          to   { transform: translateY(0); }
        }
        .animate-sheet-up { animation: sheet-up 0.28s ease-out; }
      `}</style>
    </>
  );
}
