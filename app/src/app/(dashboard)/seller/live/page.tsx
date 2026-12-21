"use client";

import { roomFetch } from "@/lib/live/roomClient";
import LiveShareSloganField from "@/components/seller/live/LiveShareSloganField";
import { liveRoomPath, liveShareCard, liveSharePath, normalizeLiveSlogan, shareLiveChannelOnKakao } from "@/lib/live/share";
import LiveRoomLinks from "@/components/live/LiveRoomLinks";
import { useHostRoom, useRoomLinks } from "@/components/live/useHostRoom";
import { useRouter } from "next/navigation";
import { hostRoomPath } from "@/lib/live/roomClient";
import LiveRoomTitle from "@/components/live/LiveRoomTitle";

import ChannelAppearancePicker, { PersonalLiveNotice } from "@/components/live/ChannelAppearancePicker";
import LiveMarginDesignPicker from "@/components/seller/LiveMarginDesignPicker";
import { LIVE_SITE_DEFAULTS, readableTextOn, type LiveSiteSettings } from "@/lib/liveSiteSettings";
import { CREW_LABEL } from "@/lib/accountLabels";

import ProductImage from "@/components/shared/ProductImage";
import IntegrationNotice from "@/components/shared/IntegrationNotice";
import SimulcastToggle from "@/components/shortform/SimulcastToggle";
import NoImagePlaceholder from "@/components/shared/NoImagePlaceholder";
import { Icon } from '@/components/shared/Icon';
import { useState, useEffect, useCallback, useRef } from "react";
import {Radio, Play, Square, X, Loader2, Clock, CheckCircle, MonitorPlay, Image as ImageIcon, Hash, GripVertical, Bot, Settings, Palette, Globe, Link, Save, Type, AlignLeft, Gamepad2, Disc3, Network, Ticket, Zap, HelpCircle, BarChart3, Target, Package, ListOrdered, Monitor} from 'lucide-react';
import { GAME_TYPE_META, usesParticipants, type GameTypeId } from "@/lib/gameTypes";
import ImageUploader from "@/components/shared/ImageUploader";
import ChatBotManager from "@/components/seller/ChatBotManager";
import LiveChatManager from "@/components/seller/LiveChatManager";
import {GetApp, PairPanel} from "@/components/seller/klive/Connect";
import dynamic from "next/dynamic";
const StudioEditor=dynamic(()=>import("@/components/seller/klive/Editor"),{ssr:false,loading:()=> <p className="py-6 text-sm">편집기를 여는 중입니다.</p>});
import RoomEffectPanel from "@/components/seller/RoomEffectPanel";
import PurchaseOverlayPanel from "@/components/seller/PurchaseOverlayPanel";
import HexNumBadge from "@/components/shared/HexNumBadge";
import ScheduledTimePicker, { formatScheduled } from "@/components/shared/ScheduledTimePicker";
import { useAppDialog } from "@/components/shared/AppDialog";
import { useFeatureFlags } from "@/components/shared/FeatureFlagsProvider";
import Pagination, { usePagination } from "@/components/shared/Pagination";
import { copyText } from "@/lib/clipboard";
import { Button, buttonClass } from "@/components/ui/Button";
import { Modal as UiModal, ModalActions } from "@/components/ui/Modal";
import { PageHeader } from "@/components/ui/PageHeader";
import { StatusBadge } from "@/components/ui/StatusBadge";
import { Tabs } from "@/components/ui/Tabs";
import { Switch } from "@/components/ui/Switch";
import { EmptyState as UiEmptyState, LoadingState } from "@/components/ui/States";
import { useToast } from "@/components/ui/Toast";
import { LivePointChargeButton, LivePointChargeReturnNotice } from "@/components/shared/LivePointCharge";
import { getLiveStatus, getGameStatus } from "@/lib/statusLabels";
import { formatPrice, fmtDateTime, fmtTime } from "@/lib/format";
import { detectLivePlatform, PLATFORM_COLOR, PLATFORM_LABEL } from "@/lib/livePlatform";
import ChannelLinkPanel from "@/components/seller/live/ChannelLinkPanel";
import QuickLiveProductModal, { type QuickCreatedProduct } from "@/components/seller/live/QuickLiveProductModal";
import LiveProductControls from "@/components/seller/live/LiveProductControls";
import LivePauseControls from "@/components/seller/live/LivePauseControls";
import LiveNoticePanel from "@/components/seller/live/LiveNoticePanel";
import LiveInfoEditModal from "@/components/seller/live/LiveInfoEditModal";
import { useLiveProductEvents } from "@/lib/live/useLiveProductEvents";
import { useLiveScreenWakeLock } from "@/lib/live/useLiveScreenWakeLock";

interface LiveStream {
  sellerId: string;
  id: string; title: string; shareSlogan: string | null; description: string | null; thumbnailImage: string | null;
  status: "SCHEDULED" | "LIVE" | "ENDED" | "CANCELLED";
  scheduledAt: string | null; startedAt: string | null; endedAt: string | null;
  vodUrl: string | null; shareCode: string; viewerCount: number; peakViewerCount: number;
  likeCount: number; isVodSaved: boolean; kakaoNotified: boolean;
  isPaused?: boolean;
  showPastInShop?: boolean;
  ytChatForward?: boolean;
  fbChatForward?: boolean; fbLastError?: string | null;
  rtmpUrl: string | null; streamKey: string | null;
  platform: "YOUTUBE" | "FACEBOOK" | "INSTAGRAM" | "TIKTOK" | "IVS" | null;
  externalUrl: string | null;
  products: any[]; _count: { chatMessages: number; products: number };
}

const PLATFORM_OPTIONS = [
  { id: "YOUTUBE", label: "YouTube", color: "#FF0000", placeholder: "https://youtube.com/live/..." },
  { id: "FACEBOOK", label: "Facebook", color: "#1877F2", placeholder: "https://facebook.com/.../videos/..." },
  { id: "INSTAGRAM", label: "Instagram", color: "#E4405F", placeholder: "https://instagram.com/..." },
  { id: "TIKTOK", label: "TikTok", color: "#111111", placeholder: "https://tiktok.com/@.../live" },
  // 자체 송출(Amazon IVS) — 모든 라이브 셀러에게 노출, 포인트가 있어야 방송 가능
  { id: "IVS", label: "K LIVE BOX 송출", color: "#1F66D6", placeholder: "" },
] as const;

// OBS/PRISM → YouTube 송출용 고정 RTMP 서버 주소 (B방식)
const YOUTUBE_RTMP_URL = "rtmp://a.rtmp.youtube.com/live2";

// 자체 송출(IVS) 정보 — /api/seller/live/ivs
type IvsInfo = {
  appActive?: boolean;
  configured: boolean;
  enabled: boolean;
  channel: { ingestUrl: string; streamKey: string; playbackUrl: string } | null;
  channelError: string | null;
  stream?: { live: boolean; viewerCount?: number; health?: string | null; startTime?: string | null; error?: string } | null;
  points?: IvsPoints | null;
};
type IvsPoints = {
  balance: number;
  alert?: { revokedAt: number | null; newKeyAt: number | null; lowWarnedAt: number | null; minutesLeft: number | null; keyChangedAt?: number | null } | null;
  minStartPoints: number;
  guide: { inputPerHour: number; perViewerHour: number };
  recent: { id: string; type: string; amount: number; balanceAfter: number; periodStart: string | null; periodEnd: string | null; inputSeconds: number; deliveredSeconds: number; createdAt: string }[];
  // 2026-12-19 미납·남은 방송 가능 시간(방송실 관리 화면 전용)
  status?: { balance: number; debt: number; debtSince: string | null; minutesLeft: number | null; perHour: number; minStartPoints: number; live: boolean } | null;
};
const fmtPoint = (n: number) => `${Math.floor(n).toLocaleString()}P`;

// 자체 송출 포인트 잔액·예상 차감 안내 (생성 폼·송출 설정 공용)
function IvsPointSummary({ points, compact = false }: { points: IvsPoints; compact?: boolean }) {
  const low = points.balance < points.minStartPoints;
  const hours = points.guide.inputPerHour > 0 ? points.balance / points.guide.inputPerHour : 0;
  return (
    <div className={`rounded-xl border p-3 ${points.balance <= 0 ? "bg-red-50 border-red-200" : low ? "bg-brand-50 border-brand-200" : "bg-white border-brand-100"}`}>
      <div className="flex items-baseline justify-between gap-2">
        <p className="text-[11px] font-bold text-gray-700">자체 송출 포인트</p>
        <p className={`text-sm font-bold ${points.balance <= 0 ? "text-red-600" : low ? "text-brand-700" : "text-gray-900"}`}>{fmtPoint(points.balance)}</p>
      </div>
      <p className="text-[10px] text-gray-500 mt-1 leading-relaxed">
        송출 1시간당 약 {fmtPoint(points.guide.inputPerHour)} + 시청자 1명이 1시간 볼 때마다 약 {fmtPoint(points.guide.perViewerHour)} 차감
        {points.balance > 0 && ` · 시청자 없이 약 ${hours >= 1 ? `${Math.floor(hours)}시간` : `${Math.floor(hours * 60)}분`} 송출 가능`}
      </p>
      {!compact && (
        <p className="text-[10px] text-gray-400 mt-0.5 leading-relaxed">
          OBS 송출을 켜 둔 시간은 라이브 시작 전·종료 후에도 차감되니 방송이 끝나면 OBS 송출도 꺼 주세요.
        </p>
      )}
      {low && (
        <div className="mt-2 rounded-lg bg-white border border-red-200 p-2.5" data-testid="ivs-point-charge-notice">
          <p className="text-[12px] font-bold text-red-600">포인트를 충전해 주세요</p>
          <p className="text-[11px] text-gray-600 mt-0.5 leading-relaxed">
            {points.balance <= 0
              ? "자체 송출 포인트가 없어 지금은 방송할 수 없어요."
              : `자체 송출을 시작하려면 최소 ${fmtPoint(points.minStartPoints)}가 필요해요.`}
            {(points.status?.debt ?? 0) > 0 && ` 미납 ${points.status!.debt.toLocaleString()}P가 있어 결제(충전)하면 미납이 먼저 빠져요.`}
            {" "}카드로 바로 충전하거나, 계좌 입금으로 본사에 충전을 요청할 수 있어요.
          </p>
          <ChargeRequestButton kind={(points.status?.debt ?? 0) > 0 ? "debt" : "charge"} className="inline-block mt-1.5 text-[11px] font-bold text-brand-700 underline" />
        </div>
      )}
    </div>
  );
}

interface Product {
  id: string; name: string; thumbnail: string | null; basePrice: number;
  comparePrice: number | null; brandName: string | null; categoryName: string | null;
  isOwn?: boolean;
}


type PendingCoupon = { code: string; discountType: "PERCENT" | "AMOUNT"; discountValue: string; minOrderAmount: string; validDays: string; maxCount: string };

function broadcastPath(live: LiveStream) {
  return live.status === "LIVE" ? liveRoomPath(live.sellerId, "channel") : liveSharePath(live.shareCode, "channel");
}

export default function SellerLivePage() {
  const hostRoom = useHostRoom();
  // 뒤로가기 직전 시작된 조회도 이 화면을 연 방송실의 권한으로 마무리한다.
  const scope = hostRoom?.slot.sellerId || "";
  const requestRoom = useCallback((input: string, init?: RequestInit) => roomFetch(input, init, scope), [scope]);
  const router = useRouter();
  const { appAlert, appConfirm } = useAppDialog();
  const toast = useToast();
  const { liveCommerce: FEATURE_LIVE_COMMERCE } = useFeatureFlags();
  const [lives, setLives] = useState<LiveStream[]>([]);
  const [roomId, setRoomId] = useState(hostRoom?.slot.sellerId || "");
  const [roomTitle, setRoomTitle] = useState(hostRoom?.title || "");
  const [loading, setLoading] = useState(true);
  const [products, setProducts] = useState<Product[]>([]);
  const [creating, setCreating] = useState(false);
  const [actionLoading, setActionLoading] = useState<string | null>(null);

  // Modal states
  const [showCreate, setShowCreate] = useState(false);
  // 방송 방식: 바로 방송(예정 시간 없음, 생성 후 "시작" 버튼) / 예약 방송(날짜·시간 지정 → 셀러샵·시청 페이지에 예정으로 노출)
  const [scheduleMode, setScheduleMode] = useState<"now" | "reserve">("now");
  const [showDetail, setShowDetail] = useState<string | null>(null);
  const [showChatManager, setShowChatManager] = useState<string | null>(null);
  // OBS/PRISM 송출 설정 모달 (B방식 — YouTube 라이브)
  const [showStreamSetup, setShowStreamSetup] = useState<string | null>(null);
  // 방송 정보 수정(제목·소개·슬로건·예약 시간, 2026-12-17)
  const [showEditInfo, setShowEditInfo] = useState<string | null>(null);
  const [overlayTab,setOverlayTab] = useState(0);
  type LiveTab = "live" | "vod" | "channels" | "bot" | "overlay" | "settings";
  const [personalTab, setPersonalTab] = useState<LiveTab>("live");
  const activeTab = hostRoom ? hostRoom.panel as LiveTab : personalTab;
  const setActiveTab = (tab: LiveTab) => {
    if (hostRoom) router.push(hostRoomPath(hostRoom.hostType, hostRoom.slot.sellerId, tab));
    else setPersonalTab(tab);
  };
  // 2026-12-08 2차: 채널 방송실 번호(방송실 1 = 채널 스튜디오). 2번 이후 방송실은 채널 연동·챗봇·사이트 설정을 스튜디오에서 한 번에 한다
  const [legacyRoomNo, setChannelRoomNo] = useState(0);
  const channelRoomNo = hostRoom?.slot.slotNo ?? legacyRoomNo;
  useEffect(() => {
    requestRoom("/api/live-channel/me", { cache: "no-store" })
      .then((r) => (r.ok ? r.json() : null))
      .then((j) => setChannelRoomNo(Number(j?.slot?.slotNo) || 0))
      .catch(() => setChannelRoomNo(0));
  }, []);
  const studioOnlyTabs = channelRoomNo > 1;

  // Create form
  const [form, setForm] = useState({
    title: "", shareSlogan: "", description: "", thumbnailImage: "", scheduledAt: "",
    selectedProducts: [] as string[], livePrices: {} as Record<string, string>,
    // 방송 방식(2026-11-30): link = 링크로 연결(YouTube·Facebook 등, 링크로 자동 구분) / ivs = 자체 송출
    liveMode: "link" as "link" | "ivs",
    // 링크 없이 만들 때(방송 전) 어디에서 방송하는지 — 시작 후 그쪽 방송을 찾아 자동 연결
    waitPlatform: null as "YOUTUBE" | "FACEBOOK" | null,
    externalUrl: "",
    // YouTube 연동 방식: "url" | "channel"
    youtubeMode: "url" as "url" | "channel",
    youtubeChannelInput: "",
    // B방식: OBS/PRISM 송출용 YouTube 스트림 키 (선택 입력)
    youtubeStreamKey: "",
  });

  // YouTube API 상태
  const [youtubeApiEnabled, setYoutubeApiEnabled] = useState<boolean | null>(null);
  const [ytDetecting, setYtDetecting] = useState(false);
  const [ytDetectError, setYtDetectError] = useState("");
  // YouTube OAuth 연결 상태 (B방식 자동 감지·봇 채팅 전송용)
  const [ytOauth, setYtOauth] = useState<{ connected: boolean; channelTitle: string | null } | null>(null);
  // Facebook 페이지 연결 상태(방송 만들기·자동 연결용, 2026-11-30)
  const [fbConn, setFbConn] = useState<{ connected: boolean; pageName: string | null } | null>(null);
  const [fbDetecting, setFbDetecting] = useState(false);
  const [fbDetectError, setFbDetectError] = useState("");
  // 채널 연동 탭(YouTube·Facebook) — 어느 쪽을 열지, Facebook 로그인에서 돌아온 결과
  const [channelTab, setChannelTab] = useState<"youtube" | "facebook">("youtube");
  const [fbResult, setFbResult] = useState<string | null>(null);
  // 설명 팝업
  const [showYoutubeHelpA, setShowYoutubeHelpA] = useState(false);
  const [showYoutubeHelpB, setShowYoutubeHelpB] = useState(false);

  const [createStep, setCreateStep] = useState<1 | 2 | 3 | 4>(1);
  // 2026-12-08 K 라이브 박스: 파트너·에이전시 채널 방송실에서 만들 때 진행 셀러(없으면 "")
  const [appearSellerId, setAppearSellerId] = useState("");
  const [productTab, setProductTab] = useState<"own" | "brick">("own");
  // 직접 등록한 상품이 없고 담은 본사 상품만 있으면 처음부터 본사 상품 탭을 보여 준다(빈 탭으로 오해하지 않게).
  const tabAutoPicked = useRef(false);
  useEffect(() => {
    if (tabAutoPicked.current || products.length === 0) return;
    tabAutoPicked.current = true;
    if (!products.some((p) => p.isOwn)) setProductTab("brick");
  }, [products]);

  const [quickCreate, setQuickCreate] = useState(false);

  // Expose product (노출 상품 관리)
  const [exposedProductId, setExposedProductId] = useState<string | null>(null);
  const [exposingLoading, setExposingLoading] = useState(false);

  // SNS 라이브 연동 노출 여부 (관리자 사이트관리 토글, 기본값 true)
  const [enableSnsLive, setEnableSnsLive] = useState(true);
  // 자체 송출(IVS) 채널·포인트 정보 — 2026-12-15부터 모든 라이브 셀러가 enabled. 켜져 있으면 플랫폼 선택지에 "K 라이브 박스 송출"이 나온다.
  const [ivsInfo, setIvsInfo] = useState<IvsInfo | null>(null);
  // 2026-12-08 첫 화면 속도: 라이브 목록(/api/live)을 먼저 받고, 설정·연동 상태 조회는 목록이 뜬 뒤에 보낸다.
  //   (예전에는 11개 요청이 한꺼번에 나가 서버에서 서로 기다리느라 목록이 늦게 떴다)
  const loadIvsInfo = useCallback(() => {
    requestRoom("/api/seller/live/ivs").then(r => r.json()).then(d => setIvsInfo(d)).catch(() => setIvsInfo(null));
  }, []);
  useEffect(() => {
    if (loading) return;
    loadIvsInfo();
  }, [loading, loadIvsInfo]);
  const ivsEnabled = ivsInfo?.enabled !== false;
  // 방송 방식: 둘 다 쓸 수 있으면 셀러가 고른 값, 하나만 되면 그것
  const liveModeEff: "link" | "ivs" = enableSnsLive && ivsEnabled ? form.liveMode : enableSnsLive ? "link" : ivsEnabled ? "ivs" : "link";
  // 링크로 서비스 자동 구분 → 만들 방송의 플랫폼
  const linkPlatform = detectLivePlatform(form.externalUrl);
  const createPlatform: string | null = liveModeEff === "ivs" && ivsEnabled
    ? "IVS"
    : !enableSnsLive ? null : linkPlatform ?? (form.externalUrl.trim() ? null : form.waitPlatform);
  // 샵관리 수동 라이브 상태 (충돌 팝업 조건)
  const [shopManualLive, setShopManualLive] = useState(false);

  // 라이브 시작 확인 팝업 (충돌 여부에 따라 안내 문구 변경)
  const [startPrompt, setStartPrompt] = useState<{ liveId: string; conflict: boolean; replaceLiveId?: string; ivs?: boolean } | null>(null);
  const [startProcessing, setStartProcessing] = useState(false);

  // 알림톡 연동 안됨 경고 모달
  const [alimtalkWarnMsg, setAlimtalkWarnMsg] = useState<string | null>(null);

  // 라이브 쿠폰 관리
  const [showCoupon, setShowCoupon] = useState<string | null>(null);

  // 게임 관리 모달
  const [showGameManager, setShowGameManager] = useState<string | null>(null);

  // 새 라이브 생성 시 pending 쿠폰 목록
  const [pendingCoupons, setPendingCoupons] = useState<PendingCoupon[]>([]);
  const [showCouponForm, setShowCouponForm] = useState(false);
  const [couponDraft, setCouponDraft] = useState<PendingCoupon>({ code: "", discountType: "PERCENT", discountValue: "", minOrderAmount: "", validDays: "7", maxCount: "" });

  const [lastUpdated, setLastUpdated] = useState("");
  const [livesFailed, setLivesFailed] = useState(false);
  const [productsFailed, setProductsFailed] = useState(false);
  const fetchLives = useCallback(async () => {
    try {
      const res = await requestRoom("/api/live", { cache: "no-store" });
      const data = await res.json();
      if (!res.ok || !Array.isArray(data.lives)) throw new Error();
      setRoomId(data.roomId);
      setRoomTitle(data.roomTitle ?? "");
      setLives(data.lives);
      setLivesFailed(false);
      setLastUpdated(new Date().toLocaleTimeString("ko-KR"));
    } catch { setLivesFailed(true); } finally { setLoading(false); }
  }, []);

  const fetchProducts = useCallback(async () => {
    try {
      const res = await requestRoom("/api/live/products", { cache: "no-store" });
      const data = await res.json();
      if (!res.ok || !Array.isArray(data.products)) throw new Error();
      setProducts(data.products);
      setProductsFailed(false);
    } catch { setProductsFailed(true); }
  }, []);

  useEffect(() => { fetchLives(); }, [fetchLives]);
  // 상품 목록은 새 라이브 만들기·상품 관리에서만 쓰므로 라이브 목록이 뜬 뒤에 받는다
  useEffect(() => { if (!loading) fetchProducts(); }, [loading, fetchProducts]);

  // 진행 중(LIVE)인 라이브가 있을 때만 30초마다 목록을 새로 불러온다 (시청자·좋아요·채팅 수 갱신).
  // 목록(lives)만 바꾸므로 열려 있는 모달의 입력값(폼·상품관리·채팅 입력)에는 영향이 없다.
  const runningLive = lives.find(l => l.status === "LIVE");
  useLiveProductEvents(runningLive?.shareCode, fetchLives);
  // 방송 중에는 셀러 방송실 휴대폰 화면도 꺼지지 않게(2026-12-16)
  useLiveScreenWakeLock(!!runningLive);
  const hasLiveNow = !!runningLive;
  useEffect(() => {
    if (!hasLiveNow) return;
    const interval = setInterval(() => { fetchLives(); }, 30000);
    return () => clearInterval(interval);
  }, [hasLiveNow, fetchLives]);

  // 공유 링크 표시용 사이트 주소 (렌더 중 window 접근 대신 마운트 후 설정)
  const [origin, setOrigin] = useState("");
  useEffect(() => { setOrigin(window.location.origin); }, []);

  // SNS 라이브 연동 토글 조회 (관리자 사이트관리). "false"일 때만 외부 플랫폼 섹션 숨김.
  useEffect(() => {
    if (loading) return;
    requestRoom("/api/admin/site-config?key=enableSnsLive")
      .then(r => r.json())
      .then(d => setEnableSnsLive(d?.value !== "false"))
      .catch(() => {});
  }, [loading]);

  // 샵관리 수동 라이브 상태 조회 (충돌 팝업 조건)
  const fetchShopManualLive = useCallback(() => {
    requestRoom("/api/seller/shop")
      .then(r => r.json())
      .then(d => setShopManualLive(Boolean(d?.seller?.isManualLive)))
      .catch(() => {});
  }, []);
  useEffect(() => { if (!loading) fetchShopManualLive(); }, [loading, fetchShopManualLive]);

  // 🤖 AI 챗봇 활성 여부 조회 + 라이브 진행 중 봇 엔진 tick 폴링 (20초 간격)
  const [botEnabled, setBotEnabled] = useState(false);
  const fetchBotEnabled = useCallback(() => {
    requestRoom("/api/seller/chatbot")
      .then(r => r.json())
      .then(d => setBotEnabled(Boolean(d?.config?.enabled)))
      .catch(() => {});
  }, []);
  useEffect(() => { if (!loading) fetchBotEnabled(); }, [loading, fetchBotEnabled]);

  const activeLiveId = runningLive?.id ?? null;
  useEffect(() => {
    if (!botEnabled || !activeLiveId) return;
    const tick = () => {
      requestRoom("/api/live/chatbot", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ liveId: activeLiveId }),
      }).catch(() => {});
    };
    tick();
    const interval = setInterval(tick, 20000);
    return () => clearInterval(interval);
  }, [botEnabled, activeLiveId]);

  // 진행 중인 YouTube 라이브의 실시간 채팅 수집 트리거 (봇 ON/OFF 무관).
  // 서버가 서비스 공용 키로 YouTube 채팅을 폴링해 앱 채팅에 병합 → 방송자/시청자 채팅창에 함께 표시.
  // YouTube 방송 또는 자체 송출(YouTube 동시 송출 중일 수 있음 — 서버가 판단)
  const activeYoutubeLiveId = lives.find(l => l.status === "LIVE" && ((l.platform === "YOUTUBE" && l.externalUrl) || l.platform === "IVS"))?.id ?? null;
  useEffect(() => {
    if (!activeYoutubeLiveId) return;
    const ping = () => {
      requestRoom("/api/live/youtube-sync", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ liveId: activeYoutubeLiveId }),
      }).catch(() => {});
    };
    ping();
    const interval = setInterval(ping, 5000);
    return () => clearInterval(interval);
  }, [activeYoutubeLiveId]);

  // 진행 중인 Facebook 라이브의 댓글 수집 트리거 (2026-11-30) — 서버가 라이브당 한 번만 Facebook 에 묻는다
  const activeFacebookLiveId = lives.find(l => l.status === "LIVE" && l.platform === "FACEBOOK")?.id ?? null;
  useEffect(() => {
    if (!activeFacebookLiveId) return;
    const ping = () => {
      requestRoom("/api/live/facebook-sync", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ liveId: activeFacebookLiveId }),
      }).catch(() => {});
    };
    ping();
    const interval = setInterval(ping, 5000);
    return () => clearInterval(interval);
  }, [activeFacebookLiveId]);

  // 링크 없이 만든 Facebook 방송: 시작하면 내 페이지에서 진행 중인 방송을 찾아 자동으로 링크를 연결한다(페이지 연결 필요)
  const pendingFacebookLiveId = fbConn?.connected
    ? lives.find(l => l.status === "LIVE" && l.platform === "FACEBOOK" && !l.externalUrl)?.id ?? null
    : null;
  useEffect(() => {
    if (!pendingFacebookLiveId) return;
    let stopped = false;
    const sync = async () => {
      try {
        const res = await requestRoom("/api/seller/facebook/my-live");
        const data = await res.json();
        if (!stopped && data.live && data.liveUrl) {
          await requestRoom("/api/live", {
            method: "POST",
            headers: { "Content-Type": "application/json" },
            body: JSON.stringify({ action: "update_external_url", liveId: pendingFacebookLiveId, externalUrl: data.liveUrl, platform: "FACEBOOK" }),
          });
          if (!stopped) fetchLives();
        }
      } catch {}
    };
    sync();
    const interval = setInterval(sync, 30000);
    return () => { stopped = true; clearInterval(interval); };
  }, [pendingFacebookLiveId, fetchLives]);

  // 생성 다이얼로그가 닫히면 A/B 방식 선택 상태를 항상 초기화(url)로 되돌린다.
  // openCreate/resetCreate 외 경로로 닫혀도 다음 열람 시 방식이 남지 않도록 보강.
  // 2026-12-20 생성 창을 열 때 키 바뀜 상태를 새로 받아 둔다(다른 기기·대표가 재발급했을 수 있음)
  useEffect(() => { if (showCreate) loadIvsInfo(); }, [showCreate, loadIvsInfo]);
  useEffect(() => {
    if (!showCreate) {
      setForm(prev => ({ ...prev, liveMode: "link", waitPlatform: null, externalUrl: "", youtubeMode: "url", youtubeChannelInput: "", youtubeStreamKey: "" }));
      setYtDetectError("");
      setFbDetectError("");
    }
  }, [showCreate]);

  // YouTube 계정 연결 버튼을 눌렀는데 서버에 Google 연동 값이 없을 때(?youtube=env_missing) 안내 (2026-11-27)
  const [ytLoginNotReady, setYtLoginNotReady] = useState(false);
  useEffect(() => {
    if (new URLSearchParams(window.location.search).get("youtube") === "env_missing") setYtLoginNotReady(true);
  }, []);

  // YouTube API 키 설정 여부 체크
  useEffect(() => {
    if (loading) return;
    requestRoom("/api/youtube/live-check?channelId=_check_only_")
      .then(r => r.json())
      .then(d => setYoutubeApiEnabled(d.error !== "API_KEY_NOT_SET"))
      .catch(() => setYoutubeApiEnabled(false));
  }, [loading]);

  // YouTube OAuth 연결 상태 조회 (B방식 자동 감지용)
  useEffect(() => {
    if (loading) return;
    requestRoom("/api/auth/youtube/status")
      .then(r => r.json())
      .then(d => setYtOauth({ connected: Boolean(d?.connected), channelTitle: d?.channelTitle ?? null }))
      .catch(() => setYtOauth({ connected: false, channelTitle: null }));
  }, [loading]);

  // Facebook 페이지 연결 상태 (채널 연동 탭을 나올 때 다시 읽는다)
  const fetchFbConn = useCallback(() => {
    requestRoom("/api/seller/facebook")
      .then(r => r.json())
      .then(d => setFbConn({ connected: Boolean(d?.connected), pageName: d?.pageName ?? null }))
      .catch(() => setFbConn({ connected: false, pageName: null }));
  }, []);
  // 처음 한 번(목록이 뜬 뒤) + 채널 연동 탭에서 나올 때마다 다시 읽는다 — 예전엔 처음에 두 번 불렀다
  const prevTabRef = useRef(activeTab);
  useEffect(() => { if (!loading) fetchFbConn(); }, [loading, fetchFbConn]);
  useEffect(() => {
    const prev = prevTabRef.current;
    prevTabRef.current = activeTab;
    if (prev === "channels" && activeTab !== "channels") fetchFbConn();
  }, [activeTab, fetchFbConn]);

  // 주소로 탭 열기: ?tab=channels&ch=facebook&facebook=connected (Facebook 로그인에서 돌아올 때)
  useEffect(() => {
    const sp = new URLSearchParams(window.location.search);
    if (sp.get("tab") === "channels" || sp.get("panel") === "channels") {
      setPersonalTab("channels");
      setChannelTab(sp.get("ch") === "facebook" ? "facebook" : "youtube");
    }
    const fr = sp.get("facebook");
    if (fr) setFbResult(fr);
    if (!sp.has("room") && (sp.get("tab") || fr)) window.history.replaceState(null, "", window.location.pathname);
  }, []);
  const openChannels = (ch: "youtube" | "facebook") => { setChannelTab(ch); setActiveTab("channels"); };

  // Facebook 페이지에서 지금 진행 중인 방송 찾기
  const handleFbLiveDetect = async () => {
    setFbDetecting(true);
    setFbDetectError("");
    try {
      const res = await requestRoom("/api/seller/facebook/my-live");
      const data = await res.json();
      if (data.live && data.liveUrl) setForm(prev => ({ ...prev, externalUrl: data.liveUrl }));
      else setFbDetectError(data.error || "지금 내 Facebook 페이지에서 진행 중인 방송을 찾지 못했어요. Facebook에서 방송을 먼저 시작해 주세요.");
    } catch {
      setFbDetectError("찾는 중 문제가 생겼어요. 잠시 후 다시 시도해 주세요.");
    } finally {
      setFbDetecting(false);
    }
  };

  // OAuth 연결된 셀러: 내 채널의 진행 중인 방송을 클릭 한 번으로 자동 감지 (B방식)
  const handleMyLiveDetect = async () => {
    setYtDetecting(true);
    setYtDetectError("");
    try {
      const res = await requestRoom("/api/youtube/my-live");
      const data = await res.json();
      if (data.live && data.liveUrl) {
        setForm(prev => ({ ...prev, externalUrl: data.liveUrl }));
        setYtDetectError("");
      } else {
        setYtDetectError("현재 채널에서 진행 중인 방송을 찾지 못했습니다. YouTube에서 방송을 먼저 시작해 주세요.");
      }
    } catch {
      setYtDetectError("감지 중 오류가 발생했습니다.");
    } finally {
      setYtDetecting(false);
    }
  };

  // 방송 상태 동기화 (B방식): LIVE 중인데 외부 URL 이 아직 없는 YouTube 라이브는
  // 주기적으로 내 채널 방송을 확인해 감지되면 자동으로 URL 을 연결한다.
  const pendingYoutubeLiveId = ytOauth?.connected
    ? lives.find(l => l.status === "LIVE" && l.platform === "YOUTUBE" && !l.externalUrl)?.id ?? null
    : null;
  useEffect(() => {
    if (!pendingYoutubeLiveId) return;
    let stopped = false;
    const sync = async () => {
      try {
        const res = await requestRoom("/api/youtube/my-live");
        const data = await res.json();
        if (!stopped && data.live && data.liveUrl) {
          await requestRoom("/api/live", {
            method: "POST",
            headers: { "Content-Type": "application/json" },
            body: JSON.stringify({ action: "update_external_url", liveId: pendingYoutubeLiveId, externalUrl: data.liveUrl, platform: "YOUTUBE" }),
          });
          if (!stopped) fetchLives();
        }
      } catch {}
    };
    sync();
    const interval = setInterval(sync, 60000);
    return () => { stopped = true; clearInterval(interval); };
  }, [pendingYoutubeLiveId, fetchLives]);

  const handleYoutubeDetect = async () => {
    const input = form.youtubeChannelInput.trim();
    if (!input) { setYtDetectError("채널 ID 또는 URL을 입력하세요."); return; }
    setYtDetecting(true);
    setYtDetectError("");
    try {
      const params = input.startsWith("http") || input.startsWith("@") || input.startsWith("UC")
        ? `channelUrl=${encodeURIComponent(input)}`
        : `channelId=${encodeURIComponent(input)}`;
      const res = await requestRoom(`/api/youtube/live-check?${params}`);
      const data = await res.json();
      if (data.liveUrl) {
        setForm(prev => ({ ...prev, externalUrl: data.liveUrl }));
        setYtDetectError("");
      } else {
        setYtDetectError(data.error || "라이브를 찾을 수 없습니다.");
      }
    } catch {
      setYtDetectError("감지 중 오류가 발생했습니다.");
    } finally {
      setYtDetecting(false);
    }
  };

  // 라이브 데이터에서 현재 노출 중인 상품 동기화
  useEffect(() => {
    const activeLive = lives.find(l => l.status === "LIVE");
    const activeP = activeLive?.products.find((p: any) => p.isActive);
    setExposedProductId(activeP?.product?.id || activeP?.productId || null);
  }, [lives]);

  // 채팅 관리 창은 LiveChatManager 가 스스로 불러온다(2026-12-16)

  // 노출 상품 전환
  const handleExposeProduct = async (liveId: string, productId: string) => {
    setExposingLoading(true);
    const isAlreadyExposed = exposedProductId === productId;
    try {
      const res = await requestRoom("/api/live", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ action: "switch_product", liveId, productId: isAlreadyExposed ? null : productId }),
      });
      if (!res.ok) {
        const data = await res.json().catch(() => ({}));
        toast.error(data.error || "소개 상품을 바꾸지 못했어요.");
        return;
      }
      setExposedProductId(isAlreadyExposed ? null : productId);
      fetchLives();
    } catch { toast.error("소개 상품을 바꾸지 못했어요."); } finally { setExposingLoading(false); }
  };

  // 셀러 노출 스위치 바로 바꾸기(방송 카드에서) — 2026-12-03
  const [visibleLoading, setVisibleLoading] = useState<string | null>(null);
  const handleToggleVisible = async (liveId: string, productId: string, visible: boolean) => {
    setVisibleLoading(productId);
    try {
      const res = await requestRoom("/api/live", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ action: "toggle_visible", liveId, productId, visible }),
      });
      if (!res.ok) {
        const data = await res.json().catch(() => ({}));
        appAlert({ message: data?.error || "노출을 바꾸지 못했어요.", type: "warning" });
        return;
      }
      if (!visible && exposedProductId === productId) setExposedProductId(null);
      toast.success(visible ? "시청 화면에 보여요" : "시청 화면에서 숨겼어요");
      fetchLives();
    } catch {
      appAlert({ message: "노출 변경 중 오류가 발생했어요.", type: "warning" });
    } finally { setVisibleLoading(null); }
  };

  // 지난방송 상품노출 스위치 (셀러샵 "지난 방송 상품" 영역 노출 on/off)
  const [pastToggleLoading, setPastToggleLoading] = useState<string | null>(null);
  const handleTogglePastInShop = async (liveId: string, show: boolean) => {
    // 낙관적 업데이트
    setLives(prev => prev.map(l => l.id === liveId ? { ...l, showPastInShop: show } : l));
    setPastToggleLoading(liveId);
    try {
      const res = await requestRoom("/api/live", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ action: "toggle_past_in_shop", liveId, show }),
      });
      if (!res.ok) throw new Error("저장 실패");
    } catch {
      // 롤백
      setLives(prev => prev.map(l => l.id === liveId ? { ...l, showPastInShop: !show } : l));
    } finally { setPastToggleLoading(null); }
  };

  const handleCreate = async () => {
    if (!form.title) return;
    setCreating(true);
    try {
      const res = await requestRoom("/api/live", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          action: "create", title: form.title, description: form.description || null,
          shareSlogan: normalizeLiveSlogan(form.shareSlogan) || null,
          thumbnailImage: form.thumbnailImage || null,
          scheduledAt: scheduleMode === "reserve" ? form.scheduledAt || null : null,
          // 링크로 서비스를 정한다(YouTube·Facebook 등). 링크 없이 만들면 고른 방송 장소, 자체 송출은 IVS
          platform: createPlatform,
          externalUrl: createPlatform === "IVS" ? null : form.externalUrl.trim() || null,
          // OBS/PRISM → YouTube 송출용 스트림 키(YouTube 방송일 때만)
          streamKey: createPlatform === "YOUTUBE" ? form.youtubeStreamKey.trim() || null : undefined,
          productIds: form.selectedProducts, livePrices: form.livePrices,
          appearSellerId: appearSellerId || undefined,
        }),
      });
      if (res.ok) {
        const data = await res.json().catch(() => ({}));
        const liveId = data?.live?.id || data?.id;
        // pending 쿠폰 일괄 생성 — 실패 건수를 세어 안내한다
        let couponFailed = 0;
        if (liveId && pendingCoupons.length > 0) {
          for (const coupon of pendingCoupons) {
            const ok = await requestRoom(`/api/seller/live/${liveId}/coupon`, {
              method: "POST",
              headers: { "Content-Type": "application/json" },
              body: JSON.stringify({
                code: coupon.code.trim() || undefined,
                discountType: coupon.discountType,
                discountValue: coupon.discountValue,
                minOrderAmount: coupon.minOrderAmount || undefined,
                validDays: coupon.validDays || undefined,
                maxCount: coupon.maxCount || undefined,
              }),
            }).then(r => r.ok).catch(() => false);
            if (!ok) couponFailed++;
          }
        } else if (!liveId && pendingCoupons.length > 0) {
          couponFailed = pendingCoupons.length;
        }
        resetCreate();
        fetchLives();
        if (couponFailed > 0) {
          await appAlert({ message: `라이브는 만들어졌지만 쿠폰 ${couponFailed}개 등록에 실패했습니다. 쿠폰 관리에서 다시 등록해 주세요.`, type: "warning" });
        }
        // 2026-12-20 스트림 키가 바뀐 뒤 아직 새 키로 방송하지 않았으면 만들 때도 안내한다
        if (data?.keyChanged) {
          appAlert({
            title: "스트림 키가 바뀌었어요",
            message: "최근 스트림 키가 새로 발급됐어요. 예전 키로는 송출이 안 되니 방송 전에 [송출 설정]에서 새 키를 복사해 OBS·PRISM에 다시 넣어 주세요.\n(K-LIVE 앱은 새 키를 자동으로 받아 따로 입력하지 않아도 돼요.)",
            type: "warning",
          });
        }
      } else {
        const data = await res.json().catch(() => ({}));
        appAlert({ message: data?.error || "라이브 생성에 실패했습니다. 잠시 후 다시 시도해 주세요.", type: "warning" });
      }
    } catch {
      appAlert({ message: "라이브 생성 중 오류가 발생했습니다. 잠시 후 다시 시도해 주세요.", type: "warning" });
    } finally { setCreating(false); }
  };

  const handleUpdateExternalUrl = async (liveId: string, externalUrl: string) => {
    try {
      // URL 패턴으로 platform 자동 감지 (platform 없는 라이브에 URL 추가 시에도 embed 동작)
      let platform: string | null = null;
      const trimmed = externalUrl.trim();
      if (trimmed) platform = detectLivePlatform(trimmed);
      const res = await requestRoom("/api/live", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ action: "update_external_url", liveId, externalUrl, platform }),
      });
      if (!res.ok) {
        const data = await res.json().catch(() => ({}));
        appAlert({ message: data?.error || "URL 저장에 실패했습니다.", type: "warning" });
        return false;
      }
      fetchLives();
      toast.success("외부 라이브 URL이 저장되었습니다");
      return true;
    } catch {
      appAlert({ message: "URL 저장 중 오류가 발생했습니다.", type: "warning" });
      return false;
    }
  };

  const handleAction = async (action: string, liveId: string, extra?: any) => {
    // 라이브 삭제는 채팅·상품 연결까지 함께 지워지며 되돌릴 수 없다 — 반드시 확인받는다.
    if (action === "delete") {
      const target = lives.find((l) => l.id === liveId);
      const title = target?.title ? `“${target.title}”\n\n` : "";
      const ok = await appConfirm({
        message: `${title}이 라이브를 삭제하시겠습니까?\n채팅과 상품 연결이 함께 삭제되며 되돌릴 수 없습니다.${target && ["ENDED", "CANCELLED"].includes(target.status) ? "\n(이 방송에서 들어온 주문 내역은 그대로 남습니다.)" : ""}`,
        type: "warning",
        confirmText: "삭제",
      });
      if (!ok) return;
    }
    // 라이브 종료는 시청 중인 방송을 끝내므로 확인받는다.
    if (action === "end") {
      const ok = await appConfirm({
        title: "라이브를 종료할까요?",
        message: "종료하면 시청 페이지에서 방송이 끝나고 지난 방송으로 이동합니다.",
        type: "warning",
        confirmText: "종료",
      });
      if (!ok) return;
    }
    // 알림톡은 발송 건수만큼 크레딧이 차감되므로 확인받는다.
    if (action === "kakao_notify") {
      const target = lives.find((l) => l.id === liveId);
      const ok = await appConfirm({
        title: target?.kakaoNotified ? "알림톡을 다시 보낼까요?" : "알림톡을 보낼까요?",
        message: target?.kakaoNotified
          ? `이 라이브는 이미 알림톡을 보냈습니다.\n${CREW_LABEL}들에게 다시 보낼까요? 발송 건수만큼 알림톡 크레딧이 차감됩니다.`
          : `${CREW_LABEL}들에게 라이브 알림톡을 보낼까요? 발송 건수만큼 알림톡 크레딧이 차감됩니다.`,
        type: "confirm",
        confirmText: "보내기",
      });
      if (!ok) return;
    }
    setActionLoading(liveId);
    try {
      const res = await requestRoom("/api/live", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ action, liveId, ...extra }),
      });
      if (action === "kakao_notify") {
        const data = await res.json().catch(() => ({}));
        if (res.ok) {
          toast.success(data.message || "알림톡 발송 완료");
          fetchLives();
        } else {
          setAlimtalkWarnMsg(data.message || "알림톡 발송 처리 결과를 확인할 수 없습니다.");
        }
        return;
      }
      if (!res.ok && action === "delete") {
        const data = await res.json().catch(() => ({}));
        appAlert({ message: data.error || "라이브를 삭제하지 못했습니다.", type: "warning" });
        return;
      }
      // 시작 실패(자체 송출 포인트 부족·스트림 키 없음 등)는 이유를 보여 준다
      if (!res.ok) {
        const data = await res.json().catch(() => ({}));
        appAlert({ message: data.error || "라이브 요청에 실패했습니다.", type: "warning" });
        return;
      }
      if (res.ok) {
        if (action === "delete") toast.success("라이브가 삭제되었습니다");
        if (action === "start") {
          const data = await res.json().catch(() => ({}));
          const n = data?.notify;
          if (n?.notified) {
            toast.success(n.queued > 0
              ? `알림톡 ${n.successCount}명 먼저 보냈어요. 남은 ${n.queued}명은 이어서 보내요.`
              : `알림톡 발송 요청 완료 (접수 ${n.successCount}/${n.attempted}건)`);
            if (n.waitingBalance) setAlimtalkWarnMsg(`알림톡 잔액이 부족해 ${n.queued}명에게 아직 못 보냈어요.\n알림톡을 충전하면 이어서 보내요.`);
          } else if (n?.waitingBalance) setAlimtalkWarnMsg(`알림톡 잔액이 없어 아직 보내지 못했어요(대상 ${n.queued ?? 0}명).\n알림톡을 충전하면 이어서 보내요.`);
          else if (n?.reason && n.reason !== "이미 발송됨") setAlimtalkWarnMsg(`알림톡이 연동되지 않아 알림톡 발송이 안됩니다.\n(${n.reason})`);
        }
        fetchLives();
      }
    } catch { toast.error("라이브 처리 결과를 확인하지 못했어요. 목록을 확인해 주세요."); void fetchLives(); } finally { setActionLoading(null); }
  };

  // 라이브 시작 요청 — 충돌(진행 중 라이브 or 수동 라이브 ON) 여부를 확인하고 팝업을 띄운다.
  const requestStart = (liveId: string) => {
    const conflict = lives.some(l => l.status === "LIVE") || shopManualLive;
    // 2026-12-19 자체 송출은 시작 전에 남은 방송 가능 시간·미납을 다시 확인해 팝업에 보여 준다.
    const ivs = lives.find(l => l.id === liveId)?.platform === "IVS";
    if (ivs) loadIvsInfo();
    setStartPrompt({ liveId, conflict, replaceLiveId: lives.find(l => l.status === "LIVE")?.id, ivs });
  };

  const startPointDebt = ivsInfo?.points?.status?.debt ?? 0;
  const startMinutesLeft = ivsInfo?.points?.status?.minutesLeft ?? null;
  // 미납은 없지만 최소 시작 잔액(기본 3,000P)보다 적으면 서버가 시작을 막는다 → 팝업에서 미리 알려 준다
  const startMinPoints = ivsInfo?.points?.status?.minStartPoints ?? 0;
  const startBelowMin = startPointDebt <= 0 && !!ivsInfo?.points?.status && ivsInfo.points.status.balance < startMinPoints;

  // 팝업에서 "라이브 시작" 확정
  const confirmStart = async () => {
    if (!startPrompt || startProcessing) return;
    const { liveId, replaceLiveId } = startPrompt;
    setStartProcessing(true);
    try {
      await handleAction("start", liveId, { replaceLiveId });
      fetchShopManualLive();
    } finally {
      setStartProcessing(false);
      setStartPrompt(null);
    }
  };

  const rememberProduct = (product: QuickCreatedProduct) => {
    setProducts(prev => prev.some(p => p.id === product.id) ? prev : [...prev, { ...product, isOwn: true }]);
  };

  const handleQuickCreated = (product: QuickCreatedProduct, livePrice: string) => {
    rememberProduct(product);
    setProductTab("own");
    setForm(prev => ({
      ...prev,
      selectedProducts: [...prev.selectedProducts, product.id],
      livePrices: livePrice ? { ...prev.livePrices, [product.id]: livePrice } : prev.livePrices,
    }));
    toast.success("상품을 등록하고 이 라이브에 담았어요.");
  };

  const onProductsChanged = (message: string, product?: QuickCreatedProduct) => {
    if (product) rememberProduct(product);
    toast.success(message);
    void fetchLives();
  };

  const copyToClipboard = async (text: string) => {
    const ok = await copyText(text);
    if (ok) toast.success("복사되었습니다");
    else appAlert({ message: "복사하지 못했습니다. 길게 눌러 직접 복사해 주세요.", type: "warning" });
  };

  const resetCreate = () => {
    setShowCreate(false);
    setAppearSellerId("");
    setCreateStep(1);
    setScheduleMode("now");
    setForm({ title: "", shareSlogan: "", description: "", thumbnailImage: "", scheduledAt: "", selectedProducts: [], livePrices: {}, liveMode: "link", waitPlatform: null, externalUrl: "", youtubeMode: "url", youtubeChannelInput: "", youtubeStreamKey: "" });
    setYtDetectError("");
    setFbDetectError("");
    setPendingCoupons([]);
    setShowCouponForm(false);
    setCouponDraft({ code: "", discountType: "PERCENT", discountValue: "", minOrderAmount: "", validDays: "7", maxCount: "" });
  };

  // 라이브 생성 다이얼로그 열기 — 항상 초기 상태(플랫폼/방식 A·B 선택 포함)로 리셋 후 오픈.
  // 이전 라이브에서 고른 platform/youtubeMode가 다음 생성에 남아 강제 선택되지 않도록 함.
  const openCreate = () => {
    setCreateStep(1);
    setScheduleMode("now");
    setForm({ title: "", shareSlogan: "", description: "", thumbnailImage: "", scheduledAt: "", selectedProducts: [], livePrices: {}, liveMode: "link", waitPlatform: null, externalUrl: "", youtubeMode: "url", youtubeChannelInput: "", youtubeStreamKey: "" });
    setYtDetectError("");
    setFbDetectError("");
    setPendingCoupons([]);
    setShowCouponForm(false);
    setCouponDraft({ code: "", discountType: "PERCENT", discountValue: "", minOrderAmount: "", validDays: "7", maxCount: "" });
    setShowCreate(true);
  };

  // ★ 상품 순서 이동 헬퍼 (create form)
  const moveProduct = (list: string[], idx: number, dir: -1 | 1): string[] => {
    const newList = [...list];
    const targetIdx = idx + dir;
    if (targetIdx < 0 || targetIdx >= newList.length) return newList;
    [newList[idx], newList[targetIdx]] = [newList[targetIdx], newList[idx]];
    return newList;
  };

  const activeLives = lives.filter(l => l.status === "LIVE");
  const scheduledLives = lives.filter(l => l.status === "SCHEDULED");
  const endedLives = lives.filter(l => ["ENDED", "CANCELLED"].includes(l.status));
  // 라이브 목록 페이지네이션 (페이지당 20개)
  const activeLivesPg = usePagination(activeLives, 20);
  const scheduledLivesPg = usePagination(scheduledLives, 20);
  const endedLivesPg = usePagination(endedLives, 20);
  const detailLive = showDetail ? lives.find(l => l.id === showDetail) : null;
  const streamSetupLive = showStreamSetup ? lives.find(l => l.id === showStreamSetup) : null;
  const liveCount = activeLives.length + scheduledLives.length;

  return (
    <div className="animate-fade-in">
      {ytLoginNotReady && (
        <IntegrationNotice className="mb-4" message="YouTube 계정 연결을 준비하고 있어요. 연결되면 이 버튼으로 바로 연결할 수 있어요. 지금은 YouTube 라이브 주소를 직접 넣어 방송할 수 있어요." />
      )}
      {/* Header */}
      <PageHeader
        title="라이브 커머스"
        description={`총 ${lives.length}개의 라이브 · 진행/예정 ${liveCount}개`}
        actions={
          <>{!channelRoomNo && <GetApp compact/>}
          {roomId && <LiveRoomLinks roomId={roomId} roomNo={channelRoomNo} compact />}
          <Button onClick={openCreate} icon={<Icon name="Plus" size={16} />}>
            새 라이브
          </Button></>
        }
      />

      {/* 2026-12-08 K 라이브 박스: 소속 파트너·에이전시가 개인 방송을 꺼 두었으면 안내 */}
      {!hostRoom && <PersonalLiveNotice />}

      {roomId && activeTab === "live" && (
        <section className="mb-4 flex items-center gap-3 rounded-2xl border border-blue-100 bg-[#f3f7ff] px-4 py-3">
          <span className="grid h-9 w-9 shrink-0 place-items-center rounded-xl bg-white text-[#0050c8]"><Radio size={18} /></span>
          <div className="min-w-0 flex-1">
            <h2 className="text-[11px] font-bold text-[#0050c8]">방송실 제목</h2>
            <LiveRoomTitle roomId={roomId} title={roomTitle} onSaved={setRoomTitle} />
          </div>
        </section>
      )}

      {/* 자체 송출 포인트 알림(2026-12-16): 새 키 발급 안내·남은 송출 시간 경고 */}
      <LivePointChargeReturnNotice onDone={loadIvsInfo} />
      <LivePointAlertBanner points={ivsInfo?.points ?? null} selfStreaming={runningLive?.platform === "IVS"} onRefresh={loadIvsInfo} />

      {/* Tab: Live / VOD / AI Bot / Site Settings */}
      {!hostRoom && <Tabs
        className="mb-5"
        ariaLabel="라이브 커머스 메뉴"
        mobileGrid
        value={activeTab}
        onChange={setActiveTab}
        items={[
          { key: "live", label: "라이브/예정", icon: <Radio size={14} />, count: activeLives.length + scheduledLives.length },
          { key: "vod", label: "지난 방송", icon: <Clock size={14} />, count: endedLives.length },
          ...(studioOnlyTabs ? [] : [{ key: "channels" as const, label: "채널 연동", icon: <Network size={14} /> }, { key: "bot" as const, label: "AI 챗봇", icon: <Bot size={14} />, alert: botEnabled }]),
          { key: "overlay", label: "오버레이 관리", icon: <Monitor size={14} /> },
          ...(studioOnlyTabs ? [] : [{ key: "settings" as const, label: "라이브 사이트 설정", icon: <Settings size={14} /> }]),
        ]}
      />}
      {studioOnlyTabs && activeTab === "overlay" && (
        <p className="mb-4 rounded-xl bg-[#f5f8ff] px-4 py-3 text-[12px] leading-relaxed text-[#3b5bdb]" data-testid="studio-settings-note">
          채널 연동·AI 챗봇·라이브 사이트 설정·구매 알림 스티커와 소리는 채널 스튜디오(방송실 1)에서 한 번만 설정하면 모든 방송실에 똑같이 적용돼요. 이 방송실의 OBS 오버레이 주소는 아래 &lsquo;오버레이 관리&rsquo; 탭에서 따로 받아요.
        </p>
      )}

      {livesFailed && (
        <p role="alert" className="mb-3 rounded-lg bg-amber-50 p-3 text-sm text-amber-900">
          방송 목록을 불러오지 못했어요. {lastUpdated && `마지막 갱신 ${lastUpdated}`}{" "}
          <button type="button" className="underline" onClick={fetchLives}>다시 시도</button>
        </p>
      )}
      {studioOnlyTabs && (activeTab === "channels" || activeTab === "bot" || activeTab === "settings") ? (
        <p className="py-10 text-center text-sm text-gray-500">채널 스튜디오(방송실 1)에서 설정해요.</p>
      ) : activeTab === "channels" ? (
        <ChannelLinkPanel initialChannel={channelTab} fbResult={fbResult} onGoBot={() => setActiveTab("bot")} />
      ) : activeTab === "settings" ? (
        <LiveSiteSettingsPanel />
      ) : activeTab === "overlay" ? (
        <div className="min-w-0 space-y-4">
          <div className={"grid rounded-xl bg-gray-100 p-1 "+(channelRoomNo?"grid-cols-2":"grid-cols-3")} aria-label="오버레이 관리">
            {["구매 알림","방송 효과",...(!channelRoomNo?["K-LIVE 편집기"]:[])].map((name,i)=><button key={name} aria-pressed={overlayTab===i} onClick={()=>setOverlayTab(i)} className={"min-h-11 rounded-lg text-xs sm:text-sm font-bold "+(overlayTab===i?"bg-white text-brand-700 shadow-sm":"text-gray-500")}>{name}</button>)}
          </div>
          {overlayTab===2&&!channelRoomNo ? <StudioEditor shows={[...activeLives,...scheduledLives]}/> : overlayTab===1 ? <RoomEffectPanel shows={[...activeLives,...scheduledLives]} /> : <PurchaseOverlayPanel />}
        </div>
      ) : activeTab === "bot" ? (
        <ChatBotManager onConfigSaved={fetchBotEnabled} onGoChannels={openChannels} />
      ) : loading ? (
        <LiveListSkeleton />
      ) : lives.length === 0 ? (
        !livesFailed && <EmptyState onCreateClick={openCreate} />
      ) : (
        <div className="space-y-4">
          {activeTab === "live" ? (
            <>
              {activeLives.length > 0 && (
                <Section title="진행 중" badge={<span className="w-2 h-2 bg-red-500 rounded-full animate-pulse" />}>
                  {activeLivesPg.pageItems.map(live => (
                    <LiveCard key={live.id} live={live} onAction={handleAction} actionLoading={actionLoading}
                      onDetail={() => {
                        setShowDetail(live.id);
                        // 현재 노출 중인 상품 찾기
                        const activeP = live.products.find((p: any) => p.isActive);
                        setExposedProductId(activeP ? (activeP.product?.id || activeP.productId) : null);
                      }}
                      productControls={<LiveProductControls liveId={live.id} isLive={live.status === "LIVE"} canRegister={channelRoomNo === 0} onChanged={onProductsChanged} />}
                      onPauseChanged={() => { void fetchLives(); }}
                      onChatManage={() => setShowChatManager(live.id)}
                      onGameManage={() => setShowGameManager(live.id)}
                      onCouponManage={() => setShowCoupon(live.id)}
                      onExposeProduct={handleExposeProduct}
                      exposedProductId={exposedProductId}
                      exposingLoading={exposingLoading}
                      onToggleVisible={handleToggleVisible}
                      visibleLoading={visibleLoading}
                      onUpdateExternalUrl={handleUpdateExternalUrl}
                      onStreamSetup={() => setShowStreamSetup(live.id)}
                      onEditInfo={() => setShowEditInfo(live.id)}
                      copyToClipboard={copyToClipboard} />
                  ))}
                  <Pagination currentPage={activeLivesPg.page} totalPages={activeLivesPg.totalPages} onPageChange={activeLivesPg.setPage} />
                </Section>
              )}
              {scheduledLives.length > 0 && (
                <Section title={`예정 (${scheduledLives.length})`}>
                  {scheduledLivesPg.pageItems.map(live => (
                    <LiveCard key={live.id} live={live} onAction={handleAction} actionLoading={actionLoading}
                      onDetail={() => {
                        setShowDetail(live.id);
                        setExposedProductId(null);
                      }}
                      productControls={<LiveProductControls liveId={live.id} isLive={live.status === "LIVE"} canRegister={channelRoomNo === 0} onChanged={onProductsChanged} />}
                      onStart={() => requestStart(live.id)}
                      onUpdateExternalUrl={handleUpdateExternalUrl}
                      onStreamSetup={() => setShowStreamSetup(live.id)}
                      onEditInfo={() => setShowEditInfo(live.id)}
                      copyToClipboard={copyToClipboard} />
                  ))}
                  <Pagination currentPage={scheduledLivesPg.page} totalPages={scheduledLivesPg.totalPages} onPageChange={scheduledLivesPg.setPage} />
                </Section>
              )}
              {activeLives.length === 0 && scheduledLives.length === 0 && (
                <UiEmptyState
                  icon={<Icon name="Live" size={24} />}
                  title="진행 중이거나 예정된 라이브가 없습니다."
                  action={<Button size="sm" onClick={openCreate} icon={<Icon name="Plus" size={14} />}>새 라이브</Button>}
                />
              )}
            </>
          ) : (
            <>
              {endedLives.length > 0 ? (
                <div className="space-y-3">
                  {endedLivesPg.pageItems.map(live => (
                    <LiveCard key={live.id} live={live} onAction={handleAction} actionLoading={actionLoading}
                      onDetail={() => setShowDetail(live.id)} copyToClipboard={copyToClipboard}
                      onTogglePastInShop={handleTogglePastInShop}
                      pastToggleLoading={pastToggleLoading === live.id} />
                  ))}
                  <Pagination currentPage={endedLivesPg.page} totalPages={endedLivesPg.totalPages} onPageChange={endedLivesPg.setPage} />
                </div>
              ) : (
                <UiEmptyState
                  icon={<MonitorPlay size={24} />}
                  title="아직 지난 방송이 없습니다."
                />
              )}
            </>
          )}
        </div>
      )}

      {/* ============ YouTube 방식 A 설명 팝업 ============ */}
      {/* 읽기 전용 안내라 바깥 클릭으로도 닫힘. 새 라이브 생성 창(z-51) 위에 뜬다(z-90) */}
      <UiModal
        open={showYoutubeHelpA}
        onClose={() => setShowYoutubeHelpA(false)}
        size="sm"
        closeOnBackdrop
        title={<span className="flex items-center gap-2"><Icon name="ProductVideo_icon" size={18} /> 방식 A · URL 직접 입력 방식</span>}
        footer={<ModalActions onConfirm={() => setShowYoutubeHelpA(false)} confirmText="확인" />}
      >
            <div className="space-y-4">
              <p className="text-[12px] text-gray-600 leading-relaxed">
                유튜브에서 라이브 방송 시작 후 URL을 복사해서 붙여넣는 방식입니다.
              </p>
              <div className="space-y-2.5">
                {[
                  { n: 1, text: "유튜브 스튜디오(studio.youtube.com)에서 라이브 방송 시작" },
                  { n: 2, text: "방송 중인 유튜브 URL 복사\n(예: youtube.com/watch?v=xxxx 또는 youtu.be/xxxx)" },
                  { n: 3, text: "K LIVE BOX 라이브 생성 → URL 입력란에 붙여넣기" },
                  { n: 4, text: "라이브 시작 클릭" },
                ].map(s => (
                  <div key={s.n} className="flex gap-3 items-start">
                    <span className="w-6 h-6 rounded-full bg-brand-600 text-white text-[11px] font-black flex items-center justify-center flex-shrink-0 mt-0.5">{s.n}</span>
                    <p className="text-[12px] text-gray-700 leading-relaxed whitespace-pre-line">{s.text}</p>
                  </div>
                ))}
              </div>
              <div className="flex items-start gap-2 p-3 bg-brand-50 border border-brand-200 rounded-xl">
                <Icon name="Warning" size={13} className="text-brand-500 flex-shrink-0 mt-0.5" />
                <p className="text-[11px] text-brand-700 leading-relaxed">라이브 방송이 먼저 유튜브에서 시작된 후 URL을 입력해야 시청자에게 바로 표시됩니다.</p>
              </div>
            </div>
      </UiModal>

      {/* ============ YouTube 방식 B 설명 팝업 ============ */}
      {/* 읽기 전용 안내라 바깥 클릭으로도 닫힘. 새 라이브 생성 창(z-51) 위에 뜬다(z-90) */}
      <UiModal
        open={showYoutubeHelpB}
        onClose={() => setShowYoutubeHelpB(false)}
        size="sm"
        closeOnBackdrop
        title={<span className="flex items-center gap-2"><Icon name="SnsFeed_icon" size={18} /> 방식 B · 채널 자동 감지 방식</span>}
        footer={<ModalActions onConfirm={() => setShowYoutubeHelpB(false)} confirmText="확인" />}
      >
            <div className="space-y-4">
              <p className="text-[12px] text-gray-600 leading-relaxed">
                유튜브 채널 ID를 등록하면 현재 라이브 중인 영상을 자동으로 감지하는 방식입니다.
              </p>
              <div className="space-y-2.5">
                {[
                  { n: 1, text: "유튜브 채널 URL 또는 채널 ID 확인\n(유튜브 채널 페이지 → 더보기 → 채널 정보)" },
                  { n: 2, text: "K LIVE BOX 라이브 생성 → 채널 ID/URL 입력" },
                  { n: 3, text: "'라이브 자동 감지' 버튼 클릭 → 현재 라이브 중인 영상 자동 세팅" },
                  { n: 4, text: "라이브 시작 클릭" },
                ].map(s => (
                  <div key={s.n} className="flex gap-3 items-start">
                    <span className="w-6 h-6 rounded-full bg-brand-600 text-white text-[11px] font-black flex items-center justify-center flex-shrink-0 mt-0.5">{s.n}</span>
                    <p className="text-[12px] text-gray-700 leading-relaxed whitespace-pre-line">{s.text}</p>
                  </div>
                ))}
              </div>
              {youtubeApiEnabled === false ? (
                <IntegrationNotice message="YouTube 방송 연동을 준비하고 있어요. 연결되면 자동 감지가 켜져요. 지금은 YouTube 라이브 주소를 직접 넣어 주세요." />
              ) : (
                <div className="flex items-start gap-2 p-3 bg-brand-50 border border-brand-200 rounded-xl">
                  <Icon name="Warning" size={13} className="text-brand-500 flex-shrink-0 mt-0.5" />
                  <p className="text-[11px] text-brand-700 leading-relaxed">YouTube API 키가 관리자에 의해 설정되어 있어야 합니다. 라이브 방송이 유튜브에서 먼저 시작되어야 자동 감지됩니다.</p>
                </div>
              )}
            </div>
      </UiModal>

      {/* ============ Create Live Modal (Step-based) ============ */}
      {showCreate && (
        <Modal title="새 라이브 생성" onClose={resetCreate} escToClose={false}>
          {/* Step Indicator */}
          <div className="flex items-center gap-0 px-5 py-3 bg-gray-50 border-b border-gray-100">
            {[
              { n: 1, label: "기본 정보" },
              { n: 2, label: "상품 선택" },
              { n: 3, label: "쿠폰" },
              { n: 4, label: "확인" },
            ].map((s, i) => (
              // 폰에서는 지금 단계만 글자를 보여 주므로, 그 칸은 글자 길이만큼 넓히고 글자는 한 줄로 고정한다(2026-12-13)
              <div key={s.n} className={`flex items-center min-w-0 ${i < 3 ? (createStep === s.n ? "flex-none sm:flex-1" : "flex-1") : ""}`}>
                <div className={`flex shrink-0 items-center gap-1.5 px-2 py-1 rounded-full text-[10px] font-medium whitespace-nowrap ${createStep >= s.n ? "bg-brand-600 text-white" : "bg-gray-200 text-gray-400"}`}>
                  <span className="w-3.5 h-3.5 shrink-0 rounded-full bg-white/20 flex items-center justify-center text-[8px] font-bold">{s.n}</span>
                  <span className={createStep === s.n ? "inline" : "hidden sm:inline"}>{s.label}</span>
                </div>
                {i < 3 && <div className={`flex-1 min-w-[12px] h-px mx-1.5 ${createStep > s.n ? "bg-brand-400" : "bg-gray-200"}`} />}
              </div>
            ))}
          </div>

          <div className="p-5 space-y-4 max-h-[60vh] overflow-y-auto">
            {/* 2026-12-20 스트림 키가 바뀐 뒤 아직 새 키로 방송하지 않았으면 생성 창 맨 위에 크게 알린다 */}
            {ivsEnabled && ivsInfo?.points?.alert?.keyChangedAt && (
              <StreamKeyChangedNotice changedAt={ivsInfo.points.alert.keyChangedAt} streamKey={ivsInfo.channel?.streamKey || ""} />
            )}
            {createStep === 1 && (
              <>
                <ChannelAppearancePicker value={appearSellerId} onChange={setAppearSellerId} />
                <div>
                  <label className="text-xs font-bold text-gray-700 flex items-center gap-1"><Icon name="ProductName_icon" size={14} /> 라이브 제목 <span className="text-red-500">*</span></label>
                  <input type="text" className="input-field mt-1.5" placeholder="예: 봄 신상품 특가 라이브" value={form.title} onChange={e => setForm({ ...form, title: e.target.value })} />
                </div>
                <LiveShareSloganField value={form.shareSlogan} onChange={shareSlogan => setForm({ ...form, shareSlogan })} />
                <div>
                  <label className="text-xs font-bold text-gray-700 flex items-center gap-1"><Icon name="ShortDescription_icon" size={14} /> 설명</label>
                  <textarea className="input-field mt-1.5 h-20 resize-none" placeholder="라이브 방송 소개글" value={form.description} onChange={e => setForm({ ...form, description: e.target.value })} />
                </div>
                {/* 썸네일 이미지 — 인앱 라이브 시스템 복원 시(FEATURE_LIVE_COMMERCE=true) 자동 노출 */}
                {FEATURE_LIVE_COMMERCE && (
                  <div>
                    <label className="text-xs font-bold text-gray-700 flex items-center gap-1"><Icon name="ProductThumbnail_icon" size={14} /> 썸네일 이미지</label>
                    <div className="mt-1.5">
                      <ImageUploader images={form.thumbnailImage ? [form.thumbnailImage] : []} onChange={urls => setForm({ ...form, thumbnailImage: urls[0] || "" })} maxImages={1} compact />
                    </div>
                  </div>
                )}
                <div>
                  <label className="text-xs font-bold text-gray-700 flex items-center gap-1"><Icon name="Calendar" size={12} /> 방송 방식</label>
                  <div className="mt-1.5 grid grid-cols-2 gap-2">
                    {([
                      { id: "now", label: "바로 방송", desc: "생성 후 '시작'을 누르면 방송" },
                      { id: "reserve", label: "예약 방송", desc: "날짜·시간을 미리 공지" },
                    ] as const).map((opt) => {
                      const selected = scheduleMode === opt.id;
                      return (
                        <button
                          key={opt.id}
                          type="button"
                          onClick={() => {
                            setScheduleMode(opt.id);
                            if (opt.id === "now") setForm((f) => ({ ...f, scheduledAt: "" }));
                          }}
                          className={`rounded-xl border-2 px-3 py-2.5 text-left transition-colors ${selected ? "border-brand-500 bg-brand-50" : "border-gray-100 bg-white hover:border-gray-200"}`}
                        >
                          <span className={`block text-sm font-bold ${selected ? "text-gray-900" : "text-gray-600"}`}>{opt.label}</span>
                          <span className="block text-[11px] text-gray-400 mt-0.5 leading-tight">{opt.desc}</span>
                        </button>
                      );
                    })}
                  </div>
                  {scheduleMode === "reserve" && (
                    <ScheduledTimePicker
                      value={form.scheduledAt}
                      onChange={(v) => setForm((f) => ({ ...f, scheduledAt: v }))}
                      autoOpen={!form.scheduledAt}
                      // 시간을 고르지 않고 닫으면 바로 방송으로 되돌린다
                      onCancel={() => { if (!form.scheduledAt) setScheduleMode("now"); }}
                    />
                  )}
                  {scheduleMode === "reserve" && form.scheduledAt && (
                    <p className="text-[11px] text-gray-400 mt-1.5">예약 시간은 셀러샵과 라이브 페이지에 안내돼요. 방송은 그 시간에 '시작'을 눌러 주세요.</p>
                  )}
                </div>
                {/* ★ 방송 방식 (2026-11-30): ① 링크로 연결(YouTube·Facebook 등 — 링크 칸 하나, 링크로 자동 구분) ② 자체 송출(포인트 사용)
                    링크로 연결은 관리자 SNS 라이브 연동 토글, 자체 송출은 항상 보이고 포인트가 없으면 충전 안내가 나온다. */}
                {(enableSnsLive || ivsEnabled) && (
                <div data-testid="live-mode-section">
                  <label className="text-xs font-bold text-gray-700 flex items-center gap-1">
                    <Icon name="SnsLiveStream_icon" size={14} /> 방송 연결
                  </label>
                  {enableSnsLive && ivsEnabled && (
                    <div className="grid grid-cols-2 gap-2 mt-2" role="radiogroup" aria-label="방송 연결 방법">
                      {([
                        { key: "link" as const, title: "링크로 연결", desc: "YouTube·Facebook 방송을 그대로 보여 줘요" },
                        { key: "ivs" as const, title: "자체 송출", desc: "K-LIVE 앱·OBS·PRISM으로 방송 (포인트 사용)" },
                      ]).map((o) => {
                        const on = form.liveMode === o.key;
                        return (
                          <button
                            key={o.key}
                            type="button"
                            role="radio"
                            aria-checked={on}
                            data-testid={`live-mode-${o.key}`}
                            onClick={() => { if (o.key === "ivs") loadIvsInfo(); setForm((f) => ({ ...f, liveMode: o.key })); setYtDetectError(""); setFbDetectError(""); }}
                            className={`text-left p-3 rounded-xl border-2 transition-all ${on ? "border-brand-500 bg-brand-50/60 shadow-sm" : "border-gray-200 hover:border-gray-300"}`}
                          >
                            <span className="flex items-center gap-1.5 text-[12px] font-bold text-gray-900">
                              <span className={`w-3.5 h-3.5 rounded-full border-2 flex items-center justify-center ${on ? "border-brand-500" : "border-gray-300"}`}>{on && <span className="w-1.5 h-1.5 rounded-full bg-brand-500" />}</span>
                              {o.title}
                            </span>
                            <span className="block mt-1 pl-5 text-[10px] text-gray-500 leading-relaxed">{o.desc}</span>
                          </button>
                        );
                      })}
                    </div>
                  )}

                  {/* ① 링크로 연결 */}
                  {liveModeEff === "link" && enableSnsLive && (
                    <div className="mt-2 space-y-2" data-testid="live-link-section">
                      <div className="relative">
                        <input
                          type="url"
                          className="input-field text-sm pr-28"
                          placeholder="YouTube 또는 Facebook 방송 링크를 넣어 주세요"
                          value={form.externalUrl}
                          onChange={e => { setForm({ ...form, externalUrl: e.target.value }); setYtDetectError(""); setFbDetectError(""); }}
                          data-testid="live-link-input"
                          aria-label="방송 링크"
                        />
                        {linkPlatform && (
                          <span
                            className="absolute right-2 top-1/2 -translate-y-1/2 inline-flex items-center gap-1 rounded-full px-2 py-0.5 text-[10px] font-bold text-white"
                            style={{ backgroundColor: PLATFORM_COLOR[linkPlatform] }}
                            data-testid="live-link-badge"
                          >
                            {PLATFORM_LABEL[linkPlatform]}
                          </span>
                        )}
                      </div>
                      {form.externalUrl.trim() ? (
                        linkPlatform ? (
                          <p className="text-[11px] text-green-600 flex items-center gap-1" data-testid="live-link-ok">
                            <Icon name="Check" size={11} />
                            {linkPlatform === "YOUTUBE" && "YouTube 방송이에요. 시청 페이지에 방송이 나오고 YouTube 채팅이 함께 보여요."}
                            {linkPlatform === "FACEBOOK" && (fbConn?.connected ? "Facebook 방송이에요. 시청 페이지에 방송이 나오고 Facebook 댓글을 주고받아요." : "Facebook 방송이에요. 시청 페이지에 방송이 나와요.")}
                            {(linkPlatform === "INSTAGRAM" || linkPlatform === "TIKTOK") && `${PLATFORM_LABEL[linkPlatform]} 방송이에요. 시청 페이지에서 ${PLATFORM_LABEL[linkPlatform]} 방송으로 이동하는 버튼이 보여요.`}
                          </p>
                        ) : (
                          <p className="text-[11px] text-red-500 flex items-center gap-1" data-testid="live-link-bad">
                            <Icon name="Warning" size={11} /> 방송 링크가 맞는지 확인해 주세요. (YouTube·Facebook 방송 링크)
                          </p>
                        )
                      ) : null}
                      {linkPlatform === "FACEBOOK" && fbConn && !fbConn.connected && (
                        <div className="flex items-start gap-1.5 p-2.5 bg-[#f0f6ff] border border-blue-100 rounded-xl">
                          <Icon name="Info" size={12} className="text-[#1877F2] flex-shrink-0 mt-0.5" />
                          <p className="text-[11px] text-gray-700 leading-relaxed">
                            Facebook 페이지를 연결하면 댓글도 함께 볼 수 있어요.{" "}
                            <button type="button" onClick={() => { resetCreate(); openChannels("facebook"); }} className="font-bold text-[#1877F2] underline">채널 연동에서 연결하기</button>
                          </p>
                        </div>
                      )}

                      {/* 방송 전이라면: 링크 없이 만들고, 시작 후 자동 연결 / 내 방송 찾기 */}
                      {!form.externalUrl.trim() && (
                        <div className="rounded-xl border border-gray-100 bg-gray-50/70 p-3 space-y-2.5" data-testid="live-wait-section">
                          {(ytOauth?.connected || fbConn?.connected) && (
                            <div className="flex flex-wrap items-center gap-1.5">
                              <span className="text-[11px] font-bold text-gray-700 mr-1">지금 방송 중이라면</span>
                              {ytOauth?.connected && (
                                <button type="button" onClick={handleMyLiveDetect} disabled={ytDetecting} className={buttonClass("secondary", "sm", { className: "h-7 text-[11px]" })} data-testid="live-find-yt">
                                  {ytDetecting ? <Loader2 size={11} className="animate-spin" /> : <Icon name="YouTube_icon" size={12} />} 내 YouTube 방송 찾기
                                </button>
                              )}
                              {fbConn?.connected && (
                                <button type="button" onClick={handleFbLiveDetect} disabled={fbDetecting} className={buttonClass("secondary", "sm", { className: "h-7 text-[11px]" })} data-testid="live-find-fb">
                                  {fbDetecting ? <Loader2 size={11} className="animate-spin" /> : <span className="flex h-3 w-3 items-center justify-center rounded-[3px] bg-[#1877F2] text-[8px] font-black leading-none text-white">f</span>} 내 Facebook 방송 찾기
                                </button>
                              )}
                            </div>
                          )}
                          {ytDetectError && <p className="text-[11px] text-red-500 flex items-center gap-1"><Icon name="Warning" size={11} /> {ytDetectError}</p>}
                          {fbDetectError && <p className="text-[11px] text-red-500 flex items-center gap-1"><Icon name="Warning" size={11} /> {fbDetectError}</p>}

                          <div>
                            <p className="text-[11px] font-bold text-gray-700">아직 방송 전이라면, 어디에서 방송하나요? <span className="font-normal text-gray-400">(선택)</span></p>
                            <div className="mt-1.5 grid grid-cols-2 gap-2">
                              {(["YOUTUBE", "FACEBOOK"] as const).map((p) => {
                                const on = form.waitPlatform === p;
                                return (
                                  <button
                                    key={p}
                                    type="button"
                                    onClick={() => setForm((f) => ({ ...f, waitPlatform: on ? null : p }))}
                                    data-testid={`live-wait-${p}`}
                                    className={`flex items-center justify-center gap-1.5 rounded-lg border-2 px-2 py-2 text-[11px] font-bold transition-colors ${on ? "" : "border-gray-200 bg-white text-gray-600 hover:border-gray-300"}`}
                                    style={on ? { borderColor: PLATFORM_COLOR[p], backgroundColor: `${PLATFORM_COLOR[p]}10`, color: "#111827" } : undefined}
                                  >
                                    <span className="w-2 h-2 rounded-full" style={{ backgroundColor: PLATFORM_COLOR[p] }} />
                                    {PLATFORM_LABEL[p]}에서 방송
                                  </button>
                                );
                              })}
                            </div>
                            {form.waitPlatform && (
                              <p className="mt-1.5 text-[10px] text-gray-500 leading-relaxed">
                                {(form.waitPlatform === "YOUTUBE" ? ytOauth?.connected : fbConn?.connected)
                                  ? `라이브를 시작하면 내 ${PLATFORM_LABEL[form.waitPlatform]} 방송을 찾아 자동으로 연결해요.`
                                  : `채널 연동에서 ${PLATFORM_LABEL[form.waitPlatform]} 계정을 연결해 두면 시작 후 자동으로 연결돼요. 아니면 방송을 시작한 뒤 라이브 카드에 링크를 넣어 주세요.`}
                              </p>
                            )}
                          </div>

                          {/* YouTube 채널 주소로 찾기 (YouTube 계정 연결 없이) */}
                          {!ytOauth?.connected && youtubeApiEnabled !== false && (
                            <details className="group" open={form.youtubeMode === "channel"} onToggle={(e) => { const open = (e.currentTarget as HTMLDetailsElement).open; setForm((f) => ({ ...f, youtubeMode: open ? "channel" : "url" })); }}>
                              <summary className="cursor-pointer list-none text-[11px] font-semibold text-gray-600 flex items-center gap-1">
                                <Icon name="YouTube_icon" size={12} /> YouTube 채널 주소로 진행 중인 방송 찾기
                                <Icon name="ArrowDown" size={10} className="transition-transform group-open:rotate-180" />
                              </summary>
                              <div className="mt-1.5 flex gap-2">
                                <input
                                  type="text"
                                  className="input-field text-sm flex-1"
                                  placeholder="채널 URL 또는 채널 ID (예: @내채널 / UCxxx...)"
                                  value={form.youtubeChannelInput}
                                  onChange={e => { setForm({ ...form, youtubeChannelInput: e.target.value }); setYtDetectError(""); }}
                                />
                                <button
                                  type="button"
                                  onClick={handleYoutubeDetect}
                                  disabled={ytDetecting || !form.youtubeChannelInput.trim()}
                                  className="px-3 py-2 bg-brand-600 text-white rounded-xl text-xs font-bold hover:bg-brand-700 disabled:opacity-40 flex items-center gap-1 flex-shrink-0"
                                >
                                  {ytDetecting ? <Loader2 size={12} className="animate-spin" /> : <Icon name="Search" size={12} />}
                                  {ytDetecting ? "찾는 중" : "찾기"}
                                </button>
                              </div>
                            </details>
                          )}
                        </div>
                      )}

                      {/* OBS·PRISM → YouTube 송출 키 (선택) */}
                      {(linkPlatform === "YOUTUBE" || (!form.externalUrl.trim() && form.waitPlatform === "YOUTUBE")) && (
                        <details className="rounded-xl border border-brand-200 bg-brand-50/60 p-3 group">
                          <summary className="cursor-pointer list-none text-[11px] font-bold text-brand-800 flex items-center gap-1">
                            <Icon name="StreamKey_icon" size={14} /> OBS·PRISM으로 YouTube에 송출한다면 — 스트림 키 저장 (선택)
                            <Icon name="ArrowDown" size={10} className="ml-auto transition-transform group-open:rotate-180" />
                          </summary>
                          <p className="mt-1.5 text-[10px] text-brand-700/80 leading-relaxed">
                            YouTube 스튜디오의 스트림 키를 넣어 두면 라이브 카드의 <b>송출 설정</b>에서 서버 주소와 함께 바로 복사할 수 있어요.
                          </p>
                          <input
                            type="text"
                            className="input-field mt-1.5 text-sm font-mono"
                            placeholder="예: abcd-efgh-ijkl-mnop-qrst"
                            value={form.youtubeStreamKey}
                            onChange={e => setForm({ ...form, youtubeStreamKey: e.target.value })}
                          />
                        </details>
                      )}
                    </div>
                  )}

                  {/* ② 자체 송출(IVS): 송출 서버·스트림 키는 생성 후 "송출 설정"에서 확인 */}
                  {liveModeEff === "ivs" && ivsEnabled && (
                    <div className="mt-2 p-3 bg-brand-50/60 border border-brand-200 rounded-xl space-y-1.5" data-testid="live-ivs-section">
                      <p className="text-[11px] font-bold text-brand-800 flex items-center gap-1">
                        <Icon name="Broadcast_icon" size={14} /> K LIVE BOX 자체 송출
                      </p>
                      <p className="text-[10px] text-brand-700/80 leading-relaxed">
                        라이브 생성 후 카드의 <b>송출 설정</b>을 여세요. {(hostRoom || !channelRoomNo) && "안드로이드는 K-LIVE 앱에서 바로 시작할 수 있어요. "}
                        PRISM·OBS는 서버 주소와 스트림 키를 입력하고 송출을 켠 뒤 카드에서 <b>시작</b>을 누르세요. 사용한 만큼 포인트가 차감돼요.
                      </p>
                      {channelRoomNo > 0 && <p className="text-xs font-semibold text-brand-800">모든 방송실이 채널 지갑의 포인트를 함께 사용합니다.</p>}
                      {ivsInfo?.points ? <IvsPointSummary points={ivsInfo.points} compact /> : <button type="button" className="text-xs text-brand-700 underline" onClick={loadIvsInfo}>송출 포인트 다시 조회</button>}
                      <SimulcastToggle compact />
                      {ivsInfo?.channelError && (
                        <p className="text-[10px] text-red-600 leading-relaxed"><Icon name="Warning" size={11} className="mr-1 align-text-bottom" />{ivsInfo.channelError}</p>
                      )}
                    </div>
                  )}
                </div>
                )}
              </>
            )}
            {createStep === 2 && (
              <>
                <div className="flex items-center justify-between">
                  <p className="text-xs text-gray-500">라이브에서 판매할 상품을 선택하고 순서와 특가를 설정하세요.</p>
                  <span className="text-[11px] font-bold text-brand-700 bg-brand-50 px-2 py-1 rounded-lg">
                    <Hash size={10} className="inline mr-0.5" />{form.selectedProducts.length}개 선택
                  </span>
                </div>

                {/* ★ 선택된 상품 순서 관리 영역 */}
                {form.selectedProducts.length > 0 && (
                  <div className="bg-brand-50 rounded-xl p-3 border border-brand-100">
                    <p className="text-[10px] font-bold text-brand-700 mb-2 flex items-center gap-1">
                      <GripVertical size={10} /> 상품 순서 (번호 = 방송 중 표시 번호) · 라이브 특가는 선택 입력(판매가보다 낮게 · 방송 중에만 적용)
                    </p>
                    <div className="space-y-1.5">
                      {form.selectedProducts.map((pid, idx) => {
                        const p = products.find(pp => pp.id === pid);
                        if (!p) return null;
                        return (
                          <div key={pid} data-testid="selected-live-product" className="min-w-0 space-y-2 bg-white rounded-lg p-2 border border-brand-200/50">
                            <div className="flex items-center gap-2">
                              <HexNumBadge size={24} className="flex-shrink-0">
                                {idx + 1}
                              </HexNumBadge>
                              <ProductImage src={p.thumbnail} alt="" className="w-8 h-8 rounded object-cover flex-shrink-0" />
                              <div className="flex-1 min-w-0">
                                <p className="text-xs font-medium text-gray-800 break-all">{p.name}</p>
                                <p className="text-[11px] text-gray-600">{formatPrice(p.basePrice)}</p>
                              </div>
                            </div>
                            <div className="flex items-center gap-1">
                              {/* 라이브 특가 (선택) — 숫자만 */}
                              <input
                                type="text"
                                inputMode="numeric"
                                placeholder="특가(선택)"
                                aria-label={`${idx + 1}번 라이브 특가(선택)`}
                                className="min-w-0 flex-1 text-xs border border-gray-200 rounded-lg px-2 py-1.5 focus:ring-1 focus:ring-brand-200"
                                value={form.livePrices[pid] || ""}
                                onChange={e => {
                                  const v = e.target.value.replace(/[^0-9]/g, "");
                                  setForm(prev => ({ ...prev, livePrices: { ...prev.livePrices, [pid]: v } }));
                                }}
                              />
                              <div className="flex items-center gap-0.5 flex-shrink-0">
                                <button
                                  type="button" aria-label={`${idx + 1}번 위로 이동`}
                                  onClick={() => setForm({ ...form, selectedProducts: moveProduct(form.selectedProducts, idx, -1) })}
                                  disabled={idx === 0}
                                  className="p-2 text-gray-400 hover:text-gray-600 disabled:opacity-20 rounded"
                                >
                                  <Icon name="ArrowRight" size={12} className="-rotate-90" />
                                </button>
                                <button
                                  type="button" aria-label={`${idx + 1}번 아래로 이동`}
                                  onClick={() => setForm({ ...form, selectedProducts: moveProduct(form.selectedProducts, idx, 1) })}
                                  disabled={idx === form.selectedProducts.length - 1}
                                  className="p-2 text-gray-400 hover:text-gray-600 disabled:opacity-20 rounded"
                                >
                                  <Icon name="ArrowRight" size={12} className="rotate-90" />
                                </button>
                                <button
                                  type="button" aria-label={`${idx + 1}번 삭제`}
                                  onClick={() => setForm({ ...form, selectedProducts: form.selectedProducts.filter(id => id !== pid) })}
                                  className="p-2 text-red-400 hover:text-red-600 rounded ml-0.5"
                                >
                                  <X size={12} />
                                </button>
                              </div>
                            </div>
                          </div>
                        );
                      })}
                    </div>
                  </div>
                )}

                {channelRoomNo === 0 && (
                  <button type="button" onClick={() => setQuickCreate(true)} className={buttonClass("secondary", "sm", { className: "w-full h-9 text-[12px] gap-1" })} data-testid="quick-product-create">
                    <Icon name="Plus" size={14} /> 빠른 상품 등록
                  </button>
                )}

                {productsFailed && (
                  <p role="alert" className="text-sm text-red-700">
                    최신 상품 목록을 불러오지 못했어요. <button type="button" className="underline" onClick={fetchProducts}>다시 시도</button>
                  </p>
                )}
                {/* 상품 탭 (내 상품 / K 라이브 박스 상품) */}
                {(() => {
                  const ownCount = products.filter(p => p.isOwn).length;
                  const brickCount = products.length - ownCount;
                  return (
                    <div className="flex items-center gap-1 bg-gray-50 rounded-xl p-1">
                      <button
                        type="button"
                        onClick={() => setProductTab("own")}
                        className={`flex-1 px-3 py-1.5 rounded-lg text-xs font-medium transition-all ${productTab === "own" ? "bg-white text-brand-700 shadow-sm" : "text-gray-500 hover:text-gray-700"}`}
                      >
                        내 상품 <span className="text-[10px] text-gray-400">({ownCount})</span>
                      </button>
                      <button
                        type="button"
                        onClick={() => setProductTab("brick")}
                        className={`flex-1 px-3 py-1.5 rounded-lg text-xs font-medium transition-all ${productTab === "brick" ? "bg-white text-brand-700 shadow-sm" : "text-gray-500 hover:text-gray-700"}`}
                      >
                        K LIVE BOX 상품 <span className="text-[10px] text-gray-400">({brickCount})</span>
                      </button>
                    </div>
                  );
                })()}

                {/* 상품 목록 (선택/해제) */}
                <div className="space-y-2 max-h-60 overflow-y-auto border border-gray-100 rounded-xl p-2">
                  {(() => {
                    const filtered = products.filter(p => (productTab === "own" ? p.isOwn : !p.isOwn));
                    if (filtered.length === 0) {
                      return (
                        <p className="text-xs text-gray-400 text-center py-8">
                          {channelRoomNo > 0
                            ? "방송에 올릴 상품이 없어요. 파트너·에이전시 화면의 라이브 커머스 › 채널 상품 담기에서 담으면 모든 방송실에 바로 나와요."
                            : productTab === "own"
                            ? "직접 등록한 상품이 없습니다. 상품관리에서 등록해주세요."
                            : "담은 K LIVE BOX 상품이 없어요. 상품 관리 › 상품 담기에서 담으면 바로 여기에 나와요."}
                        </p>
                      );
                    }
                    return filtered.map(p => {
                    const isSelected = form.selectedProducts.includes(p.id);
                    const selectedIdx = form.selectedProducts.indexOf(p.id);
                    return (
                      <label key={p.id} className={`flex items-center gap-3 p-2.5 rounded-xl cursor-pointer transition-all ${isSelected ? "bg-brand-50 border border-brand-200" : "hover:bg-gray-50 border border-transparent"}`}>
                        <input type="checkbox" checked={isSelected} onChange={e => {
                          if (e.target.checked) setForm({ ...form, selectedProducts: [...form.selectedProducts, p.id] });
                          else setForm({ ...form, selectedProducts: form.selectedProducts.filter(id => id !== p.id) });
                        }} className="accent-brand-600 w-4 h-4" />
                        {isSelected && (
                          <HexNumBadge size={20} fontSize={9} className="flex-shrink-0">
                            {selectedIdx + 1}
                          </HexNumBadge>
                        )}
                        <ProductImage src={p.thumbnail} alt={p.name || ""} className="w-12 h-12 rounded-lg object-cover" />
                        <div className="flex-1 min-w-0">
                          <p className="text-xs font-medium text-gray-800 truncate">{p.name}</p>
                          <p className="text-[10px] text-gray-400">{formatPrice(p.basePrice)}</p>
                        </div>
                      </label>
                    );
                    });
                  })()}
                </div>
              </>
            )}
            {createStep === 3 && (
              <>
                {/* Coupons */}
                <div>
                  <div className="flex items-center justify-between mb-2">
                    <label className="text-xs font-bold text-gray-700 flex items-center gap-1"><Icon name="Tag" size={12} /> 라이브 쿠폰</label>
                    <button
                      type="button"
                      onClick={() => setShowCouponForm(v => !v)}
                      className={buttonClass("secondary", "sm", { className: "h-7 px-2.5 gap-1 text-[11px]" })}
                    >
                      <Icon name="Plus" size={11} /> 쿠폰 추가
                    </button>
                  </div>

                  {/* 쿠폰 입력 폼 */}
                  {showCouponForm && (
                    <div className="bg-brand-50/60 border border-brand-100 rounded-xl p-3 space-y-2.5 mb-2">
                      <div>
                        <label className="text-[11px] font-semibold text-gray-600">쿠폰 코드</label>
                        <input
                          type="text"
                          className="input-field text-sm mt-1 uppercase"
                          placeholder="비워두면 자동 생성"
                          value={couponDraft.code}
                          onChange={e => setCouponDraft(d => ({ ...d, code: e.target.value.toUpperCase() }))}
                        />
                      </div>
                      <div className="grid grid-cols-2 gap-2">
                        <div>
                          <label className="text-[11px] font-semibold text-gray-600">할인 유형</label>
                          <div className="flex gap-1.5 mt-1">
                            {([["PERCENT", "정률(%)"], ["AMOUNT", "정액(원)"]] as const).map(([val, label]) => (
                              <button key={val} type="button"
                                onClick={() => setCouponDraft(d => ({ ...d, discountType: val }))}
                                className={`flex-1 py-1.5 text-[11px] font-bold rounded-lg border-2 transition-all ${couponDraft.discountType === val ? "border-brand-400 bg-brand-100 text-brand-700" : "border-gray-200 text-gray-500 hover:border-gray-300"}`}
                              >{label}</button>
                            ))}
                          </div>
                        </div>
                        <div>
                          <label className="text-[11px] font-semibold text-gray-600">할인 값</label>
                          <input type="number" className="input-field text-sm mt-1"
                            placeholder={couponDraft.discountType === "PERCENT" ? "예: 10" : "예: 5000"}
                            value={couponDraft.discountValue}
                            onChange={e => setCouponDraft(d => ({ ...d, discountValue: e.target.value }))}
                          />
                        </div>
                      </div>
                      <div className="grid grid-cols-2 gap-2">
                        <div>
                          <label className="text-[11px] font-semibold text-gray-600">최소 구매 금액</label>
                          <input type="number" className="input-field text-sm mt-1" placeholder="0 (제한 없음)"
                            value={couponDraft.minOrderAmount}
                            onChange={e => setCouponDraft(d => ({ ...d, minOrderAmount: e.target.value }))}
                          />
                        </div>
                        <div>
                          <label className="text-[11px] font-semibold text-gray-600">발급 수량 제한</label>
                          <input type="number" className="input-field text-sm mt-1" placeholder="무제한"
                            value={couponDraft.maxCount}
                            onChange={e => setCouponDraft(d => ({ ...d, maxCount: e.target.value }))}
                          />
                        </div>
                      </div>
                      <div>
                        <label className="text-[11px] font-semibold text-gray-600">사용 기간</label>
                        <div className="flex items-center gap-2 mt-1">
                          <span className="text-[11px] text-gray-500">라이브 종료 후</span>
                          <input type="number" className="input-field text-sm w-16"
                            value={couponDraft.validDays}
                            onChange={e => setCouponDraft(d => ({ ...d, validDays: e.target.value }))}
                          />
                          <span className="text-[11px] text-gray-500">일간 유효</span>
                        </div>
                      </div>
                      {/* 하단 버튼: 왼쪽 취소 · 오른쪽 주 버튼 */}
                      <div className="flex gap-2">
                        <button type="button" onClick={() => setShowCouponForm(false)}
                          className={buttonClass("secondary", "md", { className: "px-4" })}>
                          취소
                        </button>
                        <button
                          type="button"
                          onClick={() => {
                            if (!couponDraft.discountValue || Number(couponDraft.discountValue) <= 0) return;
                            setPendingCoupons(prev => [...prev, { ...couponDraft }]);
                            setCouponDraft({ code: "", discountType: "PERCENT", discountValue: "", minOrderAmount: "", validDays: "7", maxCount: "" });
                            setShowCouponForm(false);
                          }}
                          disabled={!couponDraft.discountValue || Number(couponDraft.discountValue) <= 0}
                          className={buttonClass("primary", "md", { className: "flex-1 gap-1" })}
                        >
                          <Icon name="Plus" size={13} /> 쿠폰 추가
                        </button>
                      </div>
                    </div>
                  )}

                  {/* 추가된 쿠폰 목록 */}
                  {pendingCoupons.length > 0 && (
                    <div className="space-y-1.5">
                      {pendingCoupons.map((c, idx) => (
                        <div key={idx} className="flex items-center gap-2.5 p-2.5 bg-white border border-brand-100 rounded-xl">
                          <div className="w-10 h-10 rounded-lg bg-brand-50 flex flex-col items-center justify-center flex-shrink-0">
                            <span className="text-[12px] font-bold text-brand-700 leading-none">
                              {c.discountValue}{c.discountType === "PERCENT" ? "%" : ""}
                            </span>
                            {c.discountType === "AMOUNT" && <span className="text-[8px] text-brand-500">원</span>}
                          </div>
                          <div className="flex-1 min-w-0">
                            <p className="text-[11px] font-mono font-bold text-gray-700">{c.code || "자동생성"}</p>
                            <p className="text-[10px] text-gray-400">
                              종료 후 {c.validDays}일
                              {c.minOrderAmount ? ` · ${formatPrice(Number(c.minOrderAmount))} 이상` : ""}
                              {c.maxCount ? ` · ${c.maxCount}개 한정` : ""}
                            </p>
                          </div>
                          <button type="button" onClick={() => setPendingCoupons(prev => prev.filter((_, i) => i !== idx))}
                            className="p-1 text-red-400 hover:text-red-600 rounded flex-shrink-0">
                            <X size={13} />
                          </button>
                        </div>
                      ))}
                    </div>
                  )}
                  {pendingCoupons.length === 0 && !showCouponForm && (
                    <p className="text-[11px] text-gray-400 text-center py-2">쿠폰 없음 (라이브 생성 후 쿠폰 관리에서도 추가 가능)</p>
                  )}
                </div>
              </>
            )}
            {createStep === 4 && (
              <div className="space-y-3">
                <div className="bg-gray-50 rounded-xl p-4 space-y-2">
                  <p className="text-xs font-bold text-gray-700 flex items-center gap-1"><Icon name="ProductDetailPage_icon" size={14} /> 라이브 정보 확인</p>
                  <div className="text-xs text-gray-600 space-y-1">
                    <p>제목: <span className="font-medium text-gray-900">{form.title || "-"}</span></p>
                    <p className="break-words">공유 카드 슬로건 · {normalizeLiveSlogan(form.shareSlogan) || "기본 문구 사용"}</p>
                    <p>설명: {form.description || "-"}</p>
                    <p>방송 방식: {scheduleMode === "reserve" && form.scheduledAt
                      ? <span className="font-medium text-gray-900">예약 방송 · {formatScheduled(form.scheduledAt.slice(0, 10), Number(form.scheduledAt.slice(11, 13)), Number(form.scheduledAt.slice(14, 16)))}</span>
                      : <span className="font-medium text-gray-900">바로 방송 (생성 후 '시작'을 누르면 방송이 시작돼요)</span>}</p>
                    <p>송출: {createPlatform === "IVS"
                      ? <span className="font-medium text-gray-900">자체 송출</span>
                      : createPlatform
                        ? <span className="font-medium text-gray-900">{PLATFORM_LABEL[createPlatform]} {form.externalUrl.trim() ? <span className="font-normal text-gray-500 break-all">({form.externalUrl.trim()})</span> : <span className="font-normal text-gray-500">(방송 시작 후 연결)</span>}</span>
                        : "링크 없음"}</p>
                    <p>선택 상품: {form.selectedProducts.length}개</p>
                    {pendingCoupons.length > 0 && <p>쿠폰: {pendingCoupons.length}개 예정</p>}
                    {FEATURE_LIVE_COMMERCE && form.thumbnailImage && (
                      <div className="mt-2">
                        <img src={form.thumbnailImage} alt="썸네일" className="w-32 h-20 object-cover rounded-lg" />
                      </div>
                    )}
                  </div>
                </div>
                {/* 상품 순서 미리보기 */}
                {form.selectedProducts.length > 0 && (
                  <div className="bg-gray-50 rounded-xl p-4">
                    <p className="text-xs font-bold text-gray-700 mb-2 flex items-center gap-1">
                      <Hash size={11} /> 상품 번호 순서
                    </p>
                    <div className="space-y-1">
                      {form.selectedProducts.map((pid, idx) => {
                        const p = products.find(pp => pp.id === pid);
                        return (
                          <div key={pid} className="flex items-center gap-2 text-xs">
                            <HexNumBadge size={20} fontSize={9}>
                              {idx + 1}
                            </HexNumBadge>
                            <span className="text-gray-800 truncate flex-1">{p?.name || "알 수 없음"}</span>
                            {form.livePrices[pid] && (
                              <span className="text-red-500 font-medium">{formatPrice(Number(form.livePrices[pid]))}</span>
                            )}
                          </div>
                        );
                      })}
                    </div>
                  </div>
                )}
                <div className="bg-brand-50 rounded-xl p-3 flex items-start gap-2">
                  <Icon name="Warning" size={14} className="text-brand-500 flex-shrink-0 mt-0.5" />
                  <div className="text-[11px] text-brand-700">
                    <p className="font-medium">라이브 생성 후 안내</p>
                    {createPlatform === "IVS" && (
                      <p className="mt-0.5">• 라이브 카드 → 송출 설정에서 {(hostRoom || !channelRoomNo) && "K-LIVE 앱 또는 "}PRISM·OBS 연결 방법을 확인하세요.</p>
                    )}
                    {createPlatform === "FACEBOOK" && (
                      <p className="mt-0.5">• {fbConn?.connected ? "Facebook 댓글이 채팅에 함께 보이고, 우리 채팅은 내 페이지 이름으로 Facebook 댓글에 올라가요" : "채널 연동에서 Facebook 페이지를 연결하면 댓글도 주고받을 수 있어요"}</p>
                    )}
                    {createPlatform === "YOUTUBE" && (
                      form.youtubeStreamKey.trim()
                        ? <p className="mt-0.5">• 입력한 YouTube 스트림 키로 송출합니다 (라이브 카드의 송출 설정에서 확인)</p>
                        : <p className="mt-0.5">• 라이브 카드의 송출 설정에서 YouTube 스트림 키를 등록할 수 있습니다</p>
                    )}
                    <p className={createPlatform === "YOUTUBE" || createPlatform === "FACEBOOK" || createPlatform === "IVS" ? "" : "mt-0.5"}>• 카카오 알림톡으로 {CREW_LABEL}에게 알릴 수 있습니다</p>
                    {pendingCoupons.length > 0 && <p>• 등록한 쿠폰은 시청 페이지의 쿠폰 영역에 표시됩니다</p>}
                  </div>
                </div>
              </div>
            )}
          </div>

          <div className="flex items-center justify-between gap-2 px-5 py-4 border-t border-gray-100 bg-white">
            <button onClick={createStep === 1 ? resetCreate : () => setCreateStep((createStep - 1) as any)} className={buttonClass("secondary", "lg", { className: "min-w-[96px]" })}>
              {createStep === 1 ? "취소" : "이전"}
            </button>
            {createStep < 4 ? (
              <button onClick={async () => {
                if (createStep === 1) {
                  if (!form.title) { appAlert("제목을 입력하세요"); return; }
                  if (scheduleMode === "reserve" && !form.scheduledAt) { appAlert("예약 방송 날짜와 시간을 선택해 주세요"); return; }
                  let url = liveModeEff === "ivs" ? "" : form.externalUrl.trim();
                  // "www.youtube.com/..." 처럼 주소 앞부분을 빼고 넣은 경우 https:// 를 붙여 준다
                  if (url && !/^[a-z][a-z0-9+.-]*:\/\//i.test(url) && /^[\w-]+(\.[\w-]+)+(\/\S*)?$/.test(url)) {
                    url = `https://${url}`;
                    setForm((f) => ({ ...f, externalUrl: url }));
                  }
                  if (url && !/^https?:\/\/\S+$/i.test(url)) {
                    appAlert({ message: "외부 라이브 URL은 http:// 또는 https:// 로 시작하는 주소로 입력해 주세요.", type: "warning" });
                    return;
                  }
                  // 링크로 연결: YouTube·Facebook(·Instagram·TikTok) 방송 링크만 받는다
                  if (liveModeEff === "link" && enableSnsLive && url && !detectLivePlatform(url)) {
                    appAlert({ message: "방송 링크가 맞는지 확인해 주세요.\nYouTube 또는 Facebook 방송 링크를 넣어 주세요.", type: "warning" });
                    return;
                  }
                  if (form.scheduledAt) {
                    // 예정 시각은 한국 시간 기준 "YYYY-MM-DDTHH:mm"
                    const when = new Date(`${form.scheduledAt}:00+09:00`).getTime();
                    if (!Number.isNaN(when) && when < Date.now()) {
                      const ok = await appConfirm({
                        message: "예정 시간이 이미 지난 시각입니다.\n이대로 진행할까요?",
                        type: "confirm",
                        confirmText: "계속",
                      });
                      if (!ok) return;
                    }
                  }
                }
                setCreateStep((createStep + 1) as any);
              }} className={buttonClass("primary", "lg", { className: "min-w-[96px]" })}>다음</button>
            ) : (
              <button onClick={handleCreate} disabled={creating || !form.title} className={buttonClass("primary", "lg", { className: "min-w-[96px]" })}>
                {creating ? <Loader2 size={14} className="animate-spin" /> : <><Icon name="Lightning" size={14} className="inline mr-1" /> 라이브 생성</>}
              </button>
            )}
          </div>
        </Modal>
      )}

      <QuickLiveProductModal
        open={quickCreate}
        onClose={() => setQuickCreate(false)}
        onCreated={handleQuickCreated}
      />

      {/* ============ Chat Manager Modal ============ */}
      {showChatManager && (
        <Modal title="채팅 관리" onClose={() => setShowChatManager(null)} wide>
          {/* 채팅·효과·설정·통계(2026-12-16) */}
          <LiveChatManager liveId={showChatManager} />
        </Modal>
      )}

      {/* ============ Detail Modal ============ */}
      {detailLive && (
        <Modal title={detailLive.title} onClose={() => setShowDetail(null)}>
          <div className="p-5 space-y-4 max-h-[70vh] overflow-y-auto">
            <div className="grid grid-cols-3 gap-3">
              {[
                { label: "시청자", value: detailLive.viewerCount, sub: `최고 ${detailLive.peakViewerCount}` },
                { label: "좋아요", value: detailLive.likeCount },
                { label: "채팅", value: detailLive._count.chatMessages },
              ].map(s => (
                <div key={s.label} className="bg-gray-50 rounded-xl p-3 text-center">
                  <p className="text-lg font-bold text-gray-900">{s.value.toLocaleString()}</p>
                  <p className="text-[10px] text-gray-400">{s.label}</p>
                  {s.sub && <p className="text-[10px] text-gray-300">{s.sub}</p>}
                </div>
              ))}
            </div>

            {/* RTMP/스트림 키 — YouTube·자체 송출 라이브에서 값이 있을 때만 표시 */}
            {(detailLive.platform === "YOUTUBE" || detailLive.platform === "IVS") && detailLive.rtmpUrl && (
              <div className="bg-gray-50 rounded-xl p-3">
                <p className="text-xs font-bold text-gray-600 mb-1 flex items-center gap-1"><Icon name="Broadcast_icon" size={13} /> RTMP 서버</p>
                <div className="flex items-center gap-2">
                  <code className="text-[11px] bg-white px-2.5 py-1.5 rounded-lg flex-1 truncate border border-gray-200">{detailLive.rtmpUrl}</code>
                  <button onClick={() => copyToClipboard(detailLive.rtmpUrl || "")} aria-label="RTMP 서버 주소 복사" className="p-1.5 text-gray-400 hover:text-gray-600 bg-white rounded-lg border border-gray-200"><Icon name="Copy" size={14} /></button>
                </div>
              </div>
            )}
            {(detailLive.platform === "YOUTUBE" || detailLive.platform === "IVS") && detailLive.streamKey && (
              <div className="bg-gray-50 rounded-xl p-3">
                <p className="text-xs font-bold text-gray-600 mb-1 flex items-center gap-1"><Icon name="StreamKey_icon" size={13} /> 스트림 키</p>
                <div className="flex items-center gap-2">
                  <code className="text-[11px] bg-white px-2.5 py-1.5 rounded-lg flex-1 truncate border border-gray-200">{detailLive.streamKey}</code>
                  <button onClick={() => copyToClipboard(detailLive.streamKey || "")} aria-label="스트림 키 복사" className="p-1.5 text-gray-400 hover:text-gray-600 bg-white rounded-lg border border-gray-200"><Icon name="Copy" size={14} /></button>
                </div>
              </div>
            )}
            <div className="bg-brand-50 rounded-xl p-3 border border-brand-100">
              <p className="text-xs font-bold text-brand-700 mb-1">{detailLive.status === "LIVE" ? "고정 대문 링크" : "이 방송의 개별 링크"}</p>
              <div className="flex items-center gap-2">
                <code className="text-[11px] bg-white px-2.5 py-1.5 rounded-lg flex-1 truncate text-brand-700 border border-brand-200">
                  {origin + broadcastPath(detailLive)}
                </code>
                <button onClick={() => copyToClipboard(window.location.origin + broadcastPath(detailLive))} aria-label="공유 링크 복사" className="p-1.5 text-brand-400 hover:text-brand-600 bg-white rounded-lg border border-brand-200"><Icon name="Copy" size={14} /></button>
              </div>
            </div>

            {/* ★ 상품 목록 (번호 표시 + 노출 버튼 포함) */}
            {detailLive.products.length > 0 && (
              <div>
                <p className="text-xs font-bold text-gray-600 mb-2 flex items-center gap-1">
                  <Hash size={11} /> 라이브 상품 ({detailLive.products.length})
                </p>
                <div className="space-y-1.5">
                  {detailLive.products
                    .sort((a: any, b: any) => (a.sortOrder ?? 0) - (b.sortOrder ?? 0))
                    .map((lp: any, idx: number) => {
                      const isExposed = exposedProductId === (lp.product?.id || lp.productId);
                      return (
                        <div key={lp.id} className={`flex items-center gap-2.5 p-2.5 rounded-xl transition-all ${isExposed ? "bg-brand-50 border border-brand-200 ring-1 ring-brand-100" : "bg-gray-50"}`}>
                          <HexNumBadge size={24} className="flex-shrink-0">
                            {idx + 1}
                          </HexNumBadge>
                          <ProductImage src={lp.product?.thumbnail} alt="" className="w-10 h-10 rounded-lg object-cover" />
                          <div className="flex-1 min-w-0">
                            <p className="text-xs font-medium text-gray-800 truncate">{lp.product?.name}</p>
                            <div className="flex items-center gap-1">
                              {lp.livePrice && <span className={`text-[10px] font-bold ${lp.livePriceIssue ? "text-gray-400 line-through" : "text-red-600"}`}>{formatPrice(Number(lp.livePrice))}</span>}
                              <span className={`text-[10px] ${lp.livePrice && !lp.livePriceIssue ? "text-gray-400 line-through" : "text-gray-600"}`}>{formatPrice(Number(lp.product?.basePrice))}</span>
                            </div>
                            {lp.livePriceIssue && <p className="text-[10px] font-medium text-amber-700 leading-snug">특가 미적용 · {lp.livePriceIssue}</p>}
                          </div>
                          {detailLive.status === "LIVE" && (
                            <button
                              onClick={() => handleExposeProduct(detailLive.id, lp.product?.id || lp.productId)}
                              disabled={exposingLoading}
                              className={`text-[10px] font-bold px-3 py-1.5 rounded-lg flex items-center gap-1 transition-all flex-shrink-0 ${
                                isExposed
                                  ? "bg-brand-600 text-white shadow-sm hover:bg-brand-700 tone-on"
                                  : "bg-white border border-gray-200 text-gray-600 hover:border-brand-300 hover:text-brand-600"
                              }`}
                            >
                              {exposingLoading ? (
                                <Loader2 size={10} className="animate-spin" />
                              ) : isExposed ? (
                                <><Icon name="Eye" size={10} /> 소개 중</>
                              ) : (
                                <><Icon name="Eye" size={10} /> 지금 소개</>
                              )}
                            </button>
                          )}
                        </div>
                      );
                    })}
                </div>
              </div>
            )}
          </div>
        </Modal>
      )}

      {/* ============ 라이브 시작 확인 팝업 ============ */}
      {startPrompt && (
        <div className="fixed inset-0 z-[10100] flex items-center justify-center p-4">
          <div className="absolute inset-0 bg-black/40 backdrop-blur-[2px]" onClick={() => !startProcessing && setStartPrompt(null)} />
          <div className="relative w-full max-w-[340px] bg-white rounded-2xl shadow-2xl overflow-hidden animate-[dialogIn_200ms_ease-out]">
            <div className="h-1 bg-gradient-to-r from-brand-400 to-brand-300" />
            <div className="px-6 pt-6 pb-2 text-center">
              <h3 className="text-[15px] font-bold text-gray-900 mb-2">잠깐, 셀러봇이 알려드려요!</h3>
              {startPrompt.conflict ? (
                <div className="text-[13px] text-gray-500 leading-relaxed space-y-2">
                  <p>이미 라이브커머스 또는 SNS 라이브가 진행 중입니다.<br />이대로 새 라이브를 시작하시겠습니까?</p>
                  <p className="text-[12px] text-brand-700 font-semibold bg-brand-50 rounded-lg py-2 px-3">
                    기존 라이브는 자동으로 종료됩니다.
                  </p>
                </div>
              ) : (
                <p className="text-[13px] text-gray-500 leading-relaxed">
                  라이브 방송을 시작하시겠습니까?<br />팔로워에게 시작 알림이 발송됩니다.
                </p>
              )}
              {startPrompt.ivs && startPointDebt > 0 && (
                <div data-testid="start-point-debt" className="mt-3 rounded-lg bg-red-50 border border-red-200 px-3 py-2.5 text-[12px] text-red-700 leading-relaxed text-left">
                  <p className="font-bold">자체 송출 포인트 미납 {fmtPoint(startPointDebt)}</p>
                  <p className="mt-0.5">미납이 있으면 새 자체 송출 방송을 시작할 수 없어요. 충전(입금)하면 미납분이 먼저 빠지고 바로 시작할 수 있어요.</p>
                  <ChargeRequestButton kind="debt" label="결제하기" className="mt-2 inline-flex items-center justify-center rounded-lg bg-red-600 px-3 py-1.5 text-[12px] font-bold text-white" />
                </div>
              )}
              {startPrompt.ivs && startBelowMin && (
                <div data-testid="start-point-min" className="mt-3 rounded-lg bg-red-50 border border-red-200 px-3 py-2.5 text-[12px] text-red-700 leading-relaxed text-left">
                  <p className="font-bold">자체 송출은 잔액 {fmtPoint(startMinPoints)} 이상일 때 시작할 수 있어요.</p>
                  <p className="mt-0.5">지금 잔액은 {fmtPoint(ivsInfo?.points?.status?.balance ?? 0)}이에요. 충전 후 시작해 주세요.</p>
                  <ChargeRequestButton kind="charge" label="충전하기" className="mt-2 inline-flex items-center justify-center rounded-lg bg-red-600 px-3 py-1.5 text-[12px] font-bold text-white" />
                </div>
              )}
              {startPrompt.ivs && startPointDebt <= 0 && !startBelowMin && startMinutesLeft != null && startMinutesLeft < 30 && (
                <div data-testid="start-point-low" className="mt-3 rounded-lg bg-amber-50 border border-amber-200 px-3 py-2.5 text-[12px] text-amber-800 leading-relaxed text-left">
                  <p className="font-bold">지금 포인트로는 약 {Math.max(0, startMinutesLeft)}분만 방송할 수 있어요.</p>
                  <p className="mt-0.5">충전하고 시작하시겠어요? 그대로 시작해도 방송 중에는 끊기지 않고, 모자란 만큼은 미납으로 남아요.</p>
                  <ChargeRequestButton kind="charge" label="충전하기" className="mt-2 inline-flex items-center justify-center rounded-lg bg-amber-500 px-3 py-1.5 text-[12px] font-bold text-white" />
                </div>
              )}
            </div>
            <div className="p-4 pt-5 flex gap-2.5">
              <button
                onClick={() => setStartPrompt(null)}
                disabled={startProcessing}
                className={buttonClass("secondary", "lg", { className: "flex-1" })}
              >
                취소
              </button>
              <button
                onClick={confirmStart}
                disabled={startProcessing || (!!startPrompt.ivs && (startPointDebt > 0 || startBelowMin))}
                className={buttonClass("primary", "lg", { className: "flex-1" })}
              >
                {startProcessing ? <Loader2 size={14} className="animate-spin" /> : <Play size={14} />} {startPrompt.ivs && startPointDebt <= 0 && !startBelowMin && startMinutesLeft != null && startMinutesLeft < 30 ? "그대로 시작" : "라이브 시작"}
              </button>
            </div>
          </div>
        </div>
      )}

      {/* ============ 알림톡 연동 안됨 경고 모달 ============ */}
      {alimtalkWarnMsg && (
        <div className="fixed inset-0 z-[10100] flex items-center justify-center p-4">
          <div
            className="absolute inset-0 bg-black/40 backdrop-blur-[2px] animate-[fadeIn_150ms_ease-out]"
            onClick={() => setAlimtalkWarnMsg(null)}
          />
          <div className="relative w-full max-w-[340px] bg-brand-50 border border-brand-400 rounded-2xl shadow-lg overflow-hidden animate-[dialogIn_200ms_ease-out]">
            {/* 상단 브랜드 그라데이션 바 */}
            <div className="h-1.5 bg-gradient-to-r from-brand-400 to-brand-300" />
            {/* 내용 */}
            <div className="px-6 pt-6 pb-2 text-center">
              <div className="w-14 h-14 mx-auto mb-4 rounded-2xl bg-brand-100 border border-brand-200 flex items-center justify-center">
                <Icon name="Warning" className="w-7 h-7 text-brand-500" />
              </div>
              <h3 className="text-[15px] font-bold text-brand-800 mb-2">알림톡 안내</h3>
              <p className="text-[13px] text-gray-700 leading-relaxed whitespace-pre-line">
                {alimtalkWarnMsg}
              </p>
              <p className="text-[11px] text-brand-700 mt-3 bg-brand-100 rounded-lg px-3 py-2">
                알림톡 설정은 셀러 메뉴 → 알림톡 관리에서 할 수 있습니다.
              </p>
            </div>
            {/* 버튼 */}
            <div className="p-4 pt-5">
              <button
                onClick={() => setAlimtalkWarnMsg(null)}
                className={buttonClass("primary", "lg", { fullWidth: true })}
              >
                확인
              </button>
            </div>
          </div>
        </div>
      )}

      {/* ============ 라이브 쿠폰 관리 모달 ============ */}
      {showCoupon && (
        <CouponManagerModal liveId={showCoupon} onClose={() => setShowCoupon(null)} />
      )}

      {/* ============ 게임 관리 모달 ============ */}
      {showGameManager && (
        <GameManagerModal onClose={() => setShowGameManager(null)} />
      )}

      {/* ============ 방송 정보 수정 모달 ============ */}
      {(() => {
        const target = showEditInfo ? lives.find(l => l.id === showEditInfo) : null;
        return target && (target.status === "SCHEDULED" || target.status === "LIVE")
          ? <LiveInfoEditModal live={target} onClose={() => setShowEditInfo(null)} onSaved={() => { void fetchLives(); toast.success("방송 정보를 저장했어요."); }} />
          : null;
      })()}

      {/* ============ OBS/PRISM 송출 설정 모달 ============ */}
      {streamSetupLive && streamSetupLive.platform === "IVS" && (
        <IvsStreamSetupModal mobile={!!hostRoom || !channelRoomNo}
          live={streamSetupLive}
          onClose={() => setShowStreamSetup(null)}
          onSaved={fetchLives}
          copyToClipboard={copyToClipboard}
        />
      )}
      {streamSetupLive && streamSetupLive.platform !== "IVS" && (
        <StreamSetupModal
          live={streamSetupLive}
          onClose={() => setShowStreamSetup(null)}
          onSaved={fetchLives}
          copyToClipboard={copyToClipboard}
        />
      )}
    </div>
  );
}

/* ── Helper Components ── */

/* ── Helper Components ── */

function Section({ title, badge, children }: { title: string; badge?: React.ReactNode; children: React.ReactNode }) {
  return (
    <div>
      <h2 className="text-sm font-bold text-gray-900 mb-3 flex items-center gap-1.5">
        {badge} {title}
      </h2>
      <div className="space-y-3">{children}</div>
    </div>
  );
}

function EmptyState({ onCreateClick }: { onCreateClick: () => void }) {
  return (
    <UiEmptyState
      icon={<Icon name="Video" size={24} />}
      title="아직 라이브가 없습니다."
      description={`새 라이브를 생성하여 ${CREW_LABEL}들과 소통하세요.`}
      action={<Button onClick={onCreateClick} icon={<Icon name="Plus" size={14} />}>새 라이브</Button>}
    />
  );
}

function Modal({ title, onClose, children, wide, escToClose = true }: { title: string; onClose: () => void; children: React.ReactNode; wide?: boolean; escToClose?: boolean }) {
  const [pos, setPos] = useState<{ x: number; y: number } | null>(null);
  const dragRef = useRef<{ startX: number; startY: number; startMouseX: number; startMouseY: number } | null>(null);
  const modalRef = useRef<HTMLDivElement>(null);
  const titleId = useRef(`live-modal-title-${Math.random().toString(36).slice(2, 8)}`).current;

  // ESC 로 닫기. (입력 유실 방지를 위해 백드롭 클릭 닫기는 두지 않는다.)
  // 확인 팝업(AppDialog)이 떠 있으면 그 팝업만 닫히도록 건너뛴다.
  const onCloseRef = useRef(onClose);
  onCloseRef.current = onClose;
  useEffect(() => {
    if (!escToClose) return;
    const onKey = (e: KeyboardEvent) => {
      if (e.key !== "Escape" || e.isComposing) return;
      if (document.querySelector('[role="alertdialog"]')) return;
      onCloseRef.current();
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [escToClose]);

  const onTitleMouseDown = (e: React.MouseEvent) => {
    if (e.button !== 0) return;
    e.preventDefault();
    const rect = modalRef.current?.getBoundingClientRect();
    if (!rect) return;
    dragRef.current = { startX: rect.left, startY: rect.top, startMouseX: e.clientX, startMouseY: e.clientY };
    const onMove = (ev: MouseEvent) => {
      if (!dragRef.current) return;
      setPos({
        x: dragRef.current.startX + (ev.clientX - dragRef.current.startMouseX),
        y: dragRef.current.startY + (ev.clientY - dragRef.current.startMouseY),
      });
    };
    const onUp = () => {
      dragRef.current = null;
      window.removeEventListener("mousemove", onMove);
      window.removeEventListener("mouseup", onUp);
    };
    window.addEventListener("mousemove", onMove);
    window.addEventListener("mouseup", onUp);
  };

  return (
    <>
      <div className="fixed inset-0 z-50 bg-black/40" />
      <div
        ref={modalRef}
        role="dialog"
        aria-modal="true"
        aria-labelledby={titleId}
        className={`fixed z-[51] bg-white ${wide ? "w-[min(100vw-2rem,42rem)]" : "w-[min(100vw-2rem,32rem)]"} max-h-[calc(100dvh-5rem)] flex flex-col rounded-2xl shadow-2xl`}
        style={pos ? { left: pos.x, top: pos.y } : { left: "50%", top: "4rem", transform: "translateX(-50%)" }}
      >
        <div
          className="flex-shrink-0 flex items-center justify-between px-5 py-4 border-b border-gray-100 cursor-grab active:cursor-grabbing select-none"
          onMouseDown={onTitleMouseDown}
        >
          <h3 id={titleId} className="text-base font-bold text-gray-900 truncate">{title}</h3>
          <button
            onClick={onClose}
            onMouseDown={e => e.stopPropagation()}
            aria-label="닫기"
            className="w-8 h-8 flex-shrink-0 flex items-center justify-center rounded-full hover:bg-gray-100 text-gray-400 hover:text-gray-600 transition-all"
          >
            <X size={18} />
          </button>
        </div>
        <div className="relative flex-1 min-h-0 overflow-y-auto">
          {children}
        </div>
      </div>
    </>
  );
}

const GMGR_ICONS: Record<string, React.ComponentType<{ size?: number; className?: string }>> = {
  Disc3, Network, Ticket, Zap, Hash, HelpCircle, BarChart3, Target, Package, ListOrdered,
};

function GameManagerModal({ onClose }: { onClose: () => void }) {
  const { appConfirm } = useAppDialog();
  const links = useRoomLinks();
  const [games, setGames] = useState<any[]>([]);
  const [loading, setLoading] = useState(true);
  const [actioning, setActioning] = useState<string | null>(null);
  const toast = useToast();

  const showToast = (msg: string, ok = true) => {
    if (ok) toast.success(msg);
    else toast.error(msg);
  };

  const loadGames = useCallback(async () => {
    setLoading(true);
    try {
      const res = await roomFetch("/api/seller/games");
      if (!res.ok) {
        showToast("게임 목록을 불러오지 못했습니다. 잠시 후 다시 시도해 주세요.", false);
        return;
      }
      const data = await res.json();
      setGames(data.games || []);
    } catch {
      showToast("게임 목록을 불러오지 못했습니다. 네트워크를 확인해 주세요.", false);
    } finally { setLoading(false); }
  }, []);

  useEffect(() => { loadGames(); }, [loadGames]);

  const doAction = async (id: string, action: string) => {
    setActioning(id + action);
    try {
      const res = await roomFetch(`/api/seller/games/${id}`, {
        method: "PATCH",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ action }),
      });
      if (!res.ok) {
        const data = await res.json().catch(() => ({}));
        showToast(data.error || "처리하지 못했습니다", false);
      }
      await loadGames();
    } catch {
      showToast("오류가 발생했습니다", false);
    } finally { setActioning(null); }
  };

  const handleDelete = async (id: string) => {
    const ok = await appConfirm({ message: "이 게임을 삭제하시겠습니까?", type: "warning", confirmText: "삭제" });
    if (!ok) return;
    setActioning(id + "del");
    try {
      const res = await roomFetch(`/api/seller/games/${id}`, { method: "DELETE" });
      if (!res.ok) {
        const data = await res.json().catch(() => ({}));
        showToast(data.error || "삭제에 실패했습니다", false);
      }
      await loadGames();
    } catch {
      showToast("오류가 발생했습니다", false);
    } finally { setActioning(null); }
  };

  return (
    <Modal title="게임 관리" onClose={onClose} wide>

      {/* 탭 — 새 게임 만들기는 관리자 노출 설정이 적용되는 게임 관리 페이지에서 진행 */}
      <div className="flex border-b border-gray-100">
        <span className="flex-1 py-2.5 text-xs font-bold text-center text-brand-700 border-b-2 border-brand-500">
          내 게임
        </span>
        <a href={links.tool("games")} target="_blank" rel="noopener noreferrer"
          className="flex-1 py-2.5 text-xs font-bold text-center text-gray-400 hover:text-gray-600 transition-colors">
          새 게임 만들기 →
        </a>
      </div>

      {/* ── 내 게임 ── */}
      <div className="p-4 space-y-2.5 max-h-[60vh] overflow-y-auto">
        {loading && <LoadingState label="불러오는 중..." compact />}
        {!loading && games.length === 0 && (
          <div className="text-center py-8">
            <p className="text-sm text-gray-500 mb-2">등록된 게임이 없습니다.</p>
            <a href={links.tool("games")} target="_blank" rel="noopener noreferrer" className="text-xs text-brand-700 font-semibold hover:underline">
              게임 관리 페이지에서 새 게임 만들기 →
            </a>
          </div>
        )}
        {games.map(game => {
          const statusMeta = getGameStatus(game.status || "IDLE");
          const typeMeta = GAME_TYPE_META[game.type as GameTypeId];
          const GIcon = typeMeta ? (GMGR_ICONS[typeMeta.icon] || Gamepad2) : Gamepad2;
          const isParticipant = usesParticipants(game.type);
          return (
            <div key={game.id} className="border border-gray-100 rounded-xl p-3">
              {/* 게임 정보 행 */}
              <div className="flex items-center gap-2 mb-2.5">
                <div className="w-8 h-8 rounded-lg bg-brand-50 flex items-center justify-center shrink-0">
                  <GIcon size={16} className="text-brand-500" />
                </div>
                <div className="flex-1 min-w-0">
                  <p className="text-sm font-bold text-gray-900 truncate">{game.title}</p>
                  <p className="text-[10px] text-gray-400">
                    {typeMeta?.label ?? game.type}
                    {isParticipant && <span className="ml-1.5 text-blue-500 font-semibold">· 시청자 참여형</span>}
                  </p>
                </div>
                <StatusBadge {...statusMeta} className="shrink-0" />
              </div>

              {/* 액션 버튼 행 */}
              <div className="flex items-center gap-1.5">
                {game.status === "IDLE" && (
                  <button onClick={() => doAction(game.id, "start")} disabled={!!actioning}
                    className={buttonClass("primary", "sm", { className: "flex-1 gap-1" })}>
                    <Play size={11} fill="currentColor" /> 시작
                  </button>
                )}
                {game.status === "RUNNING" && (
                  <button onClick={() => doAction(game.id, "finish")} disabled={!!actioning}
                    className="flex-1 text-[11px] py-1.5 bg-emerald-500 text-white rounded-lg hover:bg-emerald-600 flex items-center justify-center gap-1 disabled:opacity-50 shadow-sm shadow-emerald-300 ring-1 ring-emerald-400 font-bold transition-all">
                    <Square size={11} fill="currentColor" /> 종료
                  </button>
                )}
                {game.status === "FINISHED" && (
                  <button onClick={() => doAction(game.id, "reset")} disabled={!!actioning}
                    className="flex-1 text-[11px] py-1.5 bg-gray-200 text-gray-600 rounded-lg hover:bg-gray-300 flex items-center justify-center gap-1 disabled:opacity-50 font-semibold transition-colors">
                    초기화
                  </button>
                )}
                <a href={`/game/${game.id}?overlay=true${game.overlayToken ? `&k=${encodeURIComponent(game.overlayToken)}` : ""}`} target="_blank" rel="noopener noreferrer"
                  className="text-[11px] px-2.5 py-1.5 bg-blue-50 text-blue-600 rounded-lg hover:bg-blue-100 font-semibold shrink-0 flex items-center gap-1">
                  <Monitor size={11} /> 게임화면
                </a>
                <a href={links.tool("games", game.id)} target="_blank" rel="noopener noreferrer"
                  className="text-[11px] px-2.5 py-1.5 bg-gray-50 text-gray-500 rounded-lg hover:bg-gray-100 font-semibold shrink-0">
                  상세
                </a>
                <button onClick={() => handleDelete(game.id)} disabled={!!actioning} aria-label="게임 삭제" title="게임 삭제"
                  className="p-1.5 rounded-lg text-gray-300 hover:text-red-500 hover:bg-red-50 transition-colors shrink-0">
                  <X size={14} />
                </button>
              </div>
            </div>
          );
        })}
      </div>

      <div className="px-4 pb-3 border-t border-gray-100 pt-3">
        <a href={links.tool("games")} target="_blank" rel="noopener noreferrer"
          className="block w-full text-center text-xs text-brand-700 hover:underline">
          전체 게임 관리 페이지 →
        </a>
      </div>
    </Modal>
  );
}

function LiveCard({ live, onAction, actionLoading, onDetail, productControls, onPauseChanged, onChatManage, onGameManage, copyToClipboard, onExposeProduct, exposedProductId, exposingLoading, onUpdateExternalUrl, onTogglePastInShop, pastToggleLoading, onStart, onCouponManage, onStreamSetup, onToggleVisible, visibleLoading, onEditInfo }: {
  onEditInfo?: () => void;
  onToggleVisible?: (liveId: string, productId: string, visible: boolean) => void; visibleLoading?: string | null;
  live: LiveStream; onAction: any; actionLoading: string | null;
  onDetail: () => void; productControls?: React.ReactNode; onPauseChanged?: () => void; onChatManage?: () => void; onGameManage?: () => void; copyToClipboard: (t: string) => void;
  onExposeProduct?: (liveId: string, productId: string) => void; exposedProductId?: string | null; exposingLoading?: boolean;
  onUpdateExternalUrl?: (liveId: string, url: string) => Promise<boolean | undefined>;
  onTogglePastInShop?: (liveId: string, show: boolean) => void; pastToggleLoading?: boolean;
  onStart?: () => void; onCouponManage?: () => void; onStreamSetup?: () => void;
}) {
  const { appAlert } = useAppDialog();
  const toast = useToast();
  // 상태 배지: 공용 맵(예정 pending · 방송 중 live · 종료/취소됨 neutral)
  const sc = getLiveStatus(live.status);
  const isLoading = actionLoading === live.id;
  // 렌더 중 window 접근 대신 마운트 후 origin 을 설정 (SellerLiveCodeCard 와 같은 방식)
  const [origin, setOrigin] = useState("");
  useEffect(() => { setOrigin(window.location.origin); }, []);
  const liveUrl = origin + broadcastPath(live);
  const formatDate = (d: string | null) => (d ? fmtDateTime(d, "") : "");

  // ★ 외부 라이브 URL 인라인 편집 (SCHEDULED/LIVE 만 활성).
  const canEditUrl = (live.status === "SCHEDULED" || live.status === "LIVE") && !!onUpdateExternalUrl;
  const [urlDraft, setUrlDraft] = useState(live.externalUrl || "");
  const [savingUrl, setSavingUrl] = useState(false);
  useEffect(() => { setUrlDraft(live.externalUrl || ""); }, [live.externalUrl]);
  const urlDirty = urlDraft.trim() !== (live.externalUrl || "");
  // 공유·복사·열기는 항상 K 라이브 박스 시청페이지 (외부 URL은 시청페이지 안에서 재생)
  const shareUrl = liveUrl;
  const platformLabel = live.platform
    ? PLATFORM_OPTIONS.find(p => p.id === live.platform)?.label || live.platform
    : null;
  const handleSaveUrl = async () => {
    if (!onUpdateExternalUrl || savingUrl) return;
    setSavingUrl(true);
    try { await onUpdateExternalUrl(live.id, urlDraft.trim()); }
    finally { setSavingUrl(false); }
  };

  return (
    <div className={`bg-white rounded-xl border ${live.status === "LIVE" ? "border-red-200 shadow-md ring-1 ring-red-100" : "border-gray-100"} p-4`}>
      <div className="flex items-start gap-3">
        {live.thumbnailImage ? (
          <img src={live.thumbnailImage} alt={live.title} className="w-16 h-16 sm:w-20 sm:h-20 rounded-xl object-cover flex-shrink-0 shadow-sm" />
        ) : (
          <div className="w-16 h-16 sm:w-20 sm:h-20 rounded-xl bg-gray-100 flex items-center justify-center flex-shrink-0">
            <Icon name="Video" size={24} className="text-gray-300" />
          </div>
        )}
        <div className="flex-1 min-w-0">
          <div className="flex items-center gap-2 mb-1 flex-wrap">
            <StatusBadge {...sc} />
            {live.isVodSaved && <span className="text-[10px] bg-purple-50 text-purple-600 px-1.5 py-0.5 rounded-full font-medium border border-purple-100">VOD</span>}
            {live.kakaoNotified && <span className="text-[10px] bg-yellow-50 text-yellow-600 px-1.5 py-0.5 rounded-full font-medium border border-yellow-100">알림발송</span>}
          </div>
          <p className="text-sm font-bold text-gray-900 truncate">{live.title}</p>
          <div className="flex items-center gap-3 mt-1 text-[10px] text-gray-400 flex-wrap">
            {live.scheduledAt && <span><Icon name="Clock" size={10} className="inline mr-0.5" />{formatDate(live.scheduledAt)}</span>}
            <span><Icon name="Eye" size={10} className="inline mr-0.5" />{live.viewerCount}</span>
            <span><Icon name="Wishlist" size={10} className="inline mr-0.5" />{live.likeCount}</span>
            <span><Icon name="Package" size={10} className="inline mr-0.5" />{live._count.products}개</span>
            <span><Icon name="Message" size={10} className="inline mr-0.5" />{live._count.chatMessages}</span>
          </div>
        </div>
      </div>

      {/* ★ 상품 목록 (라이브 중일 때 노출 버튼 포함) */}
      {live.products.length > 0 && live.status === "LIVE" && onExposeProduct ? (
        <div className="mt-3 space-y-1.5" data-testid="broadcast-products">
          {[...live.products]
            .sort((a: any, b: any) => (a.sortOrder ?? 0) - (b.sortOrder ?? 0))
            .map((lp: any, idx: number) => {
              const pid = lp.product?.id || lp.productId;
              const isExposed = exposedProductId === pid;
              const hasDiscount = lp.livePrice && lp.livePrice < Number(lp.product?.basePrice) && !lp.livePriceIssue;
              return (
                <div key={lp.id} className={`flex flex-wrap items-center gap-2 p-2.5 rounded-xl transition-all ${isExposed ? "bg-brand-50 border border-brand-200 ring-1 ring-brand-100" : "bg-gray-50 border border-transparent"}`}>
                  <HexNumBadge size={24} fontSize={11} className="flex-shrink-0">
                    {idx + 1}
                  </HexNumBadge>
                  {lp.product?.thumbnail ? (
                    <img src={lp.product.thumbnail} alt="" className="w-9 h-9 rounded-lg object-cover border border-gray-200 flex-shrink-0" />
                  ) : (
                    <NoImagePlaceholder className="w-9 h-9 rounded-lg border border-gray-200 flex-shrink-0" />
                  )}
                  <div className="min-w-0 flex-1">
                    <p className="line-clamp-2 break-all text-[13px] font-semibold leading-snug text-gray-800">{lp.product?.name}</p>
                    <div className="mt-0.5 flex flex-wrap items-center gap-x-1.5 whitespace-nowrap text-xs tabular-nums">
                      {hasDiscount && <span className="font-bold text-red-600">{formatPrice(Number(lp.livePrice))}</span>}
                      <span className={hasDiscount ? "text-gray-500 line-through" : "text-gray-600"}>{formatPrice(Number(lp.product?.basePrice))}</span>
                    </div>
                    {lp.livePriceIssue && <p className="mt-0.5 text-[11px] font-medium leading-snug text-amber-700">특가 {formatPrice(Number(lp.livePrice))} 미적용 · {lp.livePriceIssue}</p>}
                  </div>
                  <div className="flex w-full gap-2 sm:w-auto">
                    {onToggleVisible && (
                      <button
                        onClick={() => onToggleVisible(live.id, pid, lp.isVisible === false)}
                        disabled={visibleLoading === pid}
                        title="꺼지면 시청 화면에서 숨기고 이 방송 특가로 팔지 않아요"
                        className={`h-9 flex-1 sm:flex-none text-xs font-bold px-2 rounded-lg border ${lp.isVisible === false ? "bg-gray-100 border-gray-200 text-gray-600" : "bg-green-50 border-green-200 text-green-700"}`}
                      >
                        {visibleLoading === pid ? <Loader2 size={9} className="animate-spin" /> : lp.isVisible === false ? "노출 꺼짐" : "노출 켜짐"}
                      </button>
                    )}
                    <button
                      onClick={() => onExposeProduct(live.id, pid)}
                      disabled={exposingLoading || lp.isVisible === false}
                      className={`h-9 flex-1 sm:flex-none text-xs font-bold px-2 rounded-lg flex items-center justify-center gap-1 transition-all disabled:opacity-40 ${
                        isExposed
                          ? "bg-brand-600 text-white shadow-sm hover:bg-brand-700 tone-on"
                          : "bg-white border border-gray-200 text-gray-500 hover:border-brand-300 hover:text-brand-600"
                      }`}
                    >
                      <Icon name="Eye" size={13} /> {isExposed ? "소개 중" : "지금 소개"}
                    </button>
                  </div>
                </div>
              );
            })}
        </div>
      ) : live.products.length > 0 ? (
        <div className="mt-2 flex items-center gap-2.5 overflow-x-auto scrollbar-hide pt-2 pb-1 pl-2 pr-1">
          {/* 번호 뱃지가 썸네일 왼쪽 위로 6px 튀어나오므로, 가로 스크롤 영역에 그만큼 위·왼쪽 여백을 둔다.
              (overflow-x-auto 는 세로로도 잘라내서 여백이 없으면 육각형 뱃지가 잘려 보인다) */}
          {live.products
            .sort((a: any, b: any) => (a.sortOrder ?? 0) - (b.sortOrder ?? 0))
            .slice(0, 8)
            .map((lp: any, idx: number) => (
            <div key={lp.id} className="relative flex-shrink-0">
              {lp.product?.thumbnail ? (
                <img src={lp.product.thumbnail} alt="" className="w-10 h-10 rounded-lg object-cover border border-gray-200" />
              ) : (
                <NoImagePlaceholder className="w-10 h-10 rounded-lg border border-gray-200" />
              )}
              <HexNumBadge size={18} fontSize={8} className="absolute -top-1.5 -left-1.5 z-10">
                {idx + 1}
              </HexNumBadge>
            </div>
          ))}
          {live.products.length > 8 && (
            <span className="text-[10px] text-gray-400 flex-shrink-0 pl-1">+{live.products.length - 8}</span>
          )}
        </div>
      ) : null}

      {/* Share link - 진행/예정 라이브는 외부 URL 인라인 편집, 종료된 라이브는 시청 페이지 URL 노출 */}
      <div className="mt-3 bg-gray-50 rounded-xl px-3 py-2.5 space-y-2">
        <div className="flex items-center gap-2">
          <div className="flex-1 min-w-0">
            <p className="text-[10px] text-gray-400 mb-0.5 flex items-center gap-1">
              {canEditUrl ? "외부 라이브 URL" : "시청 페이지 URL"}
              {platformLabel && <span className="text-brand-700 font-bold">· {platformLabel}</span>}
            </p>
            {canEditUrl ? (
              <input
                type="url"
                value={urlDraft}
                onChange={e => setUrlDraft(e.target.value)}
                onKeyDown={e => { if (e.nativeEvent.isComposing) return; if (e.key === "Enter" && urlDirty && !savingUrl) { e.preventDefault(); handleSaveUrl(); } }}
                placeholder="YouTube 또는 Facebook 방송 링크"
                className="w-full text-[11px] font-mono text-brand-700 bg-white px-2.5 py-1 rounded-lg border border-gray-100 focus:outline-none focus:ring-1 focus:ring-brand-200"
              />
            ) : (
              <code className="text-[11px] font-mono text-brand-700 bg-white px-2.5 py-1 rounded-lg border border-gray-100 block truncate">{liveUrl}</code>
            )}
          </div>
          {canEditUrl ? (
            <button
              onClick={handleSaveUrl}
              disabled={!urlDirty || savingUrl}
              className={buttonClass("primary", "sm", { className: "shrink-0 gap-1" })}
            >
              {savingUrl ? <Loader2 size={10} className="animate-spin" /> : "저장"}
            </button>
          ) : (
            <button onClick={() => copyToClipboard(liveUrl)} className="p-2 text-brand-700 hover:bg-brand-50 rounded-lg transition-colors flex-shrink-0" title="링크 복사" aria-label="시청 페이지 링크 복사">
              <Icon name="Copy" size={14} />
            </button>
          )}
        </div>
        <div className="flex items-center gap-1.5">
          <button onClick={() => copyToClipboard(shareUrl)} className="text-[10px] text-brand-700 bg-brand-50 flex items-center gap-1 font-medium px-2.5 py-1.5 rounded-lg hover:bg-brand-100 transition-colors">
            {live.status === "LIVE" ? "고정 대문 복사" : "개별 링크 복사"}
          </button>
          {/* 카카오톡 공유는 진행·예정 라이브에서만 */}
          {(live.status === "LIVE" || live.status === "SCHEDULED") && (
          <button
            onClick={async () => {
              if (shareLiveChannelOnKakao(live.title, shareUrl, live.shareCode, live.shareSlogan)) return;
              const { slogan } = liveShareCard("channel", live.shareCode, live.shareSlogan);
              const text = [live.title, slogan].join("\n");
              if (navigator.share) {
                navigator.share({ title: live.title, text, url: shareUrl }).catch(() => {});
              } else {
                const ok = await copyText(text + "\n" + shareUrl);
                if (ok) toast.success("카카오톡 공유 메시지가 복사되었습니다. 카카오톡에 붙여넣기 하세요.");
                else appAlert({ message: "공유 메시지를 복사하지 못했습니다. 링크를 직접 복사해 주세요.", type: "warning" });
              }
            }}
            className="text-[10px] text-brand-700 bg-brand-100 flex items-center gap-1 font-medium px-2.5 py-1.5 rounded-lg hover:bg-brand-200 transition-colors"
          >
            <svg width="12" height="12" viewBox="0 0 24 24" fill="none"><path d="M12 3C6.477 3 2 6.477 2 10.5c0 2.592 1.677 4.877 4.2 6.2-.13.47-.84 3.03-.87 3.23 0 0-.017.14.074.193.091.053.199.025.199.025.263-.037 3.047-1.987 3.53-2.313.59.083 1.2.165 1.867.165 5.523 0 10-3.477 10-7.5S17.523 3 12 3z" fill="#3C1E1E"/></svg> 카카오톡 공유
          </button>
          )}
          <a href={shareUrl} target="_blank" rel="noopener noreferrer" className="text-[10px] text-gray-500 bg-gray-100 flex items-center gap-1 font-medium px-2.5 py-1.5 rounded-lg hover:bg-gray-200 transition-colors">
            <Icon name="ArrowRight" size={10} /> 열기
          </a>
        </div>
      </div>

      {/* ★ 지난방송 상품노출 스위치 (종료된 방송만) */}
      {live.status === "ENDED" && onTogglePastInShop && (
        <div className={`mt-3 flex items-center gap-2 p-3 rounded-xl border transition-all ${live.showPastInShop ? "bg-brand-50 border-brand-200 ring-1 ring-brand-100" : "bg-gray-50 border-gray-100"}`}>
          <Icon name="Cart" size={14} className={live.showPastInShop ? "text-brand-700" : "text-gray-400"} />
          <div className="flex-1 min-w-0">
            <p className="text-[11px] font-bold text-gray-800">지난방송 상품노출</p>
            <p className="text-[10px] text-gray-400">
              {live.showPastInShop ? "셀러샵 지난 방송 상품 영역에 노출 중" : "셀러샵에 노출되지 않음"}
            </p>
          </div>
          <Switch
            checked={!!live.showPastInShop}
            loading={!!pastToggleLoading}
            onChange={(next) => onTogglePastInShop(live.id, next)}
            label="지난방송 상품노출"
            className="flex-shrink-0"
          />
        </div>
      )}

      {/* Actions */}
      <div className="mt-3 flex items-center gap-1.5 flex-wrap">
        <button onClick={onDetail} className={buttonClass("secondary", "sm", { className: "h-9 text-[12px] gap-1" })}>
          <Icon name="Eye" size={12} /> 상세
        </button>

        {/* 방송 정보 수정(제목·소개·슬로건·예약 시간) — 방송 전·중만 */}
        {(live.status === "SCHEDULED" || live.status === "LIVE") && onEditInfo && (
          <button onClick={onEditInfo} className={buttonClass("secondary", "sm", { className: "h-9 text-[12px] gap-1" })}>
            <Icon name="Edit" size={12} /> 정보 수정
          </button>
        )}

        {/* OBS/PRISM 송출 설정 (YouTube B방식·자체 송출 — 방송 전/중) */}
        {(live.status === "SCHEDULED" || live.status === "LIVE") && (live.platform === "YOUTUBE" || live.platform === "IVS") && onStreamSetup && (
          <button onClick={onStreamSetup} className={buttonClass("secondary", "sm", { className: "h-9 text-[12px] gap-1" })}>
            <Icon name="Broadcast_icon" size={13} /> 송출 설정
          </button>
        )}

        {productControls}

        {live.status === "SCHEDULED" && (
          <>
            <button onClick={() => (onStart ? onStart() : onAction("start", live.id))} disabled={isLoading} className={buttonClass("primary", "sm", { className: "h-9 text-[12px] gap-1" })}>
              {isLoading ? <Loader2 size={12} className="animate-spin" /> : <Play size={12} />} 시작
            </button>
            <button onClick={() => onAction("delete", live.id)} disabled={isLoading} className={buttonClass("danger", "sm", { className: "h-9 text-[12px] gap-1" })}>
              <Icon name="Delete" size={12} /> 삭제
            </button>
          </>
        )}

        {live.status === "LIVE" && (
          <>
            {onChatManage && (
              <button onClick={onChatManage} className={buttonClass("secondary", "sm", { className: "h-9 text-[12px] gap-1" })}>
                <Icon name="Message" size={12} /> 채팅 관리
              </button>
            )}
            {onGameManage && (
              <button onClick={onGameManage} className={buttonClass("secondary", "sm", { className: "h-9 text-[12px] gap-1" })}>
                <Gamepad2 size={12} /> 게임 관리
              </button>
            )}
            {onCouponManage && (
              <button onClick={onCouponManage} className={buttonClass("secondary", "sm", { className: "h-9 text-[12px] gap-1" })}>
                <Icon name="Tag" size={12} /> 쿠폰 관리
              </button>
            )}
            {/* 자체 송출도 YouTube 동시 송출 중이면 같은 방식으로 전달한다(2026-12-20) */}
            {(live.platform === "YOUTUBE" || live.platform === "IVS") && (
              <button
                onClick={() => onAction("toggle_yt_forward", live.id, { enabled: !live.ytChatForward })}
                disabled={isLoading}
                data-testid="live-yt-forward"
                title={live.platform === "IVS"
                  ? "YouTube 동시 송출 중일 때 사이트 채팅을 YouTube 라이브 채팅으로 전달합니다 (연결된 YouTube 계정 명의로 게시)"
                  : "사이트 채팅을 YouTube 라이브 채팅으로 전달합니다 (연결된 YouTube 계정 명의로 게시)"}
                className={buttonClass("secondary", "sm", { className: `h-9 text-[12px] gap-1 ${live.ytChatForward ? "border-brand-300 bg-brand-50 text-brand-800 hover:bg-brand-100" : ""}` })}
              >
                <MonitorPlay size={12} /> YT채팅전달 {live.ytChatForward ? "ON" : "OFF"}
              </button>
            )}
            {live.platform === "FACEBOOK" && (
              <button
                onClick={() => onAction("toggle_fb_forward", live.id, { enabled: !(live.fbChatForward ?? true) })}
                disabled={isLoading}
                title="사이트 채팅을 Facebook 댓글로 보냅니다 (연결한 Facebook 페이지 이름으로 게시)"
                data-testid="fb-forward-toggle"
                className={buttonClass("secondary", "sm", { className: `h-9 text-[12px] gap-1 ${(live.fbChatForward ?? true) ? "border-[#1877F2]/40 bg-[#f0f6ff] text-[#1158c7] hover:bg-[#e3eeff]" : ""}` })}
              >
                <span className="flex h-3.5 w-3.5 items-center justify-center rounded-[3px] bg-[#1877F2] text-[9px] font-black leading-none text-white">f</span>
                FB댓글전달 {(live.fbChatForward ?? true) ? "ON" : "OFF"}
              </button>
            )}
            <button onClick={() => onAction("kakao_notify", live.id)} disabled={isLoading} className={`text-[12px] px-3 py-2 min-h-[36px] rounded-lg flex items-center gap-1 disabled:opacity-50 transition-colors ${live.kakaoNotified ? "bg-green-50 text-green-700 hover:bg-green-100" : "bg-yellow-50 text-yellow-700 hover:bg-yellow-100"}`}>
              <svg width="14" height="14" viewBox="0 0 24 24" fill="none"><path d="M12 3C6.477 3 2 6.477 2 10.5c0 2.592 1.677 4.877 4.2 6.2-.13.47-.84 3.03-.87 3.23 0 0-.017.14.074.193.091.053.199.025.199.025.263-.037 3.047-1.987 3.53-2.313.59.083 1.2.165 1.867.165 5.523 0 10-3.477 10-7.5S17.523 3 12 3z" fill="currentColor"/></svg>
              {live.kakaoNotified ? "재알림" : "카카오알림"}
            </button>
          </>
        )}

        <a href={broadcastPath(live)} target="_blank" rel="noopener noreferrer" className={buttonClass("secondary", "sm", { className: "h-9 text-[12px] gap-1" })}>
          <Icon name="ArrowRight" size={12} /> 시청페이지
        </a>

        {/* 지난 방송 삭제 — 행 끝에 배치 (누르면 확인 팝업) */}
        {(live.status === "ENDED" || live.status === "CANCELLED") && (
          <button onClick={() => onAction("delete", live.id)} disabled={isLoading} className={buttonClass("danger", "sm", { className: "ml-auto h-9 text-[12px] gap-1" })}>
            {isLoading ? <Loader2 size={12} className="animate-spin" /> : <Icon name="Delete" size={12} />} 삭제
          </button>
        )}

        {/* 일시정지 + 라이브 종료 — 다른 버튼과 떨어뜨려 행 끝에 배치 (누르면 확인 팝업) */}
        {live.status === "LIVE" && (
          <div className="ml-auto flex items-center gap-1.5">
            {onPauseChanged && (
              <LivePauseControls liveId={live.id} isPaused={!!live.isPaused} isSelfStream={live.platform === "IVS"} onChanged={onPauseChanged} />
            )}
            <button onClick={() => onAction("end", live.id)} disabled={isLoading} className={buttonClass("dark", "sm", { className: "h-9 px-4 text-[12px] gap-1" })}>
              {isLoading ? <Loader2 size={12} className="animate-spin" /> : <Square size={12} />} 라이브 종료
            </button>
          </div>
        )}
      </div>
      {(live.status === "LIVE" || live.status === "SCHEDULED") && (
        <LiveNoticePanel key={`${live.id}-${live.status}-${live.kakaoNotified ? 1 : 0}`} liveId={live.id} status={live.status} />
      )}
      {live.status === "LIVE" && live.isPaused && (
        <p className="mt-1.5 rounded-lg bg-amber-50 px-3 py-2 text-[11px] font-semibold leading-relaxed text-amber-800" role="status">
          일시정지 중이에요. 시청자에게는 휴식 화면이 보이고, 채팅·구매·쿠폰은 계속 돼요. [방송 재개]를 누르면 현재 방송으로 돌아가요.
        </p>
      )}
      {live.status === "LIVE" && live.platform === "YOUTUBE" && (
        <p className="mt-1.5 text-[11px] text-gray-400 leading-relaxed">
          YT채팅전달: K LIVE BOX 채팅을 연결된 YouTube 계정 이름으로 YouTube 라이브 채팅에도 올립니다.
        </p>
      )}
      {live.status === "LIVE" && live.platform === "FACEBOOK" && (
        <p className="mt-1.5 text-[11px] text-gray-400 leading-relaxed">
          FB댓글전달: K LIVE BOX 채팅을 연결한 Facebook 페이지 이름으로 &ldquo;[홍길동] 내용&rdquo; 댓글로 올립니다.
          {!live.externalUrl && <span className="text-amber-600"> · 아직 방송 링크가 없어요. Facebook에서 방송을 시작하면 자동으로 연결되거나, 위 칸에 링크를 넣어 주세요.</span>}
          {live.fbLastError && <span className="text-amber-600"> · {live.fbLastError}</span>}
        </p>
      )}
    </div>
  );
}

/* ── 라이브 쿠폰 관리 모달 ── */
function CouponManagerModal({ liveId, onClose }: { liveId: string; onClose: () => void }) {
  const { appAlert, appConfirm } = useAppDialog();
  const toast = useToast();
  const [coupons, setCoupons] = useState<any[]>([]);
  const [loading, setLoading] = useState(true);
  const [creating, setCreating] = useState(false);
  // 고치는 중인 쿠폰(2026-12-03) — 아무도 안 받은 쿠폰은 모든 값, 받은 사람이 있으면 최대 수량만
  const [editing, setEditing] = useState<any | null>(null);
  const [form, setForm] = useState({
    code: "",
    discountType: "PERCENT" as "PERCENT" | "AMOUNT",
    discountValue: "",
    minOrderAmount: "",
    validDays: "7",
    maxCount: "",
  });

  const fetchCoupons = useCallback(() => {
    setLoading(true);
    roomFetch(`/api/seller/live/${liveId}/coupon`)
      .then(r => r.json())
      .then(d => setCoupons(d.coupons || []))
      .catch(() => {})
      .finally(() => setLoading(false));
  }, [liveId]);

  useEffect(() => { fetchCoupons(); }, [fetchCoupons]);

  const resetForm = () => {
    setForm({ code: "", discountType: "PERCENT", discountValue: "", minOrderAmount: "", validDays: "7", maxCount: "" });
    setEditing(null);
  };

  const startEdit = (c: any) => {
    setEditing(c);
    setForm({
      code: c.code,
      discountType: c.discountType === "AMOUNT" ? "AMOUNT" : "PERCENT",
      discountValue: String(c.discountValue ?? ""),
      minOrderAmount: c.minOrderAmount ? String(c.minOrderAmount) : "",
      validDays: String(c.validDays ?? 7),
      maxCount: c.maxCount ? String(c.maxCount) : "",
    });
  };

  const couponAction = async (c: any, kind: "close" | "delete") => {
    const ok = await appConfirm({
      title: kind === "close" ? "쿠폰 종료" : "쿠폰 삭제",
      message: kind === "close"
        ? `「${c.code}」 쿠폰을 더 받지 못하게 종료할까요?\n이미 받은 구매자는 기한까지 그대로 쓸 수 있어요.`
        : `「${c.code}」 쿠폰을 지울까요?`,
      confirmText: kind === "close" ? "종료" : "삭제",
    });
    if (!ok) return;
    const res = kind === "close"
      ? await roomFetch(`/api/seller/live/${liveId}/coupon`, { method: "PATCH", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ couponId: c.id, action: "close" }) })
      : await roomFetch(`/api/seller/live/${liveId}/coupon?couponId=${encodeURIComponent(c.id)}`, { method: "DELETE" });
    const data = await res.json().catch(() => ({}));
    if (res.ok) {
      toast.success(kind === "close" ? "쿠폰을 종료했어요" : "쿠폰을 지웠어요");
      if (editing?.id === c.id) resetForm();
      fetchCoupons();
    } else {
      appAlert({ message: data?.error || "처리하지 못했어요.", type: "warning" });
    }
  };

  const handleCreate = async () => {
    if (!form.discountValue || Number(form.discountValue) <= 0) {
      appAlert({ message: "할인 값을 입력하세요.", type: "warning" });
      return;
    }
    if (editing) {
      setCreating(true);
      try {
        const res = await roomFetch(`/api/seller/live/${liveId}/coupon`, {
          method: "PATCH",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({
            couponId: editing.id,
            action: "edit",
            discountType: form.discountType,
            discountValue: form.discountValue,
            minOrderAmount: form.minOrderAmount || undefined,
            validDays: form.validDays || undefined,
            maxCount: form.maxCount || null,
          }),
        });
        const data = await res.json().catch(() => ({}));
        if (res.ok) {
          toast.success(data?.limited ? "받은 사람이 있어 최대 수량만 바꿨어요" : "쿠폰을 고쳤어요");
          resetForm();
          fetchCoupons();
        } else {
          appAlert({ message: data?.error || "쿠폰을 고치지 못했어요.", type: "warning" });
        }
      } catch {
        appAlert({ message: "쿠폰 수정 중 오류가 발생했어요.", type: "warning" });
      } finally {
        setCreating(false);
      }
      return;
    }
    setCreating(true);
    try {
      const res = await roomFetch(`/api/seller/live/${liveId}/coupon`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          code: form.code.trim() || undefined,
          discountType: form.discountType,
          discountValue: form.discountValue,
          minOrderAmount: form.minOrderAmount || undefined,
          validDays: form.validDays || undefined,
          maxCount: form.maxCount || undefined,
        }),
      });
      const data = await res.json().catch(() => ({}));
      if (res.ok) {
        toast.success(`쿠폰이 생성되었습니다 (${data.coupon?.code})`);
        setForm({ code: "", discountType: "PERCENT", discountValue: "", minOrderAmount: "", validDays: "7", maxCount: "" });
        fetchCoupons();
      } else {
        appAlert({ message: data?.error || "쿠폰 생성에 실패했습니다.", type: "warning" });
      }
    } catch {
      appAlert({ message: "쿠폰 생성 중 오류가 발생했습니다.", type: "warning" });
    } finally {
      setCreating(false);
    }
  };

  return (
    <Modal title="라이브 쿠폰 관리" onClose={onClose} escToClose={false}>
      <div className="p-5 space-y-5">
        {/* 쿠폰 생성 폼 */}
        <div className="bg-brand-50/60 border border-brand-100 rounded-xl p-4 space-y-3">
          <p className="text-xs font-bold text-brand-800 flex items-center gap-1">
            <Icon name="Tag" size={12} /> {editing ? `쿠폰 고치기 · ${editing.code}` : "새 쿠폰 발급"}
            {editing && (
              <button type="button" onClick={resetForm} className="ml-auto text-[11px] font-medium text-gray-500 underline">고치기 취소</button>
            )}
          </p>
          {editing && editing.issuedCount > 0 && (
            <p className="text-[11px] text-gray-600">이미 {editing.issuedCount}명이 받아서 <b>최대 수량</b>만 바꿀 수 있어요.</p>
          )}

          <div>
            <label className="text-[11px] font-semibold text-gray-600">쿠폰 코드</label>
            <input
              type="text"
              className="input-field text-sm mt-1 uppercase"
              placeholder="비워두면 자동 생성됩니다"
              value={form.code}
              disabled={!!editing}
              onChange={e => setForm({ ...form, code: e.target.value.toUpperCase() })}
            />
          </div>

          <div className="grid grid-cols-2 gap-2">
            <div>
              <label className="text-[11px] font-semibold text-gray-600">할인 유형</label>
              <div className="flex gap-1.5 mt-1">
                {([["PERCENT", "정률(%)"], ["AMOUNT", "정액(원)"]] as const).map(([val, label]) => (
                  <button
                    key={val}
                    type="button"
                    onClick={() => setForm({ ...form, discountType: val })}
                    className={`flex-1 py-2 text-[11px] font-bold rounded-lg border-2 transition-all ${
                      form.discountType === val ? "border-brand-400 bg-brand-100 text-brand-700" : "border-gray-200 text-gray-500 hover:border-gray-300"
                    }`}
                  >
                    {label}
                  </button>
                ))}
              </div>
            </div>
            <div>
              <label className="text-[11px] font-semibold text-gray-600">할인 값</label>
              <input
                type="number"
                className="input-field text-sm mt-1"
                placeholder={form.discountType === "PERCENT" ? "예: 10" : "예: 5000"}
                value={form.discountValue}
                onChange={e => setForm({ ...form, discountValue: e.target.value })}
              />
            </div>
          </div>

          <div className="grid grid-cols-2 gap-2">
            <div>
              <label className="text-[11px] font-semibold text-gray-600">최소 구매 금액</label>
              <input
                type="number"
                className="input-field text-sm mt-1"
                placeholder="0 (제한 없음)"
                value={form.minOrderAmount}
                onChange={e => setForm({ ...form, minOrderAmount: e.target.value })}
              />
            </div>
            <div>
              <label className="text-[11px] font-semibold text-gray-600">발급 수량 제한</label>
              <input
                type="number"
                className="input-field text-sm mt-1"
                placeholder="무제한"
                value={form.maxCount}
                onChange={e => setForm({ ...form, maxCount: e.target.value })}
              />
            </div>
          </div>

          <div>
            <label className="text-[11px] font-semibold text-gray-600">사용 기간</label>
            <div className="flex items-center gap-2 mt-1">
              <span className="text-[11px] text-gray-500">라이브 종료 후</span>
              <input
                type="number"
                className="input-field text-sm w-20"
                value={form.validDays}
                onChange={e => setForm({ ...form, validDays: e.target.value })}
              />
              <span className="text-[11px] text-gray-500">일간 유효</span>
            </div>
          </div>

          <button
            onClick={handleCreate}
            disabled={creating}
            className={buttonClass("primary", "md", { fullWidth: true })}
          >
            {creating ? <Loader2 size={14} className="animate-spin" /> : <Icon name={editing ? "Check" : "Plus"} size={14} />} {editing ? "쿠폰 고치기 저장" : "쿠폰 발급"}
          </button>
        </div>

        {/* 발급된 쿠폰 목록 */}
        <div>
          <p className="text-xs font-bold text-gray-700 mb-2">발급된 쿠폰 ({coupons.length})</p>
          {loading ? (
            <div className="py-8 text-center"><Loader2 size={18} className="animate-spin mx-auto text-gray-300" /></div>
          ) : coupons.length === 0 ? (
            <div className="py-8 text-center text-xs text-gray-400 bg-gray-50 rounded-xl">아직 발급된 쿠폰이 없습니다.</div>
          ) : (
            <div className="space-y-2">
              {coupons.map(c => (
                <div key={c.id} className="flex items-center gap-3 p-3 bg-white border border-gray-100 rounded-xl">
                  <div className="w-11 h-11 rounded-lg bg-brand-50 flex flex-col items-center justify-center flex-shrink-0">
                    <span className="text-[13px] font-bold text-brand-700 leading-none">
                      {Number(c.discountValue).toLocaleString("ko-KR")}{c.discountType === "PERCENT" ? "%" : ""}
                    </span>
                    {c.discountType === "AMOUNT" && <span className="text-[8px] text-brand-500">원</span>}
                  </div>
                  <div className="flex-1 min-w-0">
                    <div className="flex items-center gap-1.5">
                      <code className="text-[12px] font-mono font-bold text-gray-800">{c.code}</code>
                      <button onClick={async () => { const ok = await copyText(c.code); if (ok) toast.success("쿠폰 코드가 복사되었습니다"); else appAlert({ message: "쿠폰 코드를 복사하지 못했습니다.", type: "warning" }); }} aria-label="쿠폰 코드 복사" className="text-gray-400 hover:text-brand-600">
                        <Icon name="Copy" size={11} />
                      </button>
                    </div>
                    <p className="text-[10px] text-gray-400 mt-0.5">
                      라이브 종료 후 {c.validDays}일 유효
                      {c.minOrderAmount ? ` · ${formatPrice(c.minOrderAmount)} 이상` : ""}
                      {c.maxCount ? ` · ${c.issuedCount}/${c.maxCount}개 발급` : ` · ${c.issuedCount}개 발급`}
                      {c.maxCount != null && c.issuedCount >= c.maxCount ? " · 받기 끝남" : ""}
                    </p>
                  </div>
                  <div className="flex flex-col gap-1 flex-shrink-0">
                    <button type="button" onClick={() => startEdit(c)} className="text-[10px] font-medium px-2 py-1 rounded-lg bg-white border border-gray-200 text-gray-600 hover:bg-gray-50">고치기</button>
                    {c.issuedCount > 0 ? (
                      !(c.maxCount != null && c.issuedCount >= c.maxCount) && (
                        <button type="button" onClick={() => couponAction(c, "close")} className="text-[10px] font-medium px-2 py-1 rounded-lg bg-white border border-gray-200 text-gray-600 hover:bg-gray-50">종료</button>
                      )
                    ) : (
                      <button type="button" onClick={() => couponAction(c, "delete")} className="text-[10px] font-medium px-2 py-1 rounded-lg bg-white border border-red-200 text-red-500 hover:bg-red-50">삭제</button>
                    )}
                  </div>
                </div>
              ))}
            </div>
          )}
        </div>
      </div>
    </Modal>
  );
}

/* ── OBS/PRISM 송출 설정 모달 (B방식 — YouTube RTMP) ── */
/* ── 자체 송출(IVS) 설정 모달: 서버 주소·스트림 키 확인, 송출 신호 상태, 키 재발급 ── */
function IvsStreamSetupModal({ live, onClose, onSaved, copyToClipboard, mobile }: {
  mobile:boolean;
  live: LiveStream; onClose: () => void; onSaved: () => void; copyToClipboard: (t: string) => void;
}) {
  const { appAlert, appConfirm } = useAppDialog();
  const toast = useToast();
  const [info, setInfo] = useState<IvsInfo | null>(null);
  const [showKey, setShowKey] = useState(false);
  const [rotating, setRotating] = useState(false);
  const [useApp, chooseApp] = useState(false);

  // 10초마다 송출 신호(IVS GetStream) 확인 — 웹훅이 못 들어오는 로컬에서도 상태를 볼 수 있다
  const load = useCallback(async () => {
    try {
      const r = await roomFetch("/api/seller/live/ivs?state=1");
      if (r.ok) setInfo(await r.json());
    } catch {}
  }, []);
  useEffect(() => {
    if(useApp)return;
    load();
    const t = setInterval(load, 10000);
    return () => clearInterval(t);
  }, [load,useApp]);

  // 서버 응답을 받은 뒤에는 응답 값만 쓴다(잔액 부족으로 회수된 옛 키를 라이브에 저장된 값으로 보여 주지 않게)
  const ingestUrl = info ? info.channel?.ingestUrl || live.rtmpUrl || "" : live.rtmpUrl || "";
  const appActive = mobile && info?.appActive === true;
  const streamKey = appActive ? "" : info?.channel?.streamKey || "";
  const signal = info?.stream ?? null;

  const rotateKey = async () => {
    const ok = await appConfirm({
      title: "스트림 키를 재발급할까요?",
      message: "기존 키는 즉시 무효가 되고 진행 중인 송출은 끊깁니다. OBS·PRISM 에 새 키를 다시 입력해야 합니다.",
      type: "warning",
      confirmText: "재발급",
    });
    if (!ok) return;
    setRotating(true);
    try {
      const res = await roomFetch("/api/seller/live/ivs", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ action: "rotate_key" }),
      });
      const d = await res.json().catch(() => ({}));
      if (res.ok) { toast.success("새 스트림 키가 발급되었습니다"); await load(); onSaved(); }
      else appAlert({ message: d?.error || "스트림 키 재발급에 실패했습니다.", type: "warning" });
    } finally {
      setRotating(false);
    }
  };

  const OBS_STEPS = [
    "OBS Studio 실행 → 설정 → 방송",
    "서비스: 사용자 지정(Custom)",
    "서버: 아래 서버 주소 / 스트림 키: 아래 키 입력",
    "확인 후 메인 화면에서 '방송 시작' 클릭",
    "여기 '송출 신호'가 수신 중으로 바뀌면 라이브 카드의 '시작'을 눌러 방송을 공개",
  ];
  const ENCODING = [
    { label: "해상도", value: "1280×720 (720p)" },
    { label: "프레임레이트", value: "30fps" },
    { label: "비트레이트", value: "2500~4500 kbps" },
    { label: "키프레임 간격", value: "2초" },
    { label: "코덱", value: "H.264 / AAC" },
  ];

  return (
    <Modal title="송출 설정 (K LIVE BOX 자체 송출)" onClose={onClose} escToClose={false}>
      <div className="p-3 sm:p-5 space-y-3 sm:space-y-4 max-h-[70dvh] overflow-y-auto">
        {mobile && <div className="space-y-1.5 text-[13px] leading-relaxed text-slate-600 break-keep">
          <p><b className="text-brand-700">안드로이드</b>는 아래 ‘K-LIVE 앱’에서 APK를 설치하면 서버 주소와 스트림 키 입력 없이 간편하게 방송할 수 있어요.</p>
          <p><b className="text-slate-900">PC · iPhone</b>은 ‘PRISM · OBS’에서 송출 설정을 확인하세요. iPhone용 K-LIVE 앱은 추후 출시 예정입니다.</p>
        </div>}
        {mobile && <div className="grid grid-cols-2 rounded-xl bg-slate-100 p-1">
          {["K-LIVE 앱","PRISM · OBS"].map((label,i)=><button type="button" key={label} aria-pressed={useApp===(i===0)} onClick={()=>{setShowKey(false);chooseApp(i===0)}} className={"rounded-lg py-3 text-sm font-bold "+(useApp===(i===0)?"bg-white text-blue-700 shadow-sm":"text-slate-600")}>{label}</button>)}
        </div>}
        {mobile && <div role="status" className={`rounded-2xl border p-3.5 text-xs leading-relaxed break-keep ${appActive || signal?.live ? "bg-amber-50 text-amber-950 border-amber-200" : "bg-brand-50 text-brand-800 border-brand-100"}`}>
          <p className="flex items-center gap-1.5 text-[13px] font-bold">
            <Monitor size={16} className="shrink-0"/>
            {appActive ? "K-LIVE 앱이 연결 중이거나 송출 중입니다" : signal?.live ? "이미 송출 신호를 받고 있습니다" : "영상은 한 곳에서만 보내 주세요"}
          </p>
          <p className="mt-1">같은 채널에서 K-LIVE 앱과 PRISM·OBS(RTMPS)를 동시에 시작할 수 없습니다. 앱 송출 중에도 PC에서 채팅·상품·효과를 관리할 수 있어요.</p>
          <details className="mt-1.5">
            <summary className="cursor-pointer font-semibold py-1">송출 방법을 바꾸려면</summary>
            <p>현재 방송을 마친 뒤 사용 중인 앱이나 프로그램에서도 송출을 종료하세요. ‘송출 신호 없음’을 확인하고 다음 예정 방송에서 원하는 방식을 선택하세요. 방법을 바꾸기 위해 키를 재발급할 필요는 없습니다.</p>
          </details>
        </div>}
        {mobile&&useApp?<><GetApp compact/><p className="text-sm leading-relaxed text-slate-600">휴대폰에서 K-LIVE 앱을 열고 방송 연결 QR을 스캔하세요. 앱에서 방송을 시작하면 신호를 확인한 뒤 공개됩니다.</p><PairPanel liveId={live.id}/></>:<>
        {!mobile && <div className="rounded-2xl border-2 border-brand-200 bg-gradient-to-r from-brand-50 to-brand-100/40 p-4 flex items-start gap-3">
          <Icon name="Lightbulb_icon" size={26} className="flex-shrink-0" />
          <p className="text-[12px] text-brand-800 leading-relaxed">
            유튜브를 거치지 않고 OBS·PRISM 에서 <b>K LIVE BOX 서버로 직접 송출</b>합니다.
            송출을 켜면 몇 초 뒤 시청 페이지에 영상이 나오고, 라이브 카드의 <b>시작</b>을 눌러야 {CREW_LABEL}들에게 LIVE 로 공개됩니다.
          </p>
        </div>}

        {/* 송출 신호 상태 */}
        <div className={`rounded-xl p-3.5 border flex items-center gap-3 ${signal?.live ? "bg-green-50 border-green-200" : "bg-gray-50 border-gray-200"}`}>
          <span className={`w-2.5 h-2.5 rounded-full flex-shrink-0 ${signal?.live ? "bg-green-500 animate-pulse" : "bg-gray-300"}`} />
          <div className="flex-1 min-w-0">
            <p className={`text-xs font-bold ${signal?.live ? "text-green-700" : "text-gray-600"}`}>
              {info === null ? "송출 신호 확인 중…" : !signal || signal.error ? "송출 신호 확인 불가" : signal.live ? "송출 신호 수신 중" : "송출 신호 없음"}
            </p>
            <p className="text-[10px] text-gray-500 mt-0.5">
              {signal?.live
                ? `시청 ${signal.viewerCount ?? 0}명 · 상태 ${signal.health === "STARVING" ? "불안정(업로드 대역폭 부족)" : "정상"}`
                : signal?.error
                  ? `상태 조회 오류: ${signal.error}`
                  : appActive ? "휴대폰 연결을 확인해 주세요. 앱 사용 중에는 스트림 키를 변경할 수 없어요." : "OBS·PRISM 에서 방송 시작을 누르면 10초 안에 여기에 표시됩니다"}
            </p>
          </div>
          <button onClick={load} className="text-[11px] text-gray-500 hover:text-gray-700 underline flex-shrink-0">새로고침</button>
        </div>

        {info?.points && <IvsPointSummary points={info.points} />}

        {info?.channelError && (
          <div className="rounded-xl p-3 bg-red-50 border border-red-200 text-[11px] text-red-700 leading-relaxed"><Icon name="Warning" size={12} className="mr-1 align-text-bottom" />{info.channelError}</div>
        )}

        {/* 서버 주소 */}
        <div className="bg-brand-50/60 border border-brand-100 rounded-xl p-3.5">
          <p className="text-xs font-bold text-brand-800 mb-1.5 flex items-center gap-1">
            <Icon name="Broadcast_icon" size={14} /> 서버 주소 (RTMPS)
          </p>
          <div className="flex items-center gap-2">
            <code className="text-[11px] font-mono bg-white px-2.5 py-2 rounded-lg flex-1 truncate border border-brand-200 text-gray-800">{ingestUrl || "준비 중…"}</code>
            <button
              onClick={() => ingestUrl && copyToClipboard(ingestUrl)}
              className="p-2 text-brand-700 hover:text-brand-800 bg-white rounded-lg border border-brand-200 hover:bg-brand-100 transition-colors flex-shrink-0"
              title="복사" aria-label="서버 주소 복사"
            >
              <Icon name="Copy" size={14} />
            </button>
          </div>
        </div>

        {/* 스트림 키 */}
        <div className="bg-brand-50/60 border border-brand-100 rounded-xl p-3.5">
          <p className="text-xs font-bold text-brand-800 mb-1.5 flex items-center gap-1">
            <Icon name="StreamKey_icon" size={14} /> 스트림 키
          </p>
          <p className="text-[10px] text-brand-700/70 mb-2 leading-relaxed">
            셀러 계정마다 하나씩 발급되며 모든 자체 송출 라이브에 같은 키를 씁니다. 외부에 노출되지 않게 주의하세요.
          </p>
          <div className="flex items-center gap-2">
            <code className="flex-1 text-[12px] font-mono border border-brand-200 rounded-lg px-2.5 py-2 bg-white min-w-0 truncate text-gray-800">
              {appActive ? "앱 사용 중" : streamKey ? (showKey ? streamKey : "•".repeat(Math.min(28, streamKey.length))) : "준비 중…"}
            </code>
            <button disabled={!streamKey}
              onClick={() => setShowKey(v => !v)}
              className={`p-2 rounded-lg border transition-colors flex-shrink-0 ${showKey ? "text-brand-700 bg-brand-100 border-brand-300" : "text-gray-400 bg-white border-brand-200 hover:bg-brand-100"}`}
              title={showKey ? "숨기기" : "표시"} aria-label={showKey ? "스트림 키 숨기기" : "스트림 키 표시"}
            >
              <Icon name="Eye" size={14} />
            </button>
            <button
              disabled={!streamKey}
              onClick={() => streamKey && copyToClipboard(streamKey)}
              className="p-2 text-brand-700 hover:text-brand-800 bg-white rounded-lg border border-brand-200 hover:bg-brand-100 transition-colors flex-shrink-0"
              title="복사" aria-label="스트림 키 복사"
            >
              <Icon name="Copy" size={14} />
            </button>
          </div>
          <button
            onClick={rotateKey}
            disabled={rotating || !streamKey}
            className={buttonClass("secondary", "sm", { className: "mt-2 h-8 text-[11px] gap-1" })}
          >
            {rotating ? <Loader2 size={12} className="animate-spin" /> : <Zap size={12} />} 스트림 키 재발급
          </button>
        </div>

        {/* OBS 설정 순서 */}
        <div className="bg-white border border-gray-200 rounded-xl p-3.5">
          <p className="text-xs font-bold text-gray-700 mb-2 flex items-center gap-1"><Monitor size={13} /> OBS 설정 순서</p>
          <ol className="space-y-1">
            {OBS_STEPS.map((t, i) => (
              <li key={i} className="text-[11px] text-gray-600 flex gap-2"><span className="text-brand-600 font-bold flex-shrink-0">{i + 1}.</span>{t}</li>
            ))}
          </ol>
        </div>

        {/* 권장 인코딩 */}
        <div className="bg-white border border-gray-200 rounded-xl p-3.5">
          <p className="text-xs font-bold text-gray-700 mb-2">권장 인코딩 설정</p>
          <div className="grid grid-cols-1 sm:grid-cols-2 gap-x-4 gap-y-1">
            {ENCODING.map(e => (
              <div key={e.label} className="flex justify-between text-[11px]"><span className="text-gray-400">{e.label}</span><span className="text-gray-700 font-medium">{e.value}</span></div>
            ))}
          </div>
        </div>

        {/* 최근 포인트 내역 */}
        {info?.points && info.points.recent.length > 0 && (
          <div className="bg-white border border-gray-200 rounded-xl p-3.5">
            <p className="text-xs font-bold text-gray-700 mb-2">최근 포인트 내역</p>
            <div className="space-y-1">
              {info.points.recent.map(r => (
                <div key={r.id} className="flex items-center justify-between gap-2 text-[11px]">
                  <span className="text-gray-500 truncate">
                    {new Date(r.type === "USAGE" && r.periodStart ? r.periodStart : r.createdAt).toLocaleString("ko-KR", { month: "numeric", day: "numeric", hour: "2-digit", minute: "2-digit" })}
                    {" · "}
                    {r.type === "USAGE"
                      ? `송출 ${Math.round(r.inputSeconds / 60)}분 · 시청 ${Math.round(r.deliveredSeconds / 60)}분`
                      : r.type === "GRANT" ? "충전" : r.type === "WAIVE" ? "면제" : "조정"}
                  </span>
                  <span className={`font-bold flex-shrink-0 ${r.amount > 0 ? "text-green-600" : "text-gray-700"}`}>
                    {r.amount > 0 ? "+" : ""}{Math.round(r.amount * 100) / 100}P
                  </span>
                </div>
              ))}
            </div>
          </div>
        )}
        </>}
      </div>
    </Modal>
  );
}

function StreamSetupModal({ live, onClose, onSaved, copyToClipboard }: {
  live: LiveStream; onClose: () => void; onSaved: () => void; copyToClipboard: (t: string) => void;
}) {
  const { appAlert } = useAppDialog();
  const toast = useToast();
  const [streamKey, setStreamKey] = useState(live.streamKey || "");
  const [showKey, setShowKey] = useState(false);
  const [saving, setSaving] = useState(false);
  const dirty = streamKey.trim() !== (live.streamKey || "");

  const saveKey = async () => {
    if (saving) return;
    setSaving(true);
    try {
      const res = await roomFetch("/api/live", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ action: "update_stream_key", liveId: live.id, streamKey: streamKey.trim() }),
      });
      if (res.ok) {
        toast.success("저장되었습니다");
        onSaved();
      } else {
        const d = await res.json().catch(() => ({}));
        appAlert({ message: d?.error || "스트림 키 저장에 실패했습니다.", type: "warning" });
      }
    } catch {
      appAlert({ message: "스트림 키 저장 중 오류가 발생했습니다.", type: "warning" });
    } finally {
      setSaving(false);
    }
  };

  const OBS_STEPS = [
    "OBS Studio 실행 → 설정 → 방송",
    "서비스: YouTube - RTMP (또는 사용자 지정)",
    `서버: ${YOUTUBE_RTMP_URL}`,
    "스트림 키: 아래에 저장한 키 입력",
    "확인 후 메인 화면에서 '방송 시작' 클릭",
  ];
  const PRISM_STEPS = [
    "PRISM Live Studio 실행 → 방송 설정",
    "커스텀 RTMP 선택",
    `URL: ${YOUTUBE_RTMP_URL} / 스트림 키 동일 입력`,
    "'Go Live' 클릭으로 송출 시작",
  ];
  const ENCODING = [
    { label: "해상도", value: "1280×720 (720p)" },
    { label: "프레임레이트", value: "30fps" },
    { label: "비트레이트", value: "2500~4000 kbps" },
    { label: "코덱", value: "H.264" },
  ];

  return (
    <Modal title="송출 설정 (OBS · PRISM)" onClose={onClose} escToClose={false}>
      <div className="p-5 space-y-4 max-h-[70vh] overflow-y-auto">
        {/* 상단 안내 배너 */}
        <div className="rounded-2xl border-2 border-brand-200 bg-gradient-to-r from-brand-50 to-brand-100/40 p-4 flex items-start gap-3">
          <Icon name="Lightbulb_icon" size={26} className="flex-shrink-0" />
          <p className="text-[12px] text-brand-800 leading-relaxed">
            YouTube 스튜디오에서 발급받은 <b>스트림 키</b>를 아래에 저장하고,
            OBS 또는 PRISM Live에 서버 주소와 함께 입력하면 유튜브로 송출됩니다.
            송출이 시작되면 K LIVE BOX 시청 페이지에 유튜브 방송이 자동으로 표시돼요.
          </p>
        </div>

        {/* RTMP 서버 주소 */}
        <div className="bg-brand-50/60 border border-brand-100 rounded-xl p-3.5">
          <p className="text-xs font-bold text-brand-800 mb-1.5 flex items-center gap-1">
            <Icon name="Broadcast_icon" size={14} /> RTMP 서버 주소
          </p>
          <div className="flex items-center gap-2">
            <code className="text-[11px] font-mono bg-white px-2.5 py-2 rounded-lg flex-1 truncate border border-brand-200 text-gray-800">{YOUTUBE_RTMP_URL}</code>
            <button
              onClick={() => copyToClipboard(YOUTUBE_RTMP_URL)}
              className="p-2 text-brand-700 hover:text-brand-800 bg-white rounded-lg border border-brand-200 hover:bg-brand-100 transition-colors flex-shrink-0"
              title="복사"
              aria-label="RTMP 서버 주소 복사"
            >
              <Icon name="Copy" size={14} />
            </button>
          </div>
        </div>

        {/* 스트림 키 입력/저장 */}
        <div className="bg-brand-50/60 border border-brand-100 rounded-xl p-3.5">
          <p className="text-xs font-bold text-brand-800 mb-1.5 flex items-center gap-1">
            <Icon name="StreamKey_icon" size={14} /> 스트림 키
          </p>
          <p className="text-[10px] text-brand-700/70 mb-2 leading-relaxed">
            YouTube 스튜디오(studio.youtube.com) → 만들기 → 라이브 스트리밍 시작 → 스트림 키 복사
          </p>
          <div className="flex items-center gap-2">
            <input
              type={showKey ? "text" : "password"}
              className="flex-1 text-[12px] font-mono border border-brand-200 rounded-lg px-2.5 py-2 bg-white focus:outline-none focus:ring-1 focus:ring-brand-300 min-w-0"
              placeholder="예: abcd-efgh-ijkl-mnop-qrst"
              value={streamKey}
              onChange={e => setStreamKey(e.target.value)}
            />
            <button
              onClick={() => setShowKey(v => !v)}
              className={`p-2 rounded-lg border transition-colors flex-shrink-0 ${showKey ? "text-brand-700 bg-brand-100 border-brand-300" : "text-gray-400 bg-white border-brand-200 hover:bg-brand-100"}`}
              title={showKey ? "숨기기" : "표시"}
              aria-label={showKey ? "스트림 키 숨기기" : "스트림 키 표시"}
            >
              <Icon name="Eye" size={14} />
            </button>
            <button
              onClick={() => {
                if (!streamKey.trim()) { appAlert({ message: "복사할 스트림 키가 없습니다.", type: "warning" }); return; }
                copyToClipboard(streamKey.trim());
              }}
              className="p-2 text-brand-700 hover:text-brand-800 bg-white rounded-lg border border-brand-200 hover:bg-brand-100 transition-colors flex-shrink-0"
              title="복사"
              aria-label="스트림 키 복사"
            >
              <Icon name="Copy" size={14} />
            </button>
          </div>
          <button
            onClick={saveKey}
            disabled={!dirty || saving}
            className={buttonClass("primary", "md", { fullWidth: true, className: "mt-2" })}
          >
            {saving ? <Loader2 size={13} className="animate-spin" /> : <Icon name="Check" size={13} />}
            {dirty ? "스트림 키 저장" : "저장됨"}
          </button>
        </div>

        {/* OBS 설정 방법 */}
        <div>
          <p className="text-xs font-bold text-gray-800 mb-2 flex items-center gap-1.5">
            <Icon name="Studio_icon" size={15} /> OBS Studio 설정 방법
          </p>
          <div className="space-y-2">
            {OBS_STEPS.map((s, i) => (
              <div key={i} className="flex gap-2.5 items-start">
                <HexNumBadge size={20} fontSize={9} className="flex-shrink-0 mt-0.5">{i + 1}</HexNumBadge>
                <p className="text-[12px] text-gray-700 leading-relaxed break-all">{s}</p>
              </div>
            ))}
          </div>
        </div>

        {/* PRISM 설정 방법 */}
        <div>
          <p className="text-xs font-bold text-gray-800 mb-2 flex items-center gap-1.5">
            <Icon name="SnsLiveStream_icon" size={15} /> PRISM Live 설정 방법
          </p>
          <div className="space-y-2">
            {PRISM_STEPS.map((s, i) => (
              <div key={i} className="flex gap-2.5 items-start">
                <HexNumBadge size={20} fontSize={9} className="flex-shrink-0 mt-0.5">{i + 1}</HexNumBadge>
                <p className="text-[12px] text-gray-700 leading-relaxed break-all">{s}</p>
              </div>
            ))}
          </div>
        </div>

        {/* 권장 인코딩 설정 */}
        <div>
          <p className="text-xs font-bold text-gray-800 mb-2 flex items-center gap-1.5">
            <Icon name="StreamQuality_icon" size={15} /> 권장 인코딩 설정
          </p>
          <div className="grid grid-cols-2 gap-2">
            {ENCODING.map(e => (
              <div key={e.label} className="bg-brand-50/60 border border-brand-100 rounded-xl px-3 py-2.5">
                <p className="text-[10px] text-brand-700/70">{e.label}</p>
                <p className="text-[12px] font-bold text-gray-800 mt-0.5">{e.value}</p>
              </div>
            ))}
          </div>
        </div>

        {/* 주의 안내 */}
        <div className="flex items-start gap-2 p-3 bg-brand-50 border border-brand-200 rounded-xl">
          <Icon name="Warning" size={13} className="text-brand-500 flex-shrink-0 mt-0.5" />
          <p className="text-[11px] text-brand-700 leading-relaxed">
            스트림 키는 방송 송출 권한이 있는 비밀값입니다. 외부에 공유하지 마세요.
            유튜브에서 방송이 시작되면 라이브 URL을 확인해 <b>외부 라이브 URL</b>에 입력(또는 자동 감지)해야 시청 페이지에 표시됩니다.
          </p>
        </div>
      </div>
      <div className="flex items-center justify-end px-5 py-4 border-t border-gray-100">
        <button onClick={onClose} className={buttonClass("primary", "lg", { className: "min-w-[96px]" })}>
          확인
        </button>
      </div>
    </Modal>
  );
}

// ─── 사이트 설정 패널 ───
function LiveSiteSettingsPanel() {
  const [settings, setSettings] = useState<LiveSiteSettings>(LIVE_SITE_DEFAULTS);
  const [loading, setLoading] = useState(true);
  const [loadError, setLoadError] = useState(false);
  const [loadAttempt, setLoadAttempt] = useState(0);
  const [saving, setSaving] = useState(false);
  const toast = useToast();
  const [imgMode, setImgMode] = useState<"url" | "upload">("url");
  const [imgUploading, setImgUploading] = useState(false);
  const imgFileRef = useRef<HTMLInputElement>(null);

  useEffect(() => {
    const controller = new AbortController();
    setLoading(true);
    setLoadError(false);
    roomFetch("/api/seller/live-site-settings", { signal: controller.signal })
      .then(async (res) => {
        if (!res.ok) throw new Error("설정을 불러오지 못했습니다.");
        const data = await res.json();
        if (!data.settings) throw new Error("설정 응답이 올바르지 않습니다.");
        setSettings({ ...LIVE_SITE_DEFAULTS, ...data.settings });
      })
      .catch(() => { if (!controller.signal.aborted) setLoadError(true); })
      .finally(() => { if (!controller.signal.aborted) setLoading(false); });
    return () => controller.abort();
  }, [loadAttempt]);

  const showToast = (msg: string, type: "success" | "error" = "success") => {
    if (type === "success") toast.success(msg);
    else toast.error(msg);
  };

  const handleSave = async () => {
    setSaving(true);
    try {
      const res = await roomFetch("/api/seller/live-site-settings", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify(settings),
      });
      const data = await res.json().catch(() => ({}));
      if (res.ok) showToast(data.preview ? "미리보기 서버에 저장했습니다." : "저장되었습니다");
      else showToast(data.error || "저장에 실패했습니다.", "error");
    } catch {
      showToast("저장 중 오류가 발생했습니다.", "error");
    } finally {
      setSaving(false);
    }
  };

  const set = (key: keyof LiveSiteSettings, value: string) =>
    setSettings(prev => ({ ...prev, [key]: value }));

  const handleImgFileChange = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (!file) return;
    setImgUploading(true);
    try {
      const formData = new FormData();
      formData.append("files", file, file.name || "preview.jpg");
      const res = await roomFetch("/api/upload", { method: "POST", body: formData });
      if (res.ok) {
        const data = await res.json();
        const url = data?.urls?.[0] || data?.url || "";
        if (url) set("previewImage", url);
      } else {
        showToast("이미지 업로드에 실패했습니다.", "error");
      }
    } catch {
      showToast("업로드 중 오류가 발생했습니다.", "error");
    } finally {
      setImgUploading(false);
      if (imgFileRef.current) imgFileRef.current.value = "";
    }
  };

  if (loading) {
    return <LoadingState label="설정을 불러오는 중..." />;
  }

  if (loadError) {
    return (
      <div className="flex flex-wrap items-center justify-between gap-3 rounded-xl border border-gray-200 bg-white p-4">
        <p className="text-sm text-gray-700" role="alert">라이브 사이트 설정을 불러오지 못했습니다.</p>
        <Button size="sm" onClick={() => setLoadAttempt((attempt) => attempt + 1)}>다시 불러오기</Button>
      </div>
    );
  }

  return (
    <div className="space-y-4 pb-6 relative">

      {/* 기본 정보 */}
      <div className="bg-white rounded-xl border border-gray-100 p-4 space-y-4">
        <h3 className="text-sm font-bold text-gray-800 flex items-center gap-2">
          <Globe size={14} className="text-gray-400" /> 기본 정보
        </h3>
        <div>
          <label className="text-xs font-semibold text-gray-600 flex items-center gap-1 mb-1.5">
            <Type size={12} /> 사이트 제목
          </label>
          <input
            type="text"
            className="input-field text-sm"
            placeholder="예: 하늘 Pick 라이브"
            value={settings.siteTitle}
            onChange={e => set("siteTitle", e.target.value)}
          />
          <p className="text-[11px] text-gray-400 mt-1">방송실 제목이 없을 때 대문과 시청 화면에 표시돼요. 둘 다 비우면 샵 이름이 표시됩니다.</p>
        </div>
        <div>
          <label className="text-xs font-semibold text-gray-600 flex items-center gap-1 mb-1.5">
            <AlignLeft size={12} /> 라이브 소개 텍스트
          </label>
          <textarea
            className="input-field text-sm h-24 resize-none"
            placeholder="방송 중일 때 우측 패널에 표시되는 소개글을 입력하세요."
            value={settings.liveIntro}
            onChange={e => set("liveIntro", e.target.value)}
          />
        </div>
      </div>

      <LiveMarginDesignPicker disabled={saving} value={settings.marginDesign} onChange={(value) => set("marginDesign", value)} />

      {/* 미리보기 설정 */}
      <div className="bg-white rounded-xl border border-gray-100 p-4 space-y-4">
        <h3 className="text-sm font-bold text-gray-800 flex items-center gap-2">
          <ImageIcon size={14} className="text-gray-400" /> 미리보기 설정 (방송 중이 아닐 때)
        </h3>
        <div>
          <label className="text-xs font-semibold text-gray-600 flex items-center gap-1 mb-1.5">
            <ImageIcon size={12} /> 미리보기 이미지
          </label>
          {/* 입력 모드 토글 */}
          <div className="flex gap-1 mb-2">
            <button
              type="button"
              onClick={() => setImgMode("url")}
              className={`flex items-center gap-1 px-3 py-1.5 rounded-lg text-xs font-medium transition-all border ${imgMode === "url" ? "bg-white border-gray-300 text-gray-800 shadow-sm" : "border-transparent text-gray-400 hover:text-gray-600"}`}
            >
              <Link size={11} /> URL 입력
            </button>
            <button
              type="button"
              onClick={() => setImgMode("upload")}
              className={`flex items-center gap-1 px-3 py-1.5 rounded-lg text-xs font-medium transition-all border ${imgMode === "upload" ? "bg-white border-gray-300 text-gray-800 shadow-sm" : "border-transparent text-gray-400 hover:text-gray-600"}`}
            >
              <ImageIcon size={11} /> 파일 업로드
            </button>
          </div>
          {imgMode === "url" ? (
            <input
              type="url"
              className="input-field text-sm"
              placeholder="https://... 또는 /uploads/..."
              value={settings.previewImage}
              onChange={e => set("previewImage", e.target.value)}
            />
          ) : (
            <div className="flex items-center gap-2">
              <input
                ref={imgFileRef}
                type="file"
                accept="image/*"
                className="hidden"
                onChange={handleImgFileChange}
              />
              <button
                type="button"
                onClick={() => imgFileRef.current?.click()}
                disabled={imgUploading}
                className="flex items-center gap-1.5 px-4 py-2 rounded-xl border border-gray-200 bg-gray-50 text-xs font-medium text-gray-700 hover:bg-gray-100 transition-colors disabled:opacity-50"
              >
                {imgUploading ? <Loader2 size={13} className="animate-spin" /> : <ImageIcon size={13} />}
                {imgUploading ? "업로드 중..." : "이미지 선택"}
              </button>
              {settings.previewImage && (
                <span className="text-[11px] text-green-600 flex items-center gap-1">
                  <CheckCircle size={11} /> 업로드 완료
                </span>
              )}
            </div>
          )}
          {settings.previewImage && (
            <div className="mt-2 relative w-20 h-20 rounded-xl overflow-hidden border border-gray-200">
              <img src={settings.previewImage} alt="미리보기" className="w-full h-full object-cover" onError={e => (e.currentTarget.style.display = "none")} />
            </div>
          )}
        </div>
        <div>
          <label className="text-xs font-semibold text-gray-600 flex items-center gap-1 mb-1.5">
            <Link size={12} /> 이미지 클릭 시 연결 링크
          </label>
          <input
            type="url"
            className="input-field text-sm"
            placeholder="https://..."
            value={settings.previewImageLink}
            onChange={e => set("previewImageLink", e.target.value)}
          />
          <p className="text-[11px] text-gray-400 mt-1">연결할 링크가 있을 시 입력해 주세요.</p>
        </div>
        <div>
          <label className="text-xs font-semibold text-gray-600 flex items-center gap-1 mb-1.5">
            <Palette size={12} /> 미리보기 배경 색상
          </label>
          <div className="flex items-center gap-3">
            <input
              type="color"
              className="w-10 h-10 rounded-lg border border-gray-200 cursor-pointer p-0.5"
              value={settings.previewBgColor}
              onChange={e => set("previewBgColor", e.target.value)}
            />
            <input
              type="text"
              className="input-field text-sm flex-1 font-mono"
              value={settings.previewBgColor}
              onChange={e => set("previewBgColor", e.target.value)}
              placeholder="#1a0a00"
            />
          </div>
        </div>
      </div>

      {/* 테마 설정 */}
      <div className="bg-white rounded-xl border border-gray-100 p-4 space-y-4">
        <h3 className="text-sm font-bold text-gray-800 flex items-center gap-2">
          <Palette size={14} className="text-gray-400" /> 테마 설정
        </h3>
        <div>
          <label className="text-xs font-semibold text-gray-600 flex items-center gap-1 mb-1.5">
            <Palette size={12} /> 기본 강조 색상
          </label>
          <div className="flex items-center gap-3">
            <input
              type="color"
              className="w-10 h-10 rounded-lg border border-gray-200 cursor-pointer p-0.5"
              value={settings.themeColor}
              onChange={e => set("themeColor", e.target.value)}
            />
            <input
              type="text"
              className="input-field text-sm flex-1 font-mono"
              value={settings.themeColor}
              onChange={e => set("themeColor", e.target.value)}
              placeholder="#1F66D6"
            />
          </div>
          <p className="text-[11px] text-gray-400 mt-1">방송 입구의 시청 버튼과 특가 배지에 적용됩니다.</p>
        </div>
        <div>
          <label className="text-xs font-semibold text-gray-600 flex items-center gap-1 mb-1.5">
            <Palette size={12} /> 버튼 색상
          </label>
          <div className="flex items-center gap-3">
            <input
              type="color"
              className="w-10 h-10 rounded-lg border border-gray-200 cursor-pointer p-0.5"
              value={settings.buttonColor}
              onChange={e => set("buttonColor", e.target.value)}
            />
            <input
              type="text"
              className="input-field text-sm flex-1 font-mono"
              value={settings.buttonColor}
              onChange={e => set("buttonColor", e.target.value)}
              placeholder="#1F66D6"
            />
          </div>
        </div>

        {/* 미리보기 */}
        <div className="mt-2 p-3 rounded-xl border border-gray-100" style={{ backgroundColor: settings.previewBgColor }}>
          <p className="mb-2 truncate text-xs font-bold" style={{ color: readableTextOn(settings.previewBgColor) }}>{settings.siteTitle || "사이트 제목 미리보기"}</p>
          <div className="flex gap-2">
            <div
              className="px-3 py-1.5 rounded-full text-xs font-bold"
              style={{ backgroundColor: settings.buttonColor, color: readableTextOn(settings.buttonColor) }}
            >
              버튼 예시
            </div>
            <div
              className="px-2 py-1 rounded-full text-[10px] font-bold"
              style={{ backgroundColor: settings.themeColor, color: readableTextOn(settings.themeColor) }}
            >
              강조 배지
            </div>
          </div>
        </div>
      </div>

      {/* 저장 버튼 */}
      <Button size="lg" fullWidth onClick={handleSave} loading={saving} icon={<Save size={15} />}>
        {saving ? "저장 중..." : "설정 저장"}
      </Button>
    </div>
  );
}

// 라이브 목록 자리 표시(2026-12-08) — 글자 대신 카드 모양으로 보여 줘 화면이 덜 흔들린다
// 자체 송출 포인트 알림 띠(2026-12-16, 2026-12-19 무제한 유예로 변경)
//  - 충전으로 새 스트림 키가 발급되면: OBS·PRISM에 새 키를 다시 넣어 달라는 안내([확인]으로 닫기)
//  - 자체 송출 방송 중: 남은 방송 가능 시간을 항상 표시, 30분 미만이면 빨간 경고 + [바로 충전](1분마다 다시 확인)
//  - 방송 중 잔액이 바닥나면: 끊지 않고 미납으로 이어 간다는 안내. 방송이 끝난 뒤 미납이 남으면 [결제하기]
//  방송실 관리 화면 전용이다(시청자 화면에는 보이지 않는다).
// 2026-12-20 카드로 바로 충전 + 계좌 입금 충전 요청을 고르는 충전 창(components/shared/LivePointCharge.tsx)
function ChargeRequestButton({ kind, className, label }: { kind: "charge" | "debt"; className: string; label?: string }) {
  return <LivePointChargeButton kind={kind} label={label} className={className} />;
}

// 2026-12-20 새 라이브 생성 창: 스트림 키가 바뀌었다는 눈에 띄는 안내(+새 키 복사)
function StreamKeyChangedNotice({ changedAt, streamKey }: { changedAt: number; streamKey: string }) {
  const [copied, setCopied] = useState(false);
  const when = new Date(changedAt).toLocaleString("ko-KR", { month: "numeric", day: "numeric", hour: "numeric", minute: "2-digit" });
  return (
    <div className="rounded-xl border-2 border-red-400 bg-red-50 p-4 text-red-900 shadow-sm" role="alert" data-testid="create-key-changed">
      <div className="flex items-center gap-2">
        <span className="flex h-7 w-7 shrink-0 items-center justify-center rounded-full bg-red-600 text-white"><Icon name="Warning" size={15} /></span>
        <p className="text-[15px] font-extrabold">스트림 키가 바뀌었어요!</p>
      </div>
      <p className="mt-2 text-[13px] leading-relaxed">
        {when}에 자체 송출 스트림 키가 새로 발급됐어요. <b>예전 키로는 송출이 안 돼요.</b> 자체 송출로 방송한다면 OBS·PRISM에 아래 새 키를 다시 넣어 주세요.
      </p>
      {streamKey ? (
        <div className="mt-2 flex items-center gap-2 rounded-lg bg-white px-3 py-2 ring-1 ring-red-200">
          <code className="min-w-0 flex-1 truncate text-[12px] text-gray-800">{streamKey.slice(0, 6)}{"•".repeat(10)}{streamKey.slice(-4)}</code>
          <button
            type="button"
            data-testid="create-key-copy"
            onClick={async () => { try { await navigator.clipboard.writeText(streamKey); setCopied(true); setTimeout(() => setCopied(false), 2000); } catch {} }}
            className="shrink-0 rounded-md bg-red-600 px-3 py-1.5 text-[12px] font-bold text-white">{copied ? "복사됨" : "새 키 복사"}</button>
        </div>
      ) : (
        <p className="mt-2 text-[12px] text-red-700">새 키는 라이브 카드의 [송출 설정]에서 확인할 수 있어요.</p>
      )}
      <p className="mt-2 text-[12px] text-red-700">K-LIVE 앱은 새 키를 자동으로 받아 따로 입력하지 않아도 돼요. 새 키로 송출이 들어오면 이 안내는 사라져요.</p>
    </div>
  );
}

function LivePointAlertBanner({ points, selfStreaming, onRefresh }: { points: IvsPoints | null; selfStreaming: boolean; onRefresh: () => void }) {
  useEffect(() => {
    if (!selfStreaming) return;
    const t = setInterval(() => { if (!document.hidden) onRefresh(); }, 60_000);
    return () => clearInterval(t);
  }, [selfStreaming, onRefresh]);
  const alert = points?.alert;
  const st = points?.status;
  const minutes = st?.minutesLeft ?? alert?.minutesLeft ?? null;
  const debt = st?.debt ?? 0;
  const showLive = selfStreaming && minutes != null;
  const low = showLive && minutes! < 30;
  if (!alert?.newKeyAt && !showLive && !debt) return null;
  return (
    <div className="mb-4 space-y-2" data-testid="live-point-alert">
      {alert?.newKeyAt && (
        <div className="flex flex-wrap items-center gap-2 rounded-xl border border-brand-200 bg-brand-50 px-4 py-3 text-[13px] text-brand-900" role="status">
          <Icon name="Warning" size={15} />
          <p className="min-w-0 flex-1 leading-relaxed"><b>새 스트림 키가 발급됐어요.</b> 예전 키로는 송출이 안 돼요. [송출 설정]에서 새 키를 복사해 OBS·PRISM에 다시 넣어 주세요.</p>
          <button
            onClick={async () => { await roomFetch("/api/seller/live/ivs", { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ action: "dismiss_new_key" }) }).catch(() => {}); onRefresh(); }}
            className="shrink-0 rounded-lg bg-white px-3 py-1.5 text-[12px] font-bold text-brand-700 ring-1 ring-brand-200">확인</button>
        </div>
      )}
      {selfStreaming && debt > 0 ? (
        <div className="flex flex-wrap items-center gap-2 rounded-xl border border-red-200 bg-red-50 px-4 py-3 text-[13px] text-red-800" role="alert" data-testid="live-point-debt-live">
          <Icon name="Warning" size={15} />
          <p className="min-w-0 flex-1 leading-relaxed"><b>포인트를 모두 써서 미납 {debt.toLocaleString()}P로 방송 중이에요.</b> 방송은 끊기지 않아요. 방송이 끝난 뒤 결제해야 다음 자체 송출을 시작할 수 있어요.</p>
          <ChargeRequestButton kind="charge" label="바로 충전" className="shrink-0 rounded-lg bg-red-600 px-3 py-1.5 text-[12px] font-bold text-white" />
        </div>
      ) : showLive ? (
        <div className={`flex flex-wrap items-center gap-2 rounded-xl border px-4 py-3 text-[13px] ${low ? "border-red-200 bg-red-50 text-red-800" : "border-brand-100 bg-brand-50/60 text-brand-900"}`} role={low ? "alert" : "status"} data-testid="live-point-remaining">
          {low && <Icon name="Warning" size={15} />}
          <p className="min-w-0 flex-1 leading-relaxed">
            <b>남은 방송 가능 시간 약 {Math.max(0, minutes!).toLocaleString()}분</b> (현재 {fmtPoint(points!.balance)})
            {low ? ". 포인트가 바닥나도 방송은 끊기지 않지만, 부족분은 방송이 끝난 뒤 결제해야 해요." : ""}
          </p>
          {low && <ChargeRequestButton kind="charge" label="바로 충전" className="shrink-0 rounded-lg bg-red-600 px-3 py-1.5 text-[12px] font-bold text-white" />}
        </div>
      ) : null}
      {!selfStreaming && debt > 0 && (
        <div className="flex flex-wrap items-center gap-2 rounded-xl border border-red-200 bg-red-50 px-4 py-3 text-[13px] text-red-800" role="alert" data-testid="live-point-debt">
          <Icon name="Warning" size={15} />
          <p className="min-w-0 flex-1 leading-relaxed"><b>자체 송출 미납 {debt.toLocaleString()}P</b>가 있어 새 자체 송출 방송을 시작할 수 없어요. 결제(충전)하면 미납이 먼저 빠지고, 남은 잔액이 {(st?.minStartPoints ?? 0).toLocaleString()}P 이상이면 바로 시작할 수 있어요.</p>
          <ChargeRequestButton kind="debt" className="shrink-0 rounded-lg bg-red-600 px-3 py-1.5 text-[12px] font-bold text-white" />
        </div>
      )}
    </div>
  );
}

function LiveListSkeleton() {
  return (
    <div className="space-y-3" role="status" aria-label="라이브 목록을 불러오는 중">
      {[0, 1, 2].map((i) => (
        <div key={i} className="flex gap-4 rounded-2xl border border-gray-100 bg-white p-4 animate-pulse">
          <div className="h-20 w-32 flex-shrink-0 rounded-xl bg-gray-100" />
          <div className="flex-1 space-y-2.5 py-1">
            <div className="h-4 w-2/3 rounded bg-gray-100" />
            <div className="h-3 w-1/2 rounded bg-gray-100" />
            <div className="h-3 w-1/3 rounded bg-gray-100" />
          </div>
        </div>
      ))}
    </div>
  );
}
