"use client";
import {RoomLayer, type EffectSource} from "@/components/live/RoomEffect";
import {useLiveProductEvents} from "@/lib/live/useLiveProductEvents";

import { liveRoomPath, liveShareCard, liveSharePath, liveShareTitle } from "@/lib/live/share";

import type { AppearSeller } from "@/components/live/AppearSellerChip";
import LiveMarginBackdrop from "@/components/shared/LiveMarginBackdrop";
import LiveSellerAvatar from "@/components/live/LiveSellerAvatar";
import { LIVE_MARGIN_PATTERN, parseLiveSiteSettings, readableTextOn } from "@/lib/liveSiteSettings";

import PickSellerButton from "@/components/shared/PickSellerButton";
import LiveLoading from "@/components/live/LiveLoading";
import ProductImage from "@/components/shared/ProductImage";
import { Icon } from "@/components/shared/Icon";
import BrandLogo from "@/components/shared/BrandLogo";
import { PLATFORM_INFO, telHref } from "@/lib/platformInfo";
import { facebookEmbedUrl, isFacebookUrl } from "@/lib/livePlatform";


import { useState, useEffect, useCallback, useRef, useTransition } from "react";
import { useRouter, useSearchParams } from "next/navigation";
import Link from "next/link";
import Image from "next/image";
import {
  Bell, User, ShoppingBag, Heart, Gift, Share2, X, Play, Clock,
  ChevronRight, ChevronDown, ChevronUp, Eye,
  Loader2, Package, ExternalLink, Copy, CheckCircle,
  Video, BellRing, Pin, Info, ShoppingCart, Store, Phone,
} from "lucide-react";
import ShopLoginGate from "@/components/shared/ShopLoginGate";
import ShopAddressPopup from "@/components/shared/ShopAddressPopup";
import LiveBreakScreen from "@/components/live/LiveBreakScreen";
import LiveEntrancePreview from "@/components/live/LiveEntrancePreview";
import { useLiveScreenWakeLock } from "@/lib/live/useLiveScreenWakeLock";

import { useLiveCart } from "@/lib/live/useLiveCart";
import { EntryPlayer, EntryYouTube, useLiveEntry, youtubeEmbedUrl } from "@/components/live/LiveEntry";

// ─── 앱 테마 색상 ───
const HONEY = "#0050C8";
const BROWN = "#3B232F";
const GOLD = "#3A6FC4";

// ─── 타입 ───
interface ChannelProduct {
  id: string;
  isActive: boolean;
  sortOrder: number;
  livePrice: number | null;
  /** 예정 방송: 방송이 시작되면 적용될 특가(안내용) */
  upcomingLivePrice?: number | null;
  /** 품절·판매 종료 표시(2026-12-03) */
  saleState?: "ON" | "SOLD_OUT" | "ENDED" | "WAIT";
  product: { id: string; name: string; thumbnail: string | null; basePrice: number; comparePrice: number | null };
}
interface ScheduledLive {
  id: string;
  title: string;
  scheduledAt: string | null;
  shareCode: string;
  thumbnailImage: string | null;
}
interface ChannelCoupon {
  id: string;
  code: string;
  discountType: string;
  discountValue: number;
  validDays: number;
  minOrderAmount: number | null;
}

interface ChannelData extends EffectSource {
  roomTitle: string;
  appearSeller: AppearSeller;
  shareSlogan: string | null;
  id: string | null;
  title: string;
  description: string | null;
  thumbnailImage: string | null;
  status: "WAITING" | "SCHEDULED" | "LIVE" | "ENDED" | "CANCELLED";
  shareCode: string | null;
  scheduledAt: string | null;
  viewerCount: number;
  peakViewerCount: number;
  likeCount: number;
  isVodSaved: boolean;
  externalUrl: string | null;
  /** 일시정지 중(2026-12-16) */
  isPaused?: boolean;
  /** 자체 송출 미리보기 주소(방송 중·일시정지 아님일 때만) */
  previewPlaybackUrl?: string | null;
  platform?: string | null;
  offThumbnailUrl: string | null;
  offLinkUrl: string | null;
  offLinkText: string | null;
  seller: {
    id: string;
    shopName: string;
    shopLogo: string | null;
    shopDescription: string | null;
    slug: string;
    totalFans: number;
    liveSiteSettings: string | null;
    businessType: string | null;
    representativeName: string | null;
    businessRegistrationNo: string | null;
    telecomSalesLicenseNo: string | null;
    businessAddress: string | null;
    businessCategory: string | null;
    csPhone?: string | null;
    csHours?: string | null;
    _count: { followers: number; liveStreams: number };
  };
  products: ChannelProduct[];
  coupons: ChannelCoupon[];
  scheduledLives: ScheduledLive[];
  noticeCount: number;
  isFollowing: boolean;
  isLoggedIn: boolean;
}
interface Notice {
  id: string;
  title: string;
  content: string;
  isPinned: boolean;
  createdAt: string;
}
interface ChannelOrder {
  id: string;
  orderNumber: string;
  status: string;
  paymentStatus: string;
  finalAmount: number;
  createdAt: string;
  items: { id: string; productName: string; variantName: string | null; quantity: number; totalPrice: number }[];
}

const ORDER_STATUS_LABEL: Record<string, string> = {
  PENDING: "결제 대기", PAID: "결제 완료", PREPARING: "상품 준비 중",
  SHIPPED: "배송 중", DELIVERED: "배송 완료", CANCELLED: "취소됨",
  REFUNDED: "환불됨", CONFIRMED: "구매 확정",
};

const formatNum = (n: number) =>
  n >= 10000 ? `${(n / 10000).toFixed(1)}만` : n >= 1000 ? `${(n / 1000).toFixed(1)}천` : n.toLocaleString();

const formatDateTime = (d: string | null) => {
  if (!d) return "일정 미정";
  const dt = new Date(d);
  return dt.toLocaleString("ko-KR", { month: "long", day: "numeric", weekday: "short", hour: "2-digit", minute: "2-digit" });
};

export default function LiveChannelPage({ code, roomId, roomTitle }: { code: string; roomId?: string; roomTitle?: string }) {
  const router = useRouter();
  const channelUrl = roomId ? liveRoomPath(roomId, "channel") : liveSharePath(code, "channel");
  const watchUrl = roomId ? liveRoomPath(roomId, "watch") : liveSharePath(code, "watch");
  // 비로그인으로 시청 링크에 왔다가 대문으로 온 경우(?login=watch) 로그인하면 시청 화면으로 돌려보낸다(2026-12-16)
  const searchParams = useSearchParams();
  const fromWatchLink = searchParams?.get("login") === "watch";

  const [channel, setChannel] = useState<ChannelData | null>(null);
  const entry = useLiveEntry();
  const [entering, startEntry] = useTransition();
  // 대문에서는 시청 화면 코드만 준비한다. 시청 신호는 보내지 않는다.
  const warmWatch = channel?.status === "LIVE" && channel.isLoggedIn;
  useEffect(() => {
    if (!warmWatch || document.hidden) return;
    const timer = setTimeout(() => { void import("./watch/page").catch(() => {}); }, 350);
    return () => clearTimeout(timer);
  }, [warmWatch]);
  const enterWatch = () => {
    if (channel?.id && warmWatch && !channel.isPaused) entry?.prepare(code, channel.id);
    startEntry(() => router.push(watchUrl));
  };
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState("");
  const [following, setFollowing] = useState(false);
  const [followLoading, setFollowLoading] = useState(false);
  const [descExpanded, setDescExpanded] = useState(false);
  const [toast, setToast] = useState<string | null>(null);

  // 모달 상태
  const [showNotices, setShowNotices] = useState(false);
  const [showOrders, setShowOrders] = useState(false);
  const [showEvents, setShowEvents] = useState(false);
  const [showShare, setShowShare] = useState(false);

  // 공지사항
  const [notices, setNotices] = useState<Notice[] | null>(null);
  const [noticesLoading, setNoticesLoading] = useState(false);
  const [unreadNotices, setUnreadNotices] = useState(0);

  // 주문내역
  const [orders, setOrders] = useState<ChannelOrder[] | null>(null);
  const [ordersLoading, setOrdersLoading] = useState(false);
  const [ordersNeedLogin, setOrdersNeedLogin] = useState(false);

  const channelRequest = useRef<AbortController | null>(null);
  const [alarmPending, setAlarmPending] = useState(false);
  const alarmVersion = useRef(0);
  const [alarmSet, setAlarmSet] = useState<Record<string, boolean>>({});

  // 사업자 정보 펼침/닫힘
  const [bizOpen, setBizOpen] = useState(false);

  // 마이페이지 바텀시트
  const [showMyPage, setShowMyPage] = useState(false);
  const [myOverview, setMyOverview] = useState<any>(null);
  const [myOverviewLoading, setMyOverviewLoading] = useState(false);

  // 장바구니 바텀시트
  const [showCart, setShowCart] = useState(false);
  const { cartItems, cartFetching, cartNeedLogin, cartCount } = useLiveCart(showCart);

  const showToast = useCallback((msg: string) => {
    setToast(msg);
    setTimeout(() => setToast(null), 2500);
  }, []);

  const fetchChannel = useCallback(async () => {
    channelRequest.current?.abort();
    const request = new AbortController();
    channelRequest.current = request;
    const version = alarmVersion.current;
    try {
      const res = await fetch(`/api/live/${code}/channel`, { cache: "no-store", signal: request.signal });
      const data = await res.json();
      if (request.signal.aborted) return;
      if (!res.ok || !data.channel) {
        if (res.status === 404) setChannel(null);
        setError(data.error || "채널 정보를 불러올 수 없습니다.");
        return;
      }
      // 이 셀러의 더 최신 LIVE 방송이 시작됐으면 해당 페이지로 이동
      if (!roomId && data.channel.activeShareCode) {
        router.replace(`/live/${data.channel.activeShareCode}`);
        return;
      }
      setError("");
      setChannel(data.channel);
      if (version === alarmVersion.current) setAlarmSet(data.channel.alarms ?? {});
      setFollowing(data.channel.isFollowing);
      // 미읽음 공지 수 계산
      try {
        const seen = Number(localStorage.getItem(`klb_notice_seen_${data.channel.seller.id}`) || "0");
        setUnreadNotices(Math.max(0, data.channel.noticeCount - seen));
      } catch { setUnreadNotices(data.channel.noticeCount); }
    } catch {
      if (!request.signal.aborted) setError("채널 정보를 불러올 수 없습니다.");
    } finally {
      if (!request.signal.aborted) setLoading(false);
    }
  }, [code, roomId, router]);

  useEffect(() => {
    setLoading(true);
    setChannel(null);
    setAlarmSet({});
    void fetchChannel();
    return () => channelRequest.current?.abort();
  }, [fetchChannel]);

  // 대문 미리보기 중 휴대폰 화면이 꺼지지 않게(2026-12-16)
  useLiveProductEvents(channel?.status === "LIVE" || channel?.status === "SCHEDULED" ? code : undefined, fetchChannel);
  useLiveScreenWakeLock(channel?.status === "LIVE");

  useEffect(() => {
    if (channel?.status !== "LIVE" && channel?.status !== "SCHEDULED" && channel?.status !== "WAITING") return;
    const refresh = () => { if (!document.hidden) void fetchChannel(); };
    const timer = setInterval(refresh, channel.status === "LIVE" ? 20000 : 8000);
    document.addEventListener("visibilitychange", refresh);
    return () => {
      clearInterval(timer);
      document.removeEventListener("visibilitychange", refresh);
    };
  }, [channel?.status, fetchChannel]);

  // 마이페이지 개요 조회 (마이페이지 시트 열릴 때)
  useEffect(() => {
    if (!showMyPage) return;
    setMyOverviewLoading(true);
    fetch("/api/my/overview")
      .then(r => r.json())
      .then(d => { if (!d.error) setMyOverview(d); })
      .catch(() => {})
      .finally(() => setMyOverviewLoading(false));
  }, [showMyPage]);

  // ─── 핸들러 ───
  const handleFollow = async () => {
    if (followLoading) return;
    setFollowLoading(true);
    try {
      const res = await fetch(`/api/live/${code}/follow`, { method: "POST" });
      if (res.status === 401) {
        showToast("로그인이 필요합니다");
        setTimeout(() => router.push(`/auth/login?callbackUrl=${channelUrl}`), 800);
        return;
      }
      const data = await res.json();
      if (data.error) { showToast(data.error); return; }
      setFollowing(data.following);
      void fetchChannel();
      showToast(data.following ? "라이브 알림을 켰어요!" : "라이브 알림을 껐어요");
    } catch {
      showToast("잠시 후 다시 시도해주세요");
    } finally {
      setFollowLoading(false);
    }
  };

  const openNotices = async () => {
    setShowNotices(true);
    if (channel) {
      try { localStorage.setItem(`klb_notice_seen_${channel.seller.id}`, String(channel.noticeCount)); } catch {}
      setUnreadNotices(0);
    }
    if (notices) return;
    setNoticesLoading(true);
    try {
      const res = await fetch(`/api/live/${code}/notices`);
      const data = await res.json();
      setNotices(data.notices || []);
    } catch { setNotices([]); }
    finally { setNoticesLoading(false); }
  };

  const openOrders = async () => {
    setShowOrders(true);
    setOrdersLoading(true);
    setOrdersNeedLogin(false);
    try {
      const res = await fetch(`/api/live/${code}/orders`);
      if (res.status === 401) { setOrdersNeedLogin(true); return; }
      const data = await res.json();
      setOrders(data.orders || []);
    } catch { setOrders([]); }
    finally { setOrdersLoading(false); }
  };

  const shareUrl = typeof window !== "undefined" ? window.location.origin + channelUrl : "";
  const handleCopyUrl = () => {
    navigator.clipboard.writeText(shareUrl)
      .then(() => { setShowShare(false); showToast("채널 링크가 복사되었습니다!"); })
      .catch(() => showToast("링크 복사에 실패했습니다"));
  };

  const handleNativeShare = () => {
    if (navigator.share && channel) {
      navigator.share({
        title: liveShareTitle("channel", roomName, channel.title),
        text: liveShareCard("channel", code, channel.shareSlogan).slogan, url: shareUrl,
      }).catch(() => {});
    }
    setShowShare(false);
  };

  const toggleAlarm = async (liveId: string, title: string) => {
    if (alarmPending) return;
    if (!channel?.isLoggedIn) {
      router.push(`/auth/login?callbackUrl=${channelUrl}`);
      return;
    }
    const enabled = !alarmSet[liveId];
    setAlarmPending(true);
    alarmVersion.current++;
    try {
      const res = await fetch("/api/live/reminder", {
        method: "PUT", headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ liveId, enabled }),
      });
      const data = await res.json();
      if (!res.ok || data.enabled !== enabled) throw new Error(data.error || "예약 알림을 변경하지 못했어요.");
      setAlarmSet(prev => ({ ...prev, [liveId]: enabled }));
      showToast(enabled ? `'${title}' 시작 알림을 신청했어요.` : "이 방송의 알림을 해제했어요.");
    } catch (e) {
      showToast(e instanceof Error && !(e instanceof TypeError) ? e.message : "알림 저장 결과를 확인하지 못했어요. 다시 시도해 주세요.");
    } finally {
      alarmVersion.current++;
      setAlarmPending(false);
      void fetchChannel();
    }
  };

  const openCart = () => setShowCart(true);

  // ─── 로딩/에러 ───
  if (loading) return <LiveLoading label="라이브 채널을 불러오는 중" />;

  if (!channel) {
    return (
      <div className="min-h-screen flex flex-col items-center justify-center bg-gradient-to-b from-white to-brand-50 p-6 text-center">
        <BrandLogo className="h-12 w-auto" />
        <div className="mt-8 flex h-14 w-14 items-center justify-center rounded-full bg-white shadow-sm ring-1 ring-brand-100">
          <Video size={24} className="text-brand-600" />
        </div>
        <p className="text-lg font-extrabold text-gray-900 mt-4">채널을 찾을 수 없어요</p>
        <p className="text-sm text-gray-500 mt-1">{error || "잘못된 주소이거나 삭제된 채널입니다."}</p>
        <button type="button" className="mt-3 underline" onClick={fetchChannel}>다시 시도</button>
        <Link href="/live" className="mt-6 px-6 py-2.5 rounded-full bg-brand-600 text-sm font-bold text-white shadow-sm hover:bg-brand-700">
          지금 방송 중인 라이브 보기
        </Link>
        <Link href="/" className="mt-3 text-xs font-semibold text-gray-400 hover:text-gray-600">
          K 라이브 박스 홈으로
        </Link>
      </div>
    );
  }

  const isLive = channel.status === "LIVE";
  const scheduledId = channel.status === "SCHEDULED" ? channel.id : null;
  const isOff = channel.status === "ENDED" || channel.status === "CANCELLED";
  const mainThumbnail = isOff
    ? (channel.offThumbnailUrl || channel.thumbnailImage)
    : channel.thumbnailImage;

  const siteSettings = parseLiveSiteSettings(channel.seller.liveSiteSettings);
  const roomName = (roomTitle ?? channel.roomTitle) || siteSettings.siteTitle || channel.seller.shopName;
  const THEME = siteSettings.themeColor || HONEY;
  const BTN_COLOR = siteSettings.buttonColor || HONEY;
  const productUrl = (id: string) => `/products/${id}?sellerId=${channel.seller.id}${isLive ? `&from=live&live=${channel.id}` : ""}`;
  const specialProducts = channel.products.filter(
    p => p.livePrice !== null && p.livePrice < p.product.basePrice
  );
  const coupons = channel.coupons || [];
  const hasEvents = specialProducts.length > 0 || coupons.length > 0 || !!channel.offLinkUrl;

  // ─── 우측 아이콘 메뉴 정의 ───
  const iconMenu: { key: string; label: string; iconName: string; badge?: number; onClick: () => void }[] = [
    { key: "notice", label: "공지사항", iconName: "Notification", badge: unreadNotices, onClick: openNotices },
    { key: "me", label: "마이페이지", iconName: "MyPage", onClick: () => setShowMyPage(true) },
    { key: "orders", label: "주문내역", iconName: "OrderHistory", onClick: openOrders },
    { key: "cart", label: "장바구니", iconName: "Cart", badge: cartCount, onClick: openCart },
    { key: "event", label: "이벤트", iconName: "Gift", onClick: () => setShowEvents(true) },
    { key: "share", label: "공유하기", iconName: "Share", onClick: () => setShowShare(true) },
  ];

  return (
    <div
      className="min-h-screen"
      style={{
        ...LIVE_MARGIN_PATTERN,
        ["--theme-color" as any]: THEME,
        ["--btn-color" as any]: BTN_COLOR,
      }}
    >
      <RoomLayer live={channel} lobby />
      <LiveMarginBackdrop designId={siteSettings.marginDesign} />
      {/* 비로그인 사용자: 소셜 로그인 유도 */}
      <ShopLoginGate clearBackdrop sellerName={roomName} sellerSlug={channel.seller.slug} callbackPath={fromWatchLink ? watchUrl : undefined} />
      {/* 배송지 미등록 사용자: 배송지 입력 팝업 (1회, DB에 저장된 사용자는 표시 안 함) */}
      <ShopAddressPopup sellerSlug={channel.seller.slug} />
      <div className="max-w-[480px] mx-auto min-h-screen flex flex-col bg-white/60 shadow-[0_0_24px_rgba(212,160,23,0.08)]">

        {/* ═══ 상단 헤더 ═══ */}
        <header className="sticky top-0 z-30 border-b border-slate-200/80 bg-white/95 shadow-sm backdrop-blur-md">
          <div className="flex items-center gap-2 px-3 pt-3 sm:gap-3 sm:px-4">
            <Link href={`/shop/${channel.seller.slug}`} className="shrink-0 rounded-full ring-2 ring-offset-1"
              style={{ ["--tw-ring-color" as string]: THEME }}>
              <LiveSellerAvatar seller={channel.seller} appear={channel.appearSeller} className="h-10 w-10" />
            </Link>
            <div className="min-w-0 flex-1">
              <h1 className="line-clamp-2 break-words text-sm font-bold leading-[18px] text-slate-800" title={roomName}>{roomName}</h1>
              {channel.appearSeller && <p className="mt-0.5 truncate text-[11px] font-semibold text-slate-500" data-testid="appear-seller-chip">진행 {channel.appearSeller.shopName}</p>}
            </div>
            {/* 구독(1명 = 셀러) — 2026-11-23 */}
            <PickSellerButton sellerId={channel.seller.id} sellerName={channel.seller.shopName} variant="subscribe-chip" />
            <button
              onClick={handleFollow}
              disabled={followLoading}
              className={`flex-shrink-0 px-3 py-1.5 rounded-full text-[12px] font-bold transition-all shadow-sm ${following ? "bg-brand-50 border border-brand-200" : ""}`}
              style={following ? { color: GOLD } : { backgroundColor: "#e8f1ff", color: "#0050C8", boxShadow: "inset 0 0 0 1px #c9dcfb" }}
            >
              {followLoading ? <Loader2 size={14} className="animate-spin" /> : following ? "알림 받는 중" : "알림 받기"}
            </button>
          </div>
          <div className="flex items-start gap-2 px-3 pb-3 pt-2.5 sm:px-4">
            {channel.status !== "WAITING" && <span className={`mt-0.5 flex h-[19px] shrink-0 items-center gap-1 rounded-md px-1.5 text-[10px] font-extrabold ${isLive ? "bg-rose-600 text-white" : isOff ? "bg-slate-100 text-slate-600" : "bg-blue-50 text-blue-700"}`}>
              {isLive && <span className="h-1 w-1 rounded-full bg-white" />}{isLive ? "LIVE" : isOff ? "종료" : "예정"}
            </span>}
            <h2 className="line-clamp-2 min-w-0 break-words text-[17px] font-extrabold leading-[23px] tracking-tight text-slate-950" title={channel.title}>{channel.title}</h2>
          </div>
        </header>

        {/* ═══ 메인 영역 + 우측 아이콘 메뉴 ═══ */}
        {/* 모바일: flex row (preview + icons 나란히) / PC: relative block (icons 프레임 바깥 우측) */}
        <div className="relative flex gap-2.5 px-3 pt-3 items-start lg:block lg:px-3 lg:pt-3">
          {/* 메인 영역 */}
          <div className="flex-1 min-w-0 lg:flex-none lg:w-full">
            <div className="relative rounded-2xl overflow-hidden border-2 border-brand-100 bg-white shadow-sm aspect-[3/4]">
              {/* 배경: 사이트 설정 배경색 or 기본 amber 계열 */}
              <div
                className="absolute inset-0 flex items-center justify-center"
                style={siteSettings.previewBgColor
                  ? { backgroundColor: siteSettings.previewBgColor }
                  : { background: "linear-gradient(160deg,#FFF3D6 0%,#FFE9B8 100%)" }
                }
              >
                {siteSettings.previewImage ? (
                  siteSettings.previewImageLink ? (
                    <a href={siteSettings.previewImageLink} target="_blank" rel="noopener noreferrer" className="absolute inset-0">
                      <img src={siteSettings.previewImage} alt="" className="w-full h-full object-cover" />
                    </a>
                  ) : (
                    <img src={siteSettings.previewImage} alt="" className="absolute inset-0 w-full h-full object-cover" />
                  )
                ) : !isLive ? (
                  /* TV 스태틱 노이즈 — 방송 대기 중 */
                  <div aria-hidden="true" className="pointer-events-none absolute inset-0 isolate overflow-hidden" style={{ backgroundColor: "#0d0d0d" }}>
                    {/* 흑백 노이즈 레이어 (메인, 빠른 깜빡임) */}
                    <div
                      className="absolute inset-0"
                      style={{
                        backgroundImage: `url("data:image/svg+xml,%3Csvg xmlns='http://www.w3.org/2000/svg' width='200' height='200'%3E%3Cfilter id='n'%3E%3CfeTurbulence type='fractalNoise' baseFrequency='0.85' numOctaves='4' stitchTiles='stitch'/%3E%3C/filter%3E%3Crect width='200' height='200' filter='url(%23n)'/%3E%3C/svg%3E")`,
                        backgroundSize: "150px 150px",
                        animation: "staticNoise 0.18s steps(1) infinite",
                        opacity: 0.92,
                      }}
                    />
                    {/* 노이즈 레이어 2 (거친 노이즈, 느린 주기) */}
                    <div
                      className="absolute inset-0"
                      style={{
                        backgroundImage: `url("data:image/svg+xml,%3Csvg xmlns='http://www.w3.org/2000/svg' width='300' height='300'%3E%3Cfilter id='n2'%3E%3CfeTurbulence type='fractalNoise' baseFrequency='0.55' numOctaves='2' stitchTiles='stitch'/%3E%3C/filter%3E%3Crect width='300' height='300' filter='url(%23n2)'/%3E%3C/svg%3E")`,
                        backgroundSize: "220px 220px",
                        animation: "staticNoise2 0.32s steps(1) infinite",
                        opacity: 0.28,
                        mixBlendMode: "overlay",
                      }}
                    />
                    {/* 스캔라인 오버레이 */}
                    <div
                      className="absolute inset-0 pointer-events-none"
                      style={{
                        backgroundImage: "repeating-linear-gradient(0deg, transparent, transparent 2px, rgba(0,0,0,0.28) 2px, rgba(0,0,0,0.28) 4px)",
                        zIndex: 1,
                      }}
                    />
                    {/* 비네트 */}
                    <div
                      className="absolute inset-0 pointer-events-none"
                      style={{
                        background: "radial-gradient(ellipse 80% 80% at 50% 50%, transparent 30%, rgba(0,0,0,0.9) 100%)",
                        zIndex: 2,
                      }}
                    />
                    {/* 대기 텍스트 */}
                    {/* 2026-12-16: 노이즈 위에서도 읽히도록 깜빡임 없이 어두운 반투명 카드에 큰 글씨로. 예정 방송은 아래 안내와 겹치지 않게 조금 위로 */}
                    <div className={`absolute inset-0 flex flex-col items-center ${scheduledId ? "justify-start pt-[24%]" : "justify-center"}`} style={{ zIndex: 3 }}>
                      <div className="flex flex-col items-center gap-1 rounded-2xl bg-black/70 px-6 py-3.5 shadow-[0_6px_24px_rgba(0,0,0,0.45)] ring-1 ring-white/15 backdrop-blur-sm">
                        <div className="flex items-center gap-2 text-[18px] font-extrabold tracking-[0.08em] text-white">
                          <span className="h-2 w-2 rounded-full" style={{ backgroundColor: "#4D8EFF" }} />
                          방송 대기 중
                        </div>
                        <div className="font-mono text-[11px] font-bold tracking-[0.4em] text-[#9CC0FF]">
                          STANDBY
                        </div>
                      </div>
                    </div>
                  </div>
                ) : (
                  <div className="absolute inset-0 bg-black" />
                )}
              </div>

              {/* LIVE 유튜브 미리보기 (음소거 자동재생) */}
              {isLive && !channel.isPaused && !channel.previewPlaybackUrl && channel.externalUrl && (() => {
                // YouTube 또는 Facebook(공개 방송) 미리보기 — 음소거 자동재생
                const youtube = youtubeEmbedUrl(channel.externalUrl!);
                if (youtube && channel.id) return (
                  <EntryPlayer id={channel.id + ":yt:" + youtube} preview>
                    <EntryYouTube src={youtube} title={channel.title} />
                  </EntryPlayer>
                );
                const previewUrl = (isFacebookUrl(channel.externalUrl) ? facebookEmbedUrl(channel.externalUrl!, { autoplay: true, mute: true }) : null);
                return previewUrl ? (
                  <iframe
                    src={previewUrl}
                    className="absolute inset-0 w-full h-full"
                    allow="accelerometer; autoplay; clipboard-write; encrypted-media; gyroscope; picture-in-picture"
                    title={channel.title}
                    style={{ border: "none", pointerEvents: "none" }}
                  />
                ) : null;
              })()}

              {/* 자체 송출 미리보기(2026-12-16) — 소리 없이, 480p 이하, 터치를 받지 않는다 */}
              {isLive && channel.id && !channel.isPaused && channel.previewPlaybackUrl && (
                <LiveEntrancePreview liveId={channel.id} src={channel.previewPlaybackUrl} title={channel.title} />
              )}

              {/* 일시정지 중 — 휴식 화면 + 방송 입장하기 */}
              {isLive && channel.isPaused && (
                <div className="absolute inset-0">
                  <LiveBreakScreen compact>
                    <button onClick={enterWatch} className="mt-2 inline-flex items-center gap-1.5 rounded-full px-5 py-2.5 text-[13px] font-extrabold shadow-xl" style={{ backgroundColor: THEME, color: readableTextOn(THEME) }}>
                      <Play size={14} fill="currentColor" /> 방송 입장하기
                    </button>
                  </LiveBreakScreen>
                </div>
              )}

              {/* LIVE 방송 중 */}
              {isLive && !channel.isPaused && (
                <button onClick={enterWatch} aria-busy={entering} disabled={entering} className="absolute inset-0 text-left">
                  <div className="absolute inset-0 bg-gradient-to-t from-black/60 via-transparent to-black/30" />
                  <div className="absolute top-3 left-3 flex items-center rounded-full overflow-hidden shadow-lg">
                    <span className="text-white text-[10px] font-bold px-2.5 py-1 flex items-center gap-1" style={{ backgroundColor: "#ff3b5c" }}>
                      <span className="w-1.5 h-1.5 bg-white rounded-full animate-pulse" /> LIVE
                    </span>
                    <span className="bg-black/60 text-white text-[10px] px-2 py-1 flex items-center gap-1">
                      <Eye size={10} /> {formatNum(channel.viewerCount)}
                    </span>
                  </div>
                  <div className="absolute inset-0 flex items-center justify-center">
                    <span className="flex items-center gap-2 px-5 py-3 rounded-full font-extrabold text-[14px] shadow-xl animate-pulse-slow" style={{ backgroundColor: THEME, color: readableTextOn(THEME) }}>
                      <Play size={16} fill="currentColor" /> {entering ? "입장 중…" : "지금 시청하기"}
                    </span>
                  </div>
                </button>
              )}

              {/* 예약된 방송 */}
              {scheduledId && (
                <div className="absolute inset-0">
                  <div className="absolute inset-0 bg-gradient-to-t from-black/70 via-black/20 to-black/30" />
                  <span className="absolute top-3 left-3 text-white text-[10px] font-bold px-2.5 py-1 rounded-full bg-blue-500/90 shadow flex items-center gap-1">
                    <Clock size={10} /> 방송 예정
                  </span>
                  <div className="absolute inset-x-0 bottom-0 p-4 text-center">
                    <p className="text-white/80 text-[11px] font-medium">{formatDateTime(channel.scheduledAt)}</p>
                    <p className="text-white text-[14px] font-extrabold mt-1 line-clamp-2">{channel.title}</p>
                    <button
                      disabled={alarmPending} aria-pressed={!!alarmSet[scheduledId]} onClick={() => toggleAlarm(scheduledId, channel.title)}
                      className={`mt-3 w-full py-2.5 rounded-full text-[12px] font-bold flex items-center justify-center gap-1.5 shadow-lg transition-all ${alarmSet[scheduledId] ? "bg-white/20 text-white backdrop-blur" : ""}`}
                      style={!alarmSet[scheduledId] ? { backgroundColor: "#e8f1ff", color: "#0050C8", boxShadow: "inset 0 0 0 1px #c9dcfb" } : {}}
                    >
                      {alarmSet[scheduledId] ? <><BellRing size={13} /> 알림 신청 완료</> : <><Bell size={13} /> 예약 알림 설정</>}
                    </button>
                  </div>
                </div>
              )}

              {/* 방송 종료 (OFF) */}
              {isOff && (
                <div className="absolute inset-0">
                  <div className="absolute inset-0 bg-gradient-to-t from-black/70 via-transparent to-black/20" />
                  <span className="absolute top-3 left-3 text-[10px] font-bold px-2.5 py-1 rounded-full bg-black/85 text-white ring-1 ring-white/20">• OFF</span>
                  <div className="absolute inset-x-0 bottom-0 p-3 space-y-2">
                    {channel.isVodSaved && (
                      <button
                        onClick={enterWatch}
                        className="w-full py-2.5 rounded-full text-[12px] font-bold bg-white/15 text-white backdrop-blur flex items-center justify-center gap-1.5 border border-white/25"
                      >
                        <Video size={13} /> 지난 방송 다시보기
                      </button>
                    )}
                    {channel.offLinkUrl && (
                      <a
                        href={channel.offLinkUrl}
                        target="_blank"
                        rel="noopener noreferrer"
                        className="w-full py-3 rounded-full text-[13px] font-extrabold flex items-center justify-center gap-1.5 shadow-lg"
                        style={{ backgroundColor: "#e8f1ff", color: "#0050C8", boxShadow: "inset 0 0 0 1px #c9dcfb" }}
                      >
                        <ExternalLink size={14} /> {channel.offLinkText || "자세히 보기"}
                      </a>
                    )}
                  </div>
                </div>
              )}
            </div>
          </div>

          {/* 모바일 전용: 우측 세로 아이콘 메뉴 (flex row 안에서) */}
          <div className="w-[52px] flex-shrink-0 flex flex-col items-center gap-3 pt-1 sticky top-0 lg:hidden">
            {iconMenu.map(item => (
              <button key={item.key} data-testid={item.key === "cart" ? "channel-cart" : undefined} onClick={item.onClick} className="flex flex-col items-center gap-1 group">
                <span className="relative w-11 h-11 rounded-full flex items-center justify-center shadow-sm border border-brand-200 transition-transform group-active:scale-90" style={{ background: "var(--brand-icon-selected)" }}>
                  <Icon name={item.iconName} size={20} className="text-gray-900" />
                  {!!item.badge && item.badge > 0 && (
                    <span className="absolute -top-1 -right-1 min-w-[16px] h-4 px-1 rounded-full bg-red-500 text-white text-[9px] font-bold flex items-center justify-center border border-white">
                      {item.key === "cart" ? (item.badge > 99 ? "99+" : item.badge) : (item.badge > 9 ? "9+" : item.badge)}
                    </span>
                  )}
                </span>
                <span className="text-[9px] font-bold" style={{ color: BROWN }}>{item.label}</span>
              </button>
            ))}
          </div>

          {/* PC 전용: 스크롤해도 화면 우측 고정 */}
          <div className="hidden lg:flex flex-col items-center gap-3 fixed z-40"
            style={{ left: "calc(50% + 248px)", top: "50%", transform: "translateY(-50%)" }}>
            {iconMenu.map(item => (
              <button key={item.key} data-testid={item.key === "cart" ? "channel-cart" : undefined} onClick={item.onClick} className="flex flex-col items-center gap-1 group">
                <span className="relative w-11 h-11 rounded-full flex items-center justify-center shadow-sm border border-brand-200 transition-transform group-active:scale-90" style={{ background: "var(--brand-icon-selected)" }}>
                  <Icon name={item.iconName} size={20} className="text-gray-900" />
                  {!!item.badge && item.badge > 0 && (
                    <span className="absolute -top-1 -right-1 min-w-[16px] h-4 px-1 rounded-full bg-red-500 text-white text-[9px] font-bold flex items-center justify-center border border-white">
                      {item.key === "cart" ? (item.badge > 99 ? "99+" : item.badge) : (item.badge > 9 ? "9+" : item.badge)}
                    </span>
                  )}
                </span>
                <span className="text-[9px] font-bold" style={{ color: BROWN }}>{item.label}</span>
              </button>
            ))}
          </div>
        </div>

        {/* ═══ 방송 소개 ═══ */}
        <section className="mx-3 mt-3 bg-white rounded-2xl border border-brand-100 p-4">
          <h2 className="flex items-center gap-1.5 text-[13px] font-extrabold mb-2" style={{ color: BROWN }}>
            <Icon name="Broadcast" size={16} /> 방송 소개
          </h2>
          <p className={`text-[12.5px] leading-relaxed text-gray-600 whitespace-pre-wrap ${descExpanded ? "" : "line-clamp-3"}`}>
            {(isLive && siteSettings.liveIntro) || channel.description || channel.seller.shopDescription || `${roomName} 채널에 오신 것을 환영합니다! 달콤한 혜택 가득한 라이브 방송을 만나보세요.`}
          </p>
          {(channel.description || channel.seller.shopDescription || "").length > 60 && (
            <button onClick={() => setDescExpanded(!descExpanded)} className="mt-1.5 text-[11px] font-bold flex items-center gap-0.5" style={{ color: GOLD }}>
              {descExpanded ? <>접기 <ChevronUp size={12} /></> : <>더보기 <ChevronDown size={12} /></>}
            </button>
          )}
        </section>

        {/* ═══ 예약된 라이브 ═══ */}
        <section className="mx-3 mt-3 bg-white rounded-2xl border border-brand-100 p-4">
          <h2 className="flex items-center gap-1.5 text-[13px] font-extrabold mb-3" style={{ color: BROWN }}>
            <Icon name="ScheduleLive" size={20} /> 예약된 라이브
          </h2>
          {channel.scheduledLives.length === 0 ? (
            <div className="py-6 text-center">
              <p className="text-[12px] text-gray-400">아직 예약된 라이브가 없어요</p>
              <p className="text-[11px] text-gray-300 mt-0.5">채널을 팔로우하고 새 방송 소식을 받아보세요!</p>
            </div>
          ) : (
            <div className="space-y-2">
              {channel.scheduledLives.map(sl => {
                const d = sl.scheduledAt ? new Date(sl.scheduledAt) : null;
                return (
                  <div key={sl.id} className="flex items-center gap-3 p-2.5 rounded-xl border border-brand-100 bg-gradient-to-r from-brand-50/80 to-white">
                    <div className="w-12 h-12 rounded-xl flex flex-col items-center justify-center flex-shrink-0 border border-brand-200" style={{ backgroundColor: "#FDEBC8" }}>
                      {d ? (
                        <>
                          <span className="text-[9px] font-bold" style={{ color: GOLD }}>{d.getMonth() + 1}월</span>
                          <span className="text-[16px] font-extrabold leading-none" style={{ color: BROWN }}>{d.getDate()}</span>
                        </>
                      ) : (
                        <Icon name="Calendar" size={24} className="opacity-75" />
                      )}
                    </div>
                    <div className="flex-1 min-w-0">
                      <p className="text-[12.5px] font-bold truncate" style={{ color: BROWN }}>{sl.title}</p>
                      <p className="text-[10.5px] text-gray-400 mt-0.5 flex items-center gap-1">
                        <Clock size={10} />
                        {d ? d.toLocaleString("ko-KR", { weekday: "short", hour: "2-digit", minute: "2-digit" }) : "일정 미정"}
                      </p>
                    </div>
                    <button
                      disabled={alarmPending} aria-pressed={!!alarmSet[sl.id]} onClick={() => toggleAlarm(sl.id, sl.title)}
                      className={`flex-shrink-0 px-3 py-1.5 rounded-full text-[10px] font-bold flex items-center gap-1 transition-all border ${alarmSet[sl.id] ? "bg-brand-50 border-brand-200" : "border-transparent shadow-sm"}`}
                      style={alarmSet[sl.id] ? { color: GOLD } : { backgroundColor: "#e8f1ff", color: "#0050C8", boxShadow: "inset 0 0 0 1px #c9dcfb" }}
                    >
                      {alarmSet[sl.id] ? <><BellRing size={11} /> 신청됨</> : <><Bell size={11} /> 알림 신청</>}
                    </button>
                  </div>
                );
              })}
            </div>
          )}
        </section>

        {/* ═══ 라이브 상품 미리보기 ═══ */}
        <section className="mx-3 mt-3 mb-4 bg-white rounded-2xl border border-brand-100 p-4">
          <div className="flex items-center justify-between mb-3">
            <h2 className="flex items-center gap-1.5 text-[13px] font-extrabold" style={{ color: BROWN }}>
              <Icon name="LiveProductShowcase" size={16} /> 라이브 상품 미리보기
            </h2>
            <span className="text-[11px] font-bold" style={{ color: GOLD }}>{channel.products.length}개</span>
          </div>
          {channel.products.length === 0 ? (
            <div className="py-6 text-center">
              <BrandLogo symbolOnly className="w-8 h-8 mx-auto" />
              <p className="text-[12px] text-gray-400 mt-2">준비 중인 상품이 없어요</p>
            </div>
          ) : (
            <div className="flex gap-2.5 overflow-x-auto pb-1 -mx-1 px-1" style={{ scrollbarWidth: "none" }}>
              {channel.products.map(lp => {
                const price = lp.livePrice ?? lp.product.basePrice;
                const dp = lp.livePrice && lp.product.basePrice > lp.livePrice
                  ? Math.round(((lp.product.basePrice - lp.livePrice) / lp.product.basePrice) * 100)
                  : 0;
                return (
                  <Link key={lp.id} href={productUrl(lp.product.id)} className="w-[124px] flex-shrink-0">
                    <div className="relative w-[124px] h-[124px] rounded-xl overflow-hidden border border-brand-100 bg-brand-50">
                      <ProductImage src={lp.product.thumbnail} alt={lp.product.name} className="w-full h-full object-cover" />
                      {lp.isActive && isLive && (
                        <span className="absolute top-1.5 left-1.5 text-white text-[8px] font-bold px-1.5 py-0.5 rounded" style={{ backgroundColor: "#ff3b5c" }}>LIVE</span>
                      )}
                      {dp > 0 && (
                        <span className="absolute bottom-1.5 right-1.5 text-[9px] font-extrabold px-1.5 py-0.5 rounded-full shadow" style={{ backgroundColor: THEME, color: readableTextOn(THEME) }}>{dp}%</span>
                      )}
                    </div>
                    <p className="text-[11px] text-gray-600 line-clamp-2 mt-1.5 leading-snug">{lp.product.name}</p>
                    <p className="text-[12.5px] font-extrabold mt-0.5" style={{ color: BROWN }}>
                      {price.toLocaleString()}<span className="text-[10px] font-bold">원</span>
                    </p>
                    {lp.saleState && lp.saleState !== "ON" && (
                      <p className="text-[10px] font-bold mt-0.5 text-gray-500">{lp.saleState === "SOLD_OUT" ? "품절" : lp.saleState === "WAIT" ? "방송 시작 후 구매" : "판매 종료"}</p>
                    )}
                    {lp.upcomingLivePrice != null && (
                      <p className="text-[10px] font-bold mt-0.5" style={{ color: "#ff3b5c" }}>방송 중 특가 {lp.upcomingLivePrice.toLocaleString()}원 예정</p>
                    )}
                  </Link>
                );
              })}
            </div>
          )}
        </section>

        {/* ═══ 사업자 정보 ═══ */}
        <footer className="mx-3 mt-3 mb-24 bg-white rounded-2xl border border-brand-100 p-4 space-y-3">
          {/* 판매자 고객센터 — 주문·배송·환불 문의는 여기로 */}
          {channel.seller.csPhone ? (
            <a
              href={telHref(channel.seller.csPhone)}
              className="flex items-center gap-3 rounded-xl bg-white border-2 border-brand-300 px-4 py-3 shadow-sm active:bg-brand-50 transition-colors"
            >
              <span className="w-9 h-9 rounded-full bg-brand-500 text-white flex items-center justify-center flex-shrink-0">
                <Phone size={16} />
              </span>
              <span className="min-w-0 flex-1">
                <span className="block text-[10.5px] font-bold text-gray-500">{channel.seller.shopName} 고객센터</span>
                <span className="block text-[16px] font-extrabold text-gray-900 tabular-nums tracking-tight">
                  {channel.seller.csPhone}
                </span>
                {channel.seller.csHours && (
                  <span className="block text-[10px] text-gray-500 mt-0.5">{channel.seller.csHours}</span>
                )}
              </span>
              <span className="text-[10.5px] font-bold text-brand-700 flex-shrink-0">전화하기</span>
            </a>
          ) : (
            <p className="text-[10.5px] text-gray-500 leading-relaxed rounded-xl bg-gray-50 border border-gray-100 px-3 py-2.5">
              주문·배송·환불 문의는 <b className="text-gray-700">판매자({channel.seller.shopName})</b>에게 해 주세요.
              K 라이브 박스는 거래의 당사자가 아니어서 개별 주문을 처리해 드릴 수 없습니다.
            </p>
          )}

          {/* 판매자 정보 */}
          <div>
            <div className="flex items-center gap-1.5 mb-2">
              <Store size={13} className="text-gray-400" />
              <span className="text-[11px] font-bold text-gray-500">판매자 정보</span>
              <span className="text-[9px] text-gray-300">
                {channel.seller.businessType === "business" ? "사업자 판매자" : "개인 판매자"}
              </span>
            </div>
            {channel.seller.businessType === "business" ? (
              <div className="space-y-1">
                {([
                  { label: "상호", value: channel.seller.shopName },
                  channel.seller.representativeName ? { label: "대표자", value: channel.seller.representativeName } : null,
                  channel.seller.businessRegistrationNo ? { label: "사업자등록번호", value: channel.seller.businessRegistrationNo } : null,
                  channel.seller.telecomSalesLicenseNo ? { label: "통신판매업신고", value: channel.seller.telecomSalesLicenseNo } : null,
                  channel.seller.businessCategory ? { label: "업종/업태", value: channel.seller.businessCategory } : null,
                  channel.seller.businessAddress ? { label: "주소", value: channel.seller.businessAddress } : null,
                ] as ({ label: string; value: string } | null)[]).filter(Boolean).map((r) => (
                  <p key={r!.label} className="text-[10px] text-gray-500 leading-relaxed">
                    <span className="text-gray-400">{r!.label}</span>
                    <span className="mx-1.5 text-gray-300">·</span>
                    <span className="text-gray-600">{r!.value}</span>
                  </p>
                ))}
              </div>
            ) : (
              <p className="text-[10px] text-gray-500">개인판매자</p>
            )}
          </div>

          <BrandLogo className="h-8 w-auto mx-auto mb-4" />
          {/* K 라이브 박스 통신판매중개업 안내 */}
          <div className="rounded-xl bg-brand-50/60 border border-brand-100 overflow-hidden">
            <button
              type="button"
              onClick={() => setBizOpen(v => !v)}
              className="w-full flex items-center gap-2 px-3 py-2.5 text-left"
            >
              <Info size={13} className="text-gray-400 flex-shrink-0" />
              <span className="flex-1 text-[10.5px] text-gray-500 leading-snug">
                <b className="text-gray-600 font-semibold">K 라이브 박스는 통신판매중개자</b>이며 거래의 당사자가 아닙니다.
              </span>
              <span className="text-[9px] text-gray-400 flex items-center gap-0.5 flex-shrink-0">
                자세히 보기
                <ChevronDown size={12} className={`transition-transform ${bizOpen ? "rotate-180" : ""}`} />
              </span>
            </button>
            {bizOpen && (
              <div className="px-3 pb-3 pt-0.5 border-t border-brand-100">
                <p className="text-[10px] text-gray-500 leading-relaxed mt-2">
                  K 라이브 박스는 통신판매중개자로서 통신판매의 당사자가 아니며, 상품의 주문·배송·환불 등 거래에 대한
                  의무와 책임은 판매자(라이브 셀러)에게 있습니다. K LIVE BOX는 거래 시스템(플랫폼)을 제공할 뿐 개별 거래에 대해서는
                  책임을 지지 않습니다.
                </p>
                <p className="text-[10px] text-gray-600 leading-relaxed mt-2 rounded-lg bg-white border border-brand-100 px-2.5 py-2">
                  <b>주문·배송·환불 문의는 판매자({channel.seller.shopName}) 고객센터로</b> 연락해 주세요.
                  아래 K LIVE BOX 번호는 결제 시스템·사이트 오류 등 <b>플랫폼 문의 전용</b>이며, 개별 주문은 확인·처리해 드릴 수 없습니다.
                </p>
                <div className="mt-3 pt-3 border-t border-brand-100 space-y-0.5 text-[10px] text-gray-400 leading-relaxed">
                  <p className="font-semibold text-gray-500 mb-1">통신판매중개자 정보</p>
                  <p><span className="text-gray-400">상호</span> {PLATFORM_INFO.companyName} · <span className="text-gray-400">대표</span> {PLATFORM_INFO.ceoName}</p>
                  <p><span className="text-gray-400">사업자등록번호</span> {PLATFORM_INFO.bizNum}</p>
                  <p><span className="text-gray-400">통신판매신고번호</span> {PLATFORM_INFO.mailOrderNum}</p>
                  <p><span className="text-gray-400">플랫폼 문의(결제 시스템 오류 등)</span> {PLATFORM_INFO.phone}</p>
                  <p><span className="text-gray-400">주소</span> {PLATFORM_INFO.address}</p>
                </div>
              </div>
            )}
          </div>

          <p className="text-[10px] text-gray-400 text-center pt-1">
            &copy; {new Date().getFullYear()} K LIVE BOX. All rights reserved.
          </p>
        </footer>
      </div>

      {/* 하단 고정: 셀러샵 바로가기 버튼 (스크롤해도 항상 보임) */}
      <div className="fixed bottom-0 left-0 right-0 z-30">
        <div className="mx-auto max-w-[480px] px-4 py-3 bg-white/95 backdrop-blur-sm border-t border-brand-100 shadow-[0_-4px_20px_rgba(212,160,23,0.12)]"
          style={{ paddingBottom: "max(0.75rem, env(safe-area-inset-bottom))" }}>
          <Link
            href={`/shop/${channel.seller.slug}`}
            className="flex items-center justify-center gap-2 w-full py-3 rounded-full text-[13px] font-bold shadow-sm transition-opacity hover:opacity-90"
            style={{ backgroundColor: BTN_COLOR, color: readableTextOn(BTN_COLOR) }}
          >
            <Icon name="ShopManagement" size={16} />
            {channel.seller.shopName} 셀러샵 바로가기
            <ChevronRight size={14} style={{ color: readableTextOn(BTN_COLOR) }} />
          </Link>
        </div>
      </div>

      {/* ═══ 공지사항 모달 ═══ */}
      <BottomSheet isOpen={showNotices} title="공지사항" icon={<Bell size={15} style={{ color: GOLD }} />} onClose={() => setShowNotices(false)}>
        {noticesLoading ? (
          <SheetLoading />
        ) : !notices || notices.length === 0 ? (
          <SheetEmpty message="등록된 공지사항이 없어요" />
        ) : (
          <div className="space-y-2.5">
            {notices.map(n => (
              <div key={n.id} className="p-3.5 rounded-xl border border-brand-100 bg-brand-50/50">
                <div className="flex items-center gap-1.5">
                  {n.isPinned && (
                    <span className="flex items-center gap-0.5 text-[9px] font-bold px-1.5 py-0.5 rounded-full" style={{ backgroundColor: THEME, color: readableTextOn(THEME) }}>
                      <Pin size={9} /> 고정
                    </span>
                  )}
                  <p className="text-[13px] font-bold flex-1 min-w-0 truncate" style={{ color: BROWN }}>{n.title}</p>
                </div>
                <p className="text-[12px] text-gray-500 mt-1.5 whitespace-pre-wrap leading-relaxed">{n.content}</p>
                <p className="text-[10px] text-gray-300 mt-2">{new Date(n.createdAt).toLocaleDateString("ko-KR")}</p>
              </div>
            ))}
          </div>
        )}
      </BottomSheet>

      {/* ═══ 주문내역 모달 ═══ */}
      <BottomSheet isOpen={showOrders} title="이 채널 주문내역" icon={<ShoppingBag size={15} style={{ color: GOLD }} />} onClose={() => setShowOrders(false)}>
        {ordersLoading ? (
          <SheetLoading />
        ) : ordersNeedLogin ? (
          <div className="py-8 text-center">
            <User size={34} className="text-brand-300 mx-auto" />
            <p className="text-[13px] font-bold mt-3" style={{ color: BROWN }}>로그인이 필요해요</p>
            <p className="text-[11px] text-gray-400 mt-1">로그인하고 주문 내역을 확인해보세요</p>
            <Link href={`/auth/login?callbackUrl=${channelUrl}`} className="inline-block mt-4 px-6 py-2.5 rounded-full text-[12px] font-bold shadow-sm" style={{ backgroundColor: "#e8f1ff", color: "#0050C8", boxShadow: "inset 0 0 0 1px #c9dcfb" }}>
              로그인 하러가기
            </Link>
          </div>
        ) : !orders || orders.length === 0 ? (
          <SheetEmpty message="이 채널에서 주문한 내역이 없어요" />
        ) : (
          <div className="space-y-2.5">
            {orders.map(o => (
              <Link key={o.id} href={`/my/orders`} className="block p-3.5 rounded-xl border border-brand-100 bg-white hover:bg-brand-50/50 transition-colors">
                <div className="flex items-center justify-between">
                  <span className="text-[10px] text-gray-400">{new Date(o.createdAt).toLocaleDateString("ko-KR")} · {o.orderNumber}</span>
                  <span className="text-[10px] font-bold px-2 py-0.5 rounded-full bg-brand-50" style={{ color: GOLD }}>
                    {ORDER_STATUS_LABEL[o.status] || o.status}
                  </span>
                </div>
                <p className="text-[12.5px] font-bold mt-1.5 truncate" style={{ color: BROWN }}>
                  {o.items[0]?.productName}
                  {o.items.length > 1 && <span className="text-gray-400 font-medium"> 외 {o.items.length - 1}건</span>}
                </p>
                <p className="text-[13px] font-extrabold mt-1" style={{ color: BROWN }}>{o.finalAmount.toLocaleString()}원</p>
              </Link>
            ))}
          </div>
        )}
      </BottomSheet>

      {/* ═══ 이벤트/쿠폰 모달 ═══ */}
      <BottomSheet isOpen={showEvents} title="이벤트 & 혜택" icon={<Gift size={15} style={{ color: GOLD }} />} onClose={() => setShowEvents(false)}>
        {!hasEvents ? (
          <SheetEmpty message="진행 중인 이벤트가 없어요" sub="라이브 방송 중 특별 혜택이 공개될 수 있어요!" />
        ) : (
          <div className="space-y-2.5">
            {coupons.map(c => (
              <div key={c.id} className="flex items-center gap-3 p-3.5 rounded-xl border-2 border-dashed border-brand-300 bg-brand-50/60">
                <span className="w-10 h-10 rounded-full flex items-center justify-center flex-shrink-0" style={{ background: "linear-gradient(160deg,#5E95EA,#0050C8)" }}>
                  <Gift size={17} className="text-white" />
                </span>
                <div className="flex-1 min-w-0">
                  <p className="text-[14px] font-extrabold" style={{ color: BROWN }}>
                    {c.discountType === "PERCENT" ? `${c.discountValue}% 할인` : `${c.discountValue.toLocaleString()}원 할인`}
                  </p>
                  <p className="text-[10.5px] text-gray-400 mt-0.5">
                    쿠폰코드 <b style={{ color: GOLD }}>{c.code}</b>
                    {c.minOrderAmount ? ` · ${c.minOrderAmount.toLocaleString()}원 이상 구매 시` : ""}
                  </p>
                </div>
                <button
                  onClick={() => { navigator.clipboard.writeText(c.code).then(() => showToast("쿠폰코드가 복사되었어요!")).catch(() => {}); }}
                  className="text-[10px] font-bold px-2.5 py-1.5 rounded-full flex-shrink-0 shadow-sm"
                  style={{ backgroundColor: "#e8f1ff", color: "#0050C8", boxShadow: "inset 0 0 0 1px #c9dcfb" }}
                >
                  코드 복사
                </button>
              </div>
            ))}
            {channel.offLinkUrl && (
              <a href={channel.offLinkUrl} target="_blank" rel="noopener noreferrer" className="flex items-center gap-3 p-3.5 rounded-xl border-2 border-brand-200 bg-gradient-to-r from-brand-50 to-white">
                <span className="w-10 h-10 rounded-full flex items-center justify-center flex-shrink-0" style={{ background: "linear-gradient(160deg,#5E95EA,#0050C8)" }}>
                  <Gift size={17} className="text-white" />
                </span>
                <div className="flex-1 min-w-0">
                  <p className="text-[13px] font-extrabold" style={{ color: BROWN }}>{channel.offLinkText || "이벤트 바로가기"}</p>
                  <p className="text-[11px] text-gray-400 mt-0.5">채널 이벤트를 확인해보세요</p>
                </div>
                <ExternalLink size={14} style={{ color: GOLD }} />
              </a>
            )}
            {specialProducts.map(lp => {
              const dp = Math.round(((lp.product.basePrice - (lp.livePrice as number)) / lp.product.basePrice) * 100);
              return (
                <Link key={lp.id} href={productUrl(lp.product.id)} className="flex items-center gap-3 p-3 rounded-xl border border-brand-100 bg-white">
                  <ProductImage src={lp.product.thumbnail} alt="" className="w-12 h-12 rounded-lg object-cover border border-brand-100 flex-shrink-0" />
                  <div className="flex-1 min-w-0">
                    <p className="text-[11.5px] text-gray-600 truncate">{lp.product.name}</p>
                    <p className="text-[13px] font-extrabold mt-0.5" style={{ color: BROWN }}>
                      <span className="mr-1" style={{ color: "#ff3b5c" }}>{dp}%</span>
                      {(lp.livePrice as number).toLocaleString()}원
                    </p>
                  </div>
                  <span className="text-[9px] font-bold px-2 py-1 rounded-full flex-shrink-0" style={{ backgroundColor: THEME, color: readableTextOn(THEME) }}>라이브 특가</span>
                </Link>
              );
            })}
          </div>
        )}
      </BottomSheet>

      {/* ═══ 공유 모달 ═══ */}
      <BottomSheet isOpen={showShare} title="채널 공유하기" icon={<Share2 size={15} style={{ color: GOLD }} />} onClose={() => setShowShare(false)}>
        <div className="text-center pb-2">
          <div className="w-12 h-12 mx-auto mb-2 rounded-full flex items-center justify-center" style={{ backgroundColor: "rgba(0,80,200,0.12)" }}>
            <Share2 size={22} style={{ color: GOLD }} />
          </div>
          <p className="text-[12px] text-gray-400 mb-4">라이브 채널을 친구에게 알려주세요!</p>
          <div className="bg-brand-50 rounded-xl p-3 flex items-center gap-2 mb-3 border border-brand-100">
            <span className="flex-1 text-[11px] text-gray-500 truncate text-left">{shareUrl}</span>
            <button onClick={handleCopyUrl} className="flex-shrink-0 px-3 py-1.5 text-[11px] font-bold rounded-lg flex items-center gap-1 shadow-sm" style={{ backgroundColor: "#e8f1ff", color: "#0050C8", boxShadow: "inset 0 0 0 1px #c9dcfb" }}>
              <Copy size={11} /> 복사
            </button>
          </div>
          {typeof navigator !== "undefined" && typeof navigator.share === "function" && (
            <button onClick={handleNativeShare} className="w-full py-3 rounded-xl text-[13px] font-bold text-white flex items-center justify-center gap-2" style={{ backgroundColor: "#e8f1ff", color: "#0050C8", boxShadow: "inset 0 0 0 1px #c9dcfb" }}>
              <Share2 size={14} /> 다른 앱으로 공유
            </button>
          )}
        </div>
      </BottomSheet>

      {/* ═══ 마이페이지 바텀시트 ═══ */}
      <BottomSheet isOpen={showMyPage} title="마이페이지" icon={<User size={15} style={{ color: GOLD }} />} onClose={() => setShowMyPage(false)} maxHeight="85vh">
        {!channel.isLoggedIn ? (
          <div className="py-8 text-center">
            <User size={34} className="text-brand-300 mx-auto" />
            <p className="text-[13px] font-bold mt-3" style={{ color: BROWN }}>로그인이 필요해요</p>
            <p className="text-[11px] text-gray-400 mt-1">로그인 후 마이페이지를 이용해보세요</p>
            <Link
              href={`/auth/login?callbackUrl=${channelUrl}`}
              className="inline-block mt-4 px-6 py-2.5 rounded-full text-[12px] font-bold shadow-sm"
              style={{ backgroundColor: "#e8f1ff", color: "#0050C8", boxShadow: "inset 0 0 0 1px #c9dcfb" }}
            >
              로그인 하러가기
            </Link>
          </div>
        ) : myOverviewLoading ? (
          <SheetLoading />
        ) : myOverview ? (
          <div className="space-y-4 pb-2">
            {/* 프로필 */}
            <div className="flex items-center gap-3 p-4 rounded-2xl bg-brand-50/60 border border-brand-100">
              <div className="w-12 h-12 rounded-full bg-brand-200 flex items-center justify-center overflow-hidden flex-shrink-0">
                {myOverview.user.avatar ? (
                  <img src={myOverview.user.avatar} alt="" className="w-full h-full object-cover" referrerPolicy="no-referrer" />
                ) : (
                  <span className="text-[18px] font-bold" style={{ color: BROWN }}>{myOverview.user.name.charAt(0)}</span>
                )}
              </div>
              <div className="flex-1 min-w-0">
                <p className="text-[15px] font-extrabold" style={{ color: BROWN }}>{myOverview.user.name}</p>
                {myOverview.user.email && !myOverview.user.email.endsWith("@no-email.local") && (
                  <p className="text-[11px] text-gray-400 truncate">{myOverview.user.email}</p>
                )}
              </div>
              <Link href="/my/settings" onClick={() => setShowMyPage(false)} className="w-8 h-8 rounded-full bg-brand-100 flex items-center justify-center flex-shrink-0">
                <ChevronRight size={14} style={{ color: BROWN }} />
              </Link>
            </div>
            {/* 요약 수치 */}
            <div className="grid grid-cols-4 gap-2">
              {([
                { label: "주문", count: myOverview.counts.orders, href: "/my/orders" },
                { label: "리뷰", count: myOverview.counts.reviews, href: "/my/reviews" },
                { label: "찜", count: myOverview.counts.wishlists, href: "/my/wishlist" },
                { label: "장바구니", count: cartCount, href: "/cart" },
              ] as { label: string; count: number; href: string }[]).map(item => (
                <Link key={item.label} href={item.href} onClick={() => setShowMyPage(false)} className="flex flex-col items-center p-3 rounded-xl bg-white border border-brand-100">
                  <span className="text-[16px] font-extrabold" style={{ color: BROWN }}>{item.count}</span>
                  <span className="text-[10px] text-gray-400 mt-0.5 text-center leading-tight">{item.label}</span>
                </Link>
              ))}
            </div>
            {/* 바로가기 메뉴 */}
            <div className="grid grid-cols-2 gap-2">
              {([
                { label: "주문내역", href: "/my/orders", Icon: Package },
                { label: "장바구니", href: "/cart", Icon: ShoppingCart },
                { label: "찜한 상품", href: "/my/wishlist", Icon: Heart },
                { label: "마이페이지 전체", href: "/my", Icon: User },
              ] as { label: string; href: string; Icon: React.ElementType }[]).map(item => (
                <Link key={item.label} href={item.href} onClick={() => setShowMyPage(false)}
                  className="flex items-center gap-2 p-3 rounded-xl bg-white border border-brand-100"
                >
                  <item.Icon size={14} style={{ color: GOLD }} />
                  <span className="text-[12px] font-bold flex-1 min-w-0 truncate" style={{ color: BROWN }}>{item.label}</span>
                  <ChevronRight size={12} className="flex-shrink-0 text-gray-300" />
                </Link>
              ))}
            </div>
            {/* 최근 주문 미리보기 */}
            {myOverview.orders.length > 0 && (
              <div>
                <p className="text-[12px] font-bold mb-2" style={{ color: BROWN }}>최근 주문</p>
                <div className="space-y-2">
                  {myOverview.orders.slice(0, 2).map((o: any) => (
                    <Link key={o.id} href="/my/orders" onClick={() => setShowMyPage(false)}
                      className="flex items-center justify-between p-3 rounded-xl bg-white border border-brand-100"
                    >
                      <div className="flex-1 min-w-0">
                        <p className="text-[12px] font-bold truncate" style={{ color: BROWN }}>
                          {o.items[0]?.productName || "주문 상품"}
                          {o.items.length > 1 && <span className="text-gray-400 font-normal"> 외 {o.items.length - 1}건</span>}
                        </p>
                        <p className="text-[10px] text-gray-400 mt-0.5">{new Date(o.createdAt).toLocaleDateString("ko-KR")}</p>
                      </div>
                      <p className="text-[12px] font-extrabold flex-shrink-0 ml-2" style={{ color: BROWN }}>{o.finalAmount.toLocaleString()}원</p>
                    </Link>
                  ))}
                </div>
              </div>
            )}
          </div>
        ) : (
          <SheetEmpty message="정보를 불러올 수 없어요" />
        )}
      </BottomSheet>

      {/* ═══ 장바구니 바텀시트 ═══ */}
      <BottomSheet isOpen={showCart} title="장바구니" icon={<ShoppingCart size={15} style={{ color: GOLD }} />} onClose={() => setShowCart(false)}>
        {cartFetching ? (
          <SheetLoading />
        ) : cartNeedLogin ? (
          <div className="py-8 text-center">
            <User size={34} className="text-brand-300 mx-auto" />
            <p className="text-[13px] font-bold mt-3" style={{ color: BROWN }}>로그인이 필요해요</p>
            <p className="text-[11px] text-gray-400 mt-1">로그인하고 장바구니를 확인해보세요</p>
            <Link href={`/auth/login?callbackUrl=${channelUrl}`} className="inline-block mt-4 px-6 py-2.5 rounded-full text-[12px] font-bold shadow-sm" style={{ backgroundColor: "#e8f1ff", color: "#0050C8", boxShadow: "inset 0 0 0 1px #c9dcfb" }}>
              로그인 하러가기
            </Link>
          </div>
        ) : cartItems.length === 0 ? (
          <SheetEmpty message="장바구니가 비어있습니다" sub="라이브 상품을 담아보세요!" />
        ) : (
          <>
            <div>
              {cartItems.map(item => {
                const price = item.livePrice ?? item.variant?.price ?? item.product.basePrice;
                return (
                  <div key={item.id} className="flex items-center gap-3 p-3 border-b border-brand-50">
                    <div className="w-14 h-14 rounded-xl overflow-hidden flex-shrink-0 bg-brand-50">
                      <ProductImage src={item.product.thumbnail} alt="" className="w-full h-full object-cover" />
                    </div>
                    <div className="flex-1 min-w-0">
                      <p className="text-[12.5px] font-bold truncate" style={{ color: BROWN }}>{item.product.name}</p>
                      {item.variant && <p className="text-[10px] text-gray-400 mt-0.5">{item.variant.name}</p>}
                      <p className="text-xs">{(item.variant?.stock ?? item.product.stock)>0 ? "남은 수량 "+(item.variant?.stock ?? item.product.stock)+"개" : "품절"}</p>
                      <p className="text-[13px] font-extrabold mt-0.5" style={{ color: GOLD }}>{price.toLocaleString()}원</p>
                    </div>
                    <span className="text-[12px] text-gray-400 flex-shrink-0">×{item.quantity}</span>
                  </div>
                );
              })}
            </div>
            <div className="pt-4">
              <div className="flex justify-between mb-3 text-[13px]">
                <span className="text-gray-500 font-medium">총 {cartCount}개</span>
                <span className="font-extrabold" style={{ color: BROWN }}>
                  {cartItems.reduce((s: number, i: any) => s + (i.livePrice ?? i.variant?.price ?? i.product.basePrice) * i.quantity, 0).toLocaleString()}원
                </span>
              </div>
              <Link
                href="/cart"
                onClick={() => setShowCart(false)}
                className="w-full py-3 rounded-xl text-[13px] font-bold text-center block"
                style={{ backgroundColor: "#e8f1ff", color: "#0050C8", boxShadow: "inset 0 0 0 1px #c9dcfb" }}
              >
                장바구니 전체보기
              </Link>
            </div>
          </>
        )}
      </BottomSheet>

      {/* ═══ 토스트 ═══ */}
      {toast && (
        <div className="fixed top-5 left-1/2 -translate-x-1/2 z-[90] animate-toast-in">
          <div className="text-white text-[12.5px] font-bold px-5 py-3 rounded-full shadow-xl flex items-center gap-2" style={{ backgroundColor: BROWN }}>
            <CheckCircle size={14} style={{ color: HONEY }} />
            {toast}
          </div>
        </div>
      )}

      <style jsx global>{`
        @keyframes toast-in {
          0% { opacity: 0; transform: translate(-50%, -16px); }
          100% { opacity: 1; transform: translate(-50%, 0); }
        }
        .animate-toast-in { animation: toast-in 0.25s ease-out; }
        @keyframes pulse-slow {
          0%, 100% { transform: scale(1); }
          50% { transform: scale(1.04); }
        }
        .animate-pulse-slow { animation: pulse-slow 2s ease-in-out infinite; }
        /* TV 스태틱 노이즈 애니메이션 */
        @keyframes staticNoise {
          0%   { background-position: 0px 0px; }
          10%  { background-position: -50px -30px; }
          20%  { background-position: 30px -60px; }
          30%  { background-position: -70px 45px; }
          40%  { background-position: 60px 75px; }
          50%  { background-position: -20px -90px; }
          60%  { background-position: 90px 20px; }
          70%  { background-position: -90px -55px; }
          80%  { background-position: 45px 90px; }
          90%  { background-position: -40px 60px; }
          100% { background-position: 0px 0px; }
        }
        @keyframes staticNoise2 {
          0%   { background-position: 100px 50px; }
          14%  { background-position: 30px 120px; }
          28%  { background-position: -80px 20px; }
          42%  { background-position: 70px -80px; }
          57%  { background-position: -30px 70px; }
          71%  { background-position: 120px -30px; }
          85%  { background-position: -100px 90px; }
          100% { background-position: 100px 50px; }
        }
        @keyframes tvBlink {
          0%, 49%, 100% { opacity: 1; }
          50%, 99% { opacity: 0.25; }
        }
      `}</style>
    </div>
  );
}

// ─── 바텀시트 공통 컴포넌트 ───
function BottomSheet({ title, icon, onClose, children, maxHeight = "80vh", isOpen = true }: {
  title: string; icon?: React.ReactNode; onClose: () => void; children: React.ReactNode; maxHeight?: string; isOpen?: boolean;
}) {
  return (
    <>
      {/* 배경 오버레이 */}
      <div
        className="fixed inset-0 z-[79] bg-black/45"
        style={{
          opacity: isOpen ? 1 : 0,
          pointerEvents: isOpen ? 'auto' : 'none',
          transition: 'opacity 0.3s',
        }}
        onClick={onClose}
      />
      {/* 바텀시트 본체: 정중앙 아래에서 수직으로 올라옴 */}
      <div
        style={{
          position: 'fixed',
          bottom: 0,
          left: '50%',
          transform: isOpen ? 'translateX(-50%) translateY(0)' : 'translateX(-50%) translateY(100%)',
          transition: 'transform 0.3s ease-out',
          width: '100%',
          maxWidth: '480px',
          zIndex: 80,
          backgroundColor: '#fff',
          borderRadius: '1.5rem 1.5rem 0 0',
          borderTop: `4px solid ${HONEY}`,
          maxHeight,
          display: 'flex',
          flexDirection: 'column',
        }}
      >
        <div className="flex justify-center pt-2.5 pb-1"><div className="w-10 h-1 rounded-full bg-brand-100" /></div>
        <div className="px-5 py-2 flex items-center justify-between">
          <h3 className="flex items-center gap-1.5 text-[15px] font-extrabold" style={{ color: BROWN }}>
            {icon} {title}
          </h3>
          <button onClick={onClose} className="w-8 h-8 rounded-full bg-brand-50 flex items-center justify-center">
            <X size={16} style={{ color: GOLD }} />
          </button>
        </div>
        <div className="flex-1 overflow-y-auto px-5 pb-6 pt-1">{children}</div>
      </div>
    </>
  );
}

function SheetLoading() {
  return (
    <div className="py-10 flex flex-col items-center gap-2">
      <Loader2 size={22} className="animate-spin" style={{ color: GOLD }} />
      <p className="text-[12px] text-gray-300">불러오는 중...</p>
    </div>
  );
}

function SheetEmpty({ message, sub }: { message: string; sub?: string }) {
  return (
    <div className="py-8 text-center">
      <Package size={34} className="text-brand-200 mx-auto" />
      <p className="text-[13px] font-bold text-gray-400 mt-3">{message}</p>
      {sub && <p className="text-[11px] text-gray-300 mt-1">{sub}</p>}
    </div>
  );
}
