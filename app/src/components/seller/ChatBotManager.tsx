"use client";

import { roomFetch } from "@/lib/live/roomClient";
import { Icon } from "@/components/shared/Icon";
import { useState, useEffect, useCallback } from "react";
import { Bot, X, RefreshCw, Plus } from "lucide-react";
import HexNumBadge from "@/components/shared/HexNumBadge";
import { useAppDialog } from "@/components/shared/AppDialog";
import { Switch } from "@/components/ui/Switch";
import { Button } from "@/components/ui/Button";
import { Modal, ModalActions } from "@/components/ui/Modal";
import { EmptyState, LoadingState } from "@/components/ui/States";
import { useToast } from "@/components/ui/Toast";
import { fmtDateTime } from "@/lib/format";

// AI 챗봇 관리 (셀러 라이브 커머스 → AI 챗봇 탭)
// 봇 메시지는 앱 채팅에 발송(isBot). 계정 연결(YouTube·Facebook)은 '채널 연동' 탭에서만 하고,
// 이 탭에서는 "봇 메시지를 YouTube / Facebook 으로도 보내기" 스위치만 다룬다 (2026-11-30 탭 정리).

interface KeywordRule { keyword: string; response: string }
interface FaqRule { question: string; answer: string }

interface YoutubeStatus { connected: boolean; channelTitle: string | null; envReady: boolean }
/** /api/seller/facebook 응답 중 이 탭에서 쓰는 값 */
interface FbBotStatus { ready: boolean; connected: boolean; pageName: string | null; botSend: boolean }
type ChannelKey = "youtube" | "facebook";

interface BotConfig {
  enabled: boolean;
  greetingEnabled: boolean;
  greetingMessage: string;
  keywordEnabled: boolean;
  keywords: KeywordRule[];
  productInfoEnabled: boolean;
  spamFilterEnabled: boolean;
  bannedWords: string[];
  faqEnabled: boolean;
  faqs: FaqRule[];
  purchaseNudgeEnabled: boolean;
  purchaseNudgeMessage: string;
  purchaseNudgeInterval: number;
  statsEnabled: boolean;
  statsInterval: number;
  couponEnabled: boolean;
  couponInterval: number;
  youtubeSendEnabled: boolean;
  youtubeApiKey: string;
}

interface BotLog { id: string; message: string; createdAt: string; liveTitle: string }

const DEFAULT_CONFIG: BotConfig = {
  enabled: false,
  greetingEnabled: true,
  greetingMessage: "",
  keywordEnabled: true,
  keywords: [],
  productInfoEnabled: true,
  spamFilterEnabled: true,
  bannedWords: [],
  faqEnabled: true,
  faqs: [],
  purchaseNudgeEnabled: false,
  purchaseNudgeMessage: "",
  purchaseNudgeInterval: 5,
  statsEnabled: false,
  statsInterval: 10,
  couponEnabled: false,
  couponInterval: 10,
  youtubeSendEnabled: false,
  youtubeApiKey: "",
};

/* 토글 스위치 — 공용 Switch 사용 (켜짐 brand-500) */
function SwitchToggle({ on, onToggle, small, label, disabled }: { on: boolean; onToggle: () => void; small?: boolean; label?: string; disabled?: boolean }) {
  return <Switch checked={on} onChange={() => onToggle()} size={small ? "sm" : "md"} label={label} disabled={disabled} className="flex-shrink-0" />;
}

/* 기능 카드 래퍼 (육각 번호 + 아이콘 + 제목 + 토글) */
function FeatureCard({ num, icon, title, desc, on, onToggle, children }: {
  num: number; icon: string; title: string; desc: string; on: boolean; onToggle: () => void; children?: React.ReactNode;
}) {
  return (
    <div className={`rounded-xl border p-4 transition-all ${on ? "border-brand-200 bg-brand-50/40" : "border-gray-100 bg-white"}`}>
      <div className="flex items-start justify-between gap-3">
        <div className="flex items-start gap-2.5 min-w-0">
          <HexNumBadge size={24} fontSize={11} className="flex-shrink-0 mt-0.5">{num}</HexNumBadge>
          <div className="min-w-0">
            <p className="text-[13px] font-bold text-gray-900 flex items-center gap-1.5">
              <Icon name={icon} size={16} className="flex-shrink-0" /> {title}
            </p>
            <p className="text-[11px] text-gray-400 mt-0.5 leading-relaxed">{desc}</p>
          </div>
        </div>
        <SwitchToggle on={on} onToggle={onToggle} small label={`${title} 사용`} />
      </div>
      {on && children && <div className="mt-3 pt-3 border-t border-brand-100/70 space-y-2">{children}</div>}
    </div>
  );
}

/* AI 봇 사용법 가이드 모달 (브랜드 테마) */
function BotGuideModal({ onClose }: { onClose: () => void }) {
  const FEATURES = [
    { icon: "ChatJoin_icon", name: "자동 인사 메시지", desc: "시청자가 라이브에서 첫 채팅을 남기면 봇이 자동으로 환영 인사를 보내요. 인사 문구는 직접 수정할 수 있어요." },
    { icon: "SnsComment_icon", name: "키워드 자동 응답", desc: "채팅에 등록한 키워드가 포함되면 답변을 자동 발송해요. 앱 채팅과 YouTube 채팅 모두 감지해요." },
    { icon: "ProductDetail_icon", name: "상품 정보 자동 안내", desc: "“3번 상품 뭐예요?”, “가격 얼마예요?”, “재고 있어요?” 같은 질문에 라이브 상품의 이름·특가를 자동 안내해요." },
    { icon: "ChatBlock_icon", name: "스팸/욕설 필터", desc: "금지어가 포함된 앱 채팅을 자동 숨김 처리하고 경고를 발송해요. 금지어는 원하는 만큼 등록할 수 있어요." },
    { icon: "ProductQA_icon", name: "FAQ 자동 응답", desc: "자주 묻는 질문(예: 배송 언제)을 등록하면 해당 문구 감지 시 답변을 자동 발송해요." },
    { icon: "BuyNow_icon", name: "구매 유도 메시지", desc: "설정한 주기(분)마다 구매 유도 메시지를 자동 발송해 구매 전환을 도와요." },
    { icon: "StreamStats_icon", name: "라이브 통계 공지", desc: "현재 시청자 수·좋아요 수를 주기적으로 공지해 라이브 분위기를 띄워요." },
    { icon: "Coupon_icon", name: "쿠폰 코드 자동 공지", desc: "라이브에 발급된 쿠폰 코드를 주기적으로 공지해요. 쿠폰이 있는 라이브에서만 동작해요." },
  ];
  const KEYWORD_STEPS = [
    "「키워드 자동 응답」 카드의 스위치를 켜세요.",
    "왼쪽 입력란에 감지할 키워드를 입력하세요. (예: 배송)",
    "오른쪽 입력란에 자동 응답 내용을 입력하고 [추가]를 누르세요.",
    "하단의 [AI 봇 설정 저장] 버튼을 눌러야 실제로 적용돼요.",
  ];
  const YT_STEPS = [
    "라이브를 만들 때 링크 칸에 YouTube 또는 Facebook 방송 링크를 넣으세요. 링크에 맞는 쪽 채팅이 자동으로 연결돼요.",
    "YouTube 채팅과 Facebook 댓글도 우리 채팅창에 함께 들어오고, 봇이 키워드·FAQ·상품 질문을 똑같이 감지해 답해요. (Facebook 댓글은 페이지 연결 필요)",
    "계정 연결은 「채널 연동」 탭에서 해요. YouTube 채널 또는 Facebook 페이지를 연결해 두세요.",
    "이 탭의 「봇 메시지 보내기」에서 YouTube·Facebook 스위치를 켜고 저장하면, 봇 답변이 그쪽 채팅(댓글)에도 함께 올라가요.",
  ];
  const TIPS = [
    { icon: "BuyNow_icon", title: "구매 유도 키워드 예시", body: "「구매」, 「어디서 사요」, 「살게요」, 「주문」 키워드를 등록하고 “화면의 상품 목록에서 바로 구매하실 수 있어요!”라고 응답하게 해보세요." },
    { icon: "Shipping_icon", title: "배송 FAQ 미리 등록", body: "「배송 언제」 → “결제 후 3~5일 이내 출고됩니다” 처럼 방송마다 반복되는 질문은 FAQ로 등록해 두면 편해요." },
    { icon: "ChatBlock_icon", title: "금지어는 구체적으로", body: "너무 짧은 금지어(한 글자 등)는 정상 채팅까지 숨길 수 있어요. 광고 문구·욕설 등 구체적인 단어로 등록하세요." },
    { icon: "Clock_icon", title: "주기 메시지는 5~10분 추천", body: "구매 유도·쿠폰 공지가 너무 잦으면 도배처럼 느껴질 수 있어요. 5~10분 간격을 권장해요." },
  ];

  return (
    <Modal
      open
      onClose={onClose}
      closeOnBackdrop
      size="lg"
      title={<span className="flex items-center gap-2"><Icon name="Bot" size={22} /> 사용법 안내</span>}
      description="AI셀러봇 가이드"
      bodyClassName="space-y-5"
      footer={<ModalActions onConfirm={onClose} confirmText="확인했어요" />}
    >
          {/* 봇 동작 방식 */}
          <div className="rounded-2xl border-2 border-brand-200 bg-brand-50 p-4 flex items-start gap-3">
            <Icon name="Lightbulb_icon" size={26} className="flex-shrink-0" />
            <p className="text-[12px] text-brand-800 leading-relaxed">
              AI셀러봇은 <b>라이브 진행 중, 라이브 관리 페이지가 열려 있는 동안</b> 약 20초 간격으로 채팅을 분석해요.
              K LIVE BOX 앱 채팅과 YouTube 채팅·Facebook 댓글을 함께 감지하고, 봇 메시지는 <b><Icon name="Bot" size={13} className="align-text-bottom" /> 봇 배지</b>와 함께 앱 채팅에 표시됩니다.
            </p>
          </div>

          {/* 기능별 설명 */}
          <div>
            <p className="text-[13px] font-bold text-gray-900 mb-2.5 flex items-center gap-1.5">
              <Icon name="LiveChat_icon" size={15} /> 기능별 설명
            </p>
            <div className="space-y-2">
              {FEATURES.map((f, i) => (
                <div key={i} className="flex items-start gap-2.5 p-3 bg-brand-50/50 border border-brand-100/70 rounded-xl">
                  <HexNumBadge size={20} fontSize={9} className="flex-shrink-0 mt-0.5">{i + 1}</HexNumBadge>
                  <div className="min-w-0">
                    <p className="text-[12px] font-bold text-gray-800 flex items-center gap-1.5">
                      <Icon name={f.icon} size={14} className="flex-shrink-0" /> {f.name}
                    </p>
                    <p className="text-[11px] text-gray-500 mt-0.5 leading-relaxed">{f.desc}</p>
                  </div>
                </div>
              ))}
            </div>
          </div>

          {/* 키워드-응답 등록 방법 */}
          <div>
            <p className="text-[13px] font-bold text-gray-900 mb-2.5 flex items-center gap-1.5">
              <Icon name="SnsComment_icon" size={15} /> 키워드-응답 등록 방법
            </p>
            <div className="space-y-2">
              {KEYWORD_STEPS.map((s, i) => (
                <div key={i} className="flex gap-2.5 items-start">
                  <span className="w-5 h-5 rounded-full bg-brand-600 text-white text-[10px] font-black flex items-center justify-center flex-shrink-0 mt-0.5">{i + 1}</span>
                  <p className="text-[12px] text-gray-700 leading-relaxed">{s}</p>
                </div>
              ))}
            </div>
          </div>

          {/* YouTube 채팅 연동 */}
          <div>
            <p className="text-[13px] font-bold text-gray-900 mb-2.5 flex items-center gap-1.5">
              <Icon name="SnsNetwork_icon" size={15} /> YouTube·Facebook 채팅 연동 방법
            </p>
            <div className="space-y-2">
              {YT_STEPS.map((s, i) => (
                <div key={i} className="flex gap-2.5 items-start">
                  <span className="w-5 h-5 rounded-full bg-brand-400 text-gray-900 text-[10px] font-black flex items-center justify-center flex-shrink-0 mt-0.5">{i + 1}</span>
                  <p className="text-[12px] text-gray-700 leading-relaxed">{s}</p>
                </div>
              ))}
            </div>
          </div>

          {/* 활용 팁 */}
          <div>
            <p className="text-[13px] font-bold text-gray-900 mb-2.5 flex items-center gap-1.5">
              <Icon name="EmojiSparkle_icon" size={15} /> 활용 팁
            </p>
            <div className="space-y-2">
              {TIPS.map((t, i) => (
                <div key={i} className="p-3 bg-white border border-brand-200 rounded-xl">
                  <p className="text-[12px] font-bold text-brand-700 flex items-center gap-1.5">
                    <Icon name={t.icon} size={14} className="flex-shrink-0" /> {t.title}
                  </p>
                  <p className="text-[11px] text-gray-600 mt-1 leading-relaxed">{t.body}</p>
                </div>
              ))}
            </div>
          </div>
    </Modal>
  );
}

export default function ChatBotManager({ onConfigSaved, onGoChannels }: { onConfigSaved?: () => void; onGoChannels?: (ch: ChannelKey) => void }) {
  const { appAlert } = useAppDialog();
  const toast = useToast();
  const [config, setConfig] = useState<BotConfig>(DEFAULT_CONFIG);
  const [loading, setLoading] = useState(true);
  const [saving, setSaving] = useState(false);
  const [dirty, setDirty] = useState(false);
  const [showGuide, setShowGuide] = useState(false);

  // 키워드/FAQ/금지어 입력 드래프트
  const [kwDraft, setKwDraft] = useState({ keyword: "", response: "" });
  const [faqDraft, setFaqDraft] = useState({ question: "", answer: "" });
  const [banDraft, setBanDraft] = useState("");

  // 봇 활동 로그
  const [logs, setLogs] = useState<BotLog[]>([]);
  const [logsLoading, setLogsLoading] = useState(false);

  // YouTube 채널 연결 상태 (연결·해제는 채널 연동 탭에서)
  const [ytStatus, setYtStatus] = useState<YoutubeStatus | null>(null);
  // Facebook 페이지 연결 상태 + 챗봇 메시지 Facebook 보내기 (저장 버튼을 누를 때 함께 저장)
  const [fbStatus, setFbStatus] = useState<FbBotStatus | null>(null);
  const [fbBotSend, setFbBotSend] = useState(false);

  // DB 스키마 미반영(prisma db push 전) 등 서버 측 경고
  const [dbWarning, setDbWarning] = useState<string | null>(null);

  const fetchYtStatus = useCallback(() => {
    roomFetch("/api/auth/youtube/status")
      .then(r => r.json())
      .then(d => setYtStatus({ connected: Boolean(d?.connected), channelTitle: d?.channelTitle ?? null, envReady: Boolean(d?.envReady) }))
      .catch(() => setYtStatus({ connected: false, channelTitle: null, envReady: false }));
  }, []);
  useEffect(() => { fetchYtStatus(); }, [fetchYtStatus]);

  const fetchFbStatus = useCallback(() => {
    roomFetch("/api/seller/facebook")
      .then(async r => ({ ok: r.ok, d: await r.json().catch(() => null) }))
      .then(({ ok, d }) => {
        const st: FbBotStatus = {
          ready: Boolean(ok && d?.tableReady),
          connected: Boolean(ok && d?.connected),
          pageName: d?.pageName ?? null,
          botSend: Boolean(ok && d?.connected && d?.botSend),
        };
        setFbStatus(st);
        setFbBotSend(st.botSend);
      })
      .catch(() => { setFbStatus({ ready: false, connected: false, pageName: null, botSend: false }); setFbBotSend(false); });
  }, []);
  useEffect(() => { fetchFbStatus(); }, [fetchFbStatus]);

  const patch = (p: Partial<BotConfig>) => { setConfig(prev => ({ ...prev, ...p })); setDirty(true); };

  const [loadFailed, setLoadFailed] = useState(false);
  const loadConfig = useCallback(async () => {
    setLoading(true);
    try {
      const res = await roomFetch("/api/seller/chatbot", { cache: "no-store" });
      const data = await res.json();
      if (!res.ok || !data?.config) throw new Error();
      setConfig({ ...DEFAULT_CONFIG, ...data.config });
      setDbWarning(data.warning || null);
      setLoadFailed(false);
    } catch { setLoadFailed(true); }
    finally { setLoading(false); }
  }, []);
  useEffect(() => { void loadConfig(); }, [loadConfig]);

  const fetchLogs = useCallback(() => {
    setLogsLoading(true);
    roomFetch("/api/seller/chatbot?mode=logs")
      .then(r => r.json())
      .then(d => setLogs(d?.logs || []))
      .catch(() => {})
      .finally(() => setLogsLoading(false));
  }, []);
  useEffect(() => { fetchLogs(); }, [fetchLogs]);

  const save = async () => {
    if (saving) return;
    setSaving(true);
    try {
      const res = await roomFetch("/api/seller/chatbot", {
        method: "PUT",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify(config),
      });
      const data = await res.json().catch(() => ({}));
      if (res.ok) {
        if (data?.warning) {
          // DB 미반영 폴백 저장: API 키는 저장되지 않았으므로 입력값을 유지하고 재저장 가능 상태로 둔다
          if (data?.config) setConfig(prev => ({ ...DEFAULT_CONFIG, ...data.config, youtubeApiKey: prev.youtubeApiKey }));
          setDbWarning(data.warning);
          appAlert({ message: data.warning, type: "warning" });
        } else {
          if (data?.config) setConfig({ ...DEFAULT_CONFIG, ...data.config });
          setDbWarning(null);
          // 챗봇 메시지 Facebook 보내기 — 바뀌었을 때만 Facebook 설정에 저장
          let fbOk = true;
          if (fbStatus && fbBotSend !== fbStatus.botSend) {
            const want = fbBotSend && fbStatus.connected;
            const fr = await roomFetch("/api/seller/facebook", {
              method: "POST",
              headers: { "Content-Type": "application/json" },
              body: JSON.stringify({ action: "settings", botSend: want }),
            }).catch(() => null);
            const fd = fr ? await fr.json().catch(() => ({})) : {};
            if (fr?.ok) {
              setFbStatus(prev => (prev ? { ...prev, botSend: want } : prev));
              setFbBotSend(want);
            } else {
              fbOk = false;
              appAlert({ message: fd?.error || "Facebook 보내기 설정을 저장하지 못했어요. 채널 연동 탭에서 페이지 연결을 확인해 주세요.", type: "warning" });
              fetchFbStatus();
            }
          }
          if (fbOk) {
            setDirty(false);
            toast.success("저장되었습니다");
          }
        }
        onConfigSaved?.();
      } else {
        appAlert({ message: data?.error || "저장에 실패했습니다.", type: "warning" });
      }
    } catch {
      appAlert({ message: "저장 중 오류가 발생했습니다.", type: "warning" });
    } finally {
      setSaving(false);
    }
  };

  if (loadFailed && !loading) return (
    <p role="alert" className="p-4 text-sm text-red-700">
      AI 봇 설정을 불러오지 못했어요. <button type="button" className="underline" onClick={loadConfig}>다시 시도</button>
    </p>
  );
  if (loading) {
    return <LoadingState card label="AI 봇 설정을 불러오는 중..." />;
  }

  return (
    <div className="space-y-4">
      {/* ── 마스터 토글 카드 ── */}
      <div className="rounded-2xl border-2 border-brand-200 bg-brand-50 p-5">
        <div className="flex items-center justify-between gap-4">
          <div className="flex items-center gap-3 min-w-0">
            <div className="w-12 h-12 rounded-2xl bg-white border-2 border-brand-300 flex items-center justify-center flex-shrink-0 shadow-sm">
              <Icon name="Bot" size={28} />
            </div>
            <div className="min-w-0">
              <p className="text-[15px] font-bold text-brand-900 flex items-center gap-1.5">
                AI셀러봇
              </p>
              <p className="text-[11px] text-brand-700/80 mt-0.5">
                {config.enabled ? "봇이 활성화되어 있어요. 라이브 진행 중 자동으로 동작합니다." : "봇이 꺼져 있어요. 켜면 라이브 채팅을 자동으로 관리해 드려요."}
              </p>
            </div>
          </div>
          <SwitchToggle on={config.enabled} onToggle={() => patch({ enabled: !config.enabled })} label="AI셀러봇 사용" />
        </div>
        <div className="mt-3 flex items-start gap-2 rounded-xl bg-white/70 border border-brand-200 px-3 py-2.5">
          <Icon name="Info" size={13} className="text-brand-500 flex-shrink-0 mt-0.5" />
          <p className="text-[11px] text-brand-800 leading-relaxed">
            우리 채팅과 YouTube 채팅·Facebook 댓글을 함께 읽고 자동으로 답해요. 라이브 진행 중 <b>이 라이브 관리 페이지가 열려 있는 동안</b> 약 20초 간격으로 동작해요.
            유튜브·페이스북 계정 연결은 <b>채널 연동</b> 탭에서 해요.
          </p>
        </div>
        <Button variant="secondary" fullWidth className="mt-3" onClick={() => setShowGuide(true)} icon={<Icon name="Help_icon" size={15} />}>
          사용법 보기
        </Button>
      </div>

      {/* ── 사용법 가이드 모달 ── */}
      {showGuide && <BotGuideModal onClose={() => setShowGuide(false)} />}

      {/* 서버 경고 (DB 미반영 등) — YouTube 채팅 읽기 안내는 채널 연동 탭으로 옮김 */}
      {dbWarning && (
        <div className="flex items-start gap-2 p-3 bg-red-50 border border-red-100 rounded-xl">
          <Icon name="Info" size={13} className="text-red-400 flex-shrink-0 mt-0.5" />
          <p className="text-[11px] text-red-500 leading-relaxed">{dbWarning}</p>
        </div>
      )}

      {/* ── 봇 메시지 보내기 (YouTube · Facebook) — 계정 연결은 채널 연동 탭에서만 ── */}
      <div className="bg-white rounded-xl border border-gray-100 p-4 space-y-3" data-testid="bot-send-card">
        <div>
          <p className="text-[13px] font-bold text-gray-900 flex items-center gap-1.5">
            <Icon name="SnsComment_icon" size={15} /> 봇 메시지 보내기
          </p>
          <p className="text-[11px] text-gray-500 mt-1 leading-relaxed">
            켜면 봇 메시지가 앱 채팅과 함께 YouTube 채팅·Facebook 댓글에도 올라가요. 방송 링크가 YouTube면 YouTube로, Facebook이면 Facebook으로 보내요.
          </p>
        </div>

        {/* YouTube */}
        <div className={`flex flex-wrap items-center gap-3 p-3 rounded-xl border ${ytStatus?.connected ? "bg-brand-50/50 border-brand-100" : "bg-gray-50 border-gray-100"}`} data-testid="bot-send-youtube">
          <Icon name="YouTube_icon" size={18} className="flex-shrink-0" />
          <div className={`min-w-0 flex-1 ${ytStatus && !ytStatus.connected && onGoChannels ? "basis-[calc(100%-2.5rem)] sm:basis-0" : ""}`}>
            <p className={`text-[12px] font-bold ${ytStatus?.connected ? "text-gray-800" : "text-gray-500"}`}>봇 메시지 YouTube로 보내기</p>
            <p className="text-[10.5px] text-gray-400 mt-0.5 break-all">
              {!ytStatus ? "연결 상태를 확인하는 중..." : ytStatus.connected ? `${ytStatus.channelTitle || "내 YouTube 채널"} 이름으로 올라가요.` : "YouTube 채널을 연결하면 켤 수 있어요."}
            </p>
          </div>
          {ytStatus?.connected ? (
            <SwitchToggle small on={config.youtubeSendEnabled} onToggle={() => patch({ youtubeSendEnabled: !config.youtubeSendEnabled })} label="봇 메시지 YouTube로 보내기" />
          ) : ytStatus && onGoChannels ? (
            <Button variant="secondary" size="sm" onClick={() => onGoChannels("youtube")} className="flex-shrink-0 ml-[30px] sm:ml-0" data-testid="bot-go-youtube">채널 연동에서 연결</Button>
          ) : (
            <SwitchToggle small on={false} onToggle={() => {}} disabled label="봇 메시지 YouTube로 보내기 (채널 연결 필요)" />
          )}
        </div>

        {/* Facebook */}
        <div className={`flex flex-wrap items-center gap-3 p-3 rounded-xl border ${fbStatus?.connected ? "bg-brand-50/50 border-brand-100" : "bg-gray-50 border-gray-100"}`} data-testid="bot-send-facebook">
          <span className="w-[18px] h-[18px] rounded-full bg-[#1877F2] text-white text-[11px] font-black flex items-center justify-center flex-shrink-0">f</span>
          <div className={`min-w-0 flex-1 ${fbStatus?.ready && !fbStatus.connected && onGoChannels ? "basis-[calc(100%-2.5rem)] sm:basis-0" : ""}`}>
            <p className={`text-[12px] font-bold ${fbStatus?.connected ? "text-gray-800" : "text-gray-500"}`}>봇 메시지 Facebook 댓글로 보내기</p>
            <p className="text-[10.5px] text-gray-400 mt-0.5 break-all">
              {!fbStatus ? "연결 상태를 확인하는 중..." : fbStatus.connected ? `${fbStatus.pageName || "내 Facebook 페이지"} 이름으로 올라가요.` : fbStatus.ready ? "Facebook 페이지를 연결하면 켤 수 있어요." : "Facebook 연동을 준비하고 있어요."}
            </p>
          </div>
          {fbStatus?.connected ? (
            <SwitchToggle small on={fbBotSend} onToggle={() => { setFbBotSend(v => !v); setDirty(true); }} label="봇 메시지 Facebook 댓글로 보내기" />
          ) : fbStatus?.ready && onGoChannels ? (
            <Button variant="secondary" size="sm" onClick={() => onGoChannels("facebook")} className="flex-shrink-0 ml-[30px] sm:ml-0" data-testid="bot-go-facebook">채널 연동에서 연결</Button>
          ) : (
            <SwitchToggle small on={false} onToggle={() => {}} disabled label="봇 메시지 Facebook 댓글로 보내기 (페이지 연결 필요)" />
          )}
        </div>
      </div>

      {/* ── 기능별 설정 ── */}
      <div className="grid grid-cols-1 gap-3">
        {/* 1. 자동 인사 */}
        <FeatureCard
          num={1}
          icon="ChatJoin_icon"
          title="자동 인사 메시지"
          desc="시청자의 첫 채팅을 감지하면 자동으로 환영 인사를 보내요."
          on={config.greetingEnabled}
          onToggle={() => patch({ greetingEnabled: !config.greetingEnabled })}
        >
          <input
            type="text"
            className="input-field text-sm"
            placeholder="환영합니다! 즐거운 라이브 되세요 ✨ (비워두면 기본 문구)"
            value={config.greetingMessage}
            onChange={e => patch({ greetingMessage: e.target.value })}
          />
        </FeatureCard>

        {/* 2. 키워드 자동 응답 */}
        <FeatureCard
          num={2}
          icon="SnsComment_icon"
          title="키워드 자동 응답"
          desc="채팅에 키워드가 감지되면 등록한 답변을 자동 발송해요. (예: 배송 → 배송 안내)"
          on={config.keywordEnabled}
          onToggle={() => patch({ keywordEnabled: !config.keywordEnabled })}
        >
          {config.keywords.length > 0 && (
            <div className="space-y-1.5">
              {config.keywords.map((k, idx) => (
                <div key={idx} className="flex items-center gap-2 bg-white rounded-lg border border-brand-100 p-2">
                  <span className="text-[11px] font-bold text-brand-700 bg-brand-100 px-2 py-1 rounded-lg flex-shrink-0 max-w-[110px] truncate">{k.keyword}</span>
                  <Icon name="ArrowRight" size={11} className="text-gray-300 flex-shrink-0" />
                  <input
                    type="text"
                    className="flex-1 text-[12px] text-gray-700 bg-transparent focus:outline-none min-w-0"
                    value={k.response}
                    onChange={e => {
                      const next = [...config.keywords];
                      next[idx] = { ...next[idx], response: e.target.value };
                      patch({ keywords: next });
                    }}
                  />
                  <button type="button" aria-label={`키워드 ${k.keyword} 삭제`} onClick={() => patch({ keywords: config.keywords.filter((_, i) => i !== idx) })} className="p-1.5 text-red-400 hover:text-red-600 rounded-lg flex-shrink-0">
                    <X size={13} />
                  </button>
                </div>
              ))}
            </div>
          )}
          <div className="flex gap-2">
            <input
              type="text"
              className="input-field w-28 flex-shrink-0"
              placeholder="키워드"
              value={kwDraft.keyword}
              onChange={e => setKwDraft(d => ({ ...d, keyword: e.target.value }))}
            />
            <input
              type="text"
              className="input-field flex-1 min-w-0"
              placeholder="자동 응답 내용"
              value={kwDraft.response}
              onChange={e => setKwDraft(d => ({ ...d, response: e.target.value }))}
            />
            <Button
              onClick={() => {
                if (!kwDraft.keyword.trim() || !kwDraft.response.trim()) return;
                patch({ keywords: [...config.keywords, { keyword: kwDraft.keyword.trim(), response: kwDraft.response.trim() }] });
                setKwDraft({ keyword: "", response: "" });
              }}
              disabled={!kwDraft.keyword.trim() || !kwDraft.response.trim()}
              icon={<Plus size={14} />}
              className="flex-shrink-0 h-[42px]"
            >
              추가
            </Button>
          </div>
        </FeatureCard>

        {/* 3. 상품 정보 자동 안내 */}
        <FeatureCard
          num={3}
          icon="ProductDetail_icon"
          title="상품 정보 자동 안내"
          desc="“3번 상품 뭐예요?”, “가격 얼마예요?”, “재고 있어요?” 같은 질문에 라이브 상품 정보를 자동으로 안내해요."
          on={config.productInfoEnabled}
          onToggle={() => patch({ productInfoEnabled: !config.productInfoEnabled })}
        />

        {/* 4. 스팸/욕설 필터 */}
        <FeatureCard
          num={4}
          icon="ChatBlock_icon"
          title="스팸/욕설 감지 및 필터링"
          desc="금지어가 포함된 앱 채팅을 자동 숨김 처리하고 경고 메시지를 발송해요. 방송실 [채팅 관리]의 금칙어와 같은 목록이에요."
          on={config.spamFilterEnabled}
          onToggle={() => patch({ spamFilterEnabled: !config.spamFilterEnabled })}
        >
          {config.bannedWords.length > 0 && (
            <div className="flex flex-wrap gap-1.5">
              {config.bannedWords.map((w, idx) => (
                <span key={idx} className="inline-flex items-center gap-1 text-[11px] font-medium text-red-600 bg-red-50 border border-red-100 px-2 py-1 rounded-lg">
                  {w}
                  <button type="button" aria-label={`금지어 ${w} 삭제`} onClick={() => patch({ bannedWords: config.bannedWords.filter((_, i) => i !== idx) })} className="text-red-300 hover:text-red-500">
                    <X size={11} />
                  </button>
                </span>
              ))}
            </div>
          )}
          <div className="flex gap-2">
            <input
              type="text"
              className="input-field flex-1 min-w-0"
              placeholder="금지어 입력 (예: 광고, 도배 문구 등)"
              value={banDraft}
              onChange={e => setBanDraft(e.target.value)}
              onKeyDown={e => {
                if (e.key === "Enter" && banDraft.trim()) {
                  e.preventDefault();
                  if (!config.bannedWords.includes(banDraft.trim())) patch({ bannedWords: [...config.bannedWords, banDraft.trim()] });
                  setBanDraft("");
                }
              }}
            />
            <Button
              onClick={() => {
                if (!banDraft.trim()) return;
                if (!config.bannedWords.includes(banDraft.trim())) patch({ bannedWords: [...config.bannedWords, banDraft.trim()] });
                setBanDraft("");
              }}
              disabled={!banDraft.trim()}
              icon={<Plus size={14} />}
              className="flex-shrink-0 h-[42px]"
            >
              추가
            </Button>
          </div>
        </FeatureCard>

        {/* 5. FAQ 자동 응답 */}
        <FeatureCard
          num={5}
          icon="ProductQA_icon"
          title="FAQ 자동 응답"
          desc="자주 묻는 질문을 등록하면 질문 문구가 감지될 때 답변을 자동 발송해요."
          on={config.faqEnabled}
          onToggle={() => patch({ faqEnabled: !config.faqEnabled })}
        >
          {config.faqs.length > 0 && (
            <div className="space-y-1.5">
              {config.faqs.map((f, idx) => (
                <div key={idx} className="bg-white rounded-lg border border-brand-100 p-2.5">
                  <div className="flex items-center gap-2">
                    <span className="text-[10px] font-bold text-brand-600 flex-shrink-0">Q</span>
                    <p className="flex-1 text-[12px] font-medium text-gray-800 truncate min-w-0">{f.question}</p>
                    <button type="button" aria-label="FAQ 삭제" onClick={() => patch({ faqs: config.faqs.filter((_, i) => i !== idx) })} className="p-1.5 text-red-400 hover:text-red-600 rounded-lg flex-shrink-0">
                      <X size={13} />
                    </button>
                  </div>
                  <div className="flex items-start gap-2 mt-1">
                    <span className="text-[10px] font-bold text-gray-400 flex-shrink-0">A</span>
                    <input
                      type="text"
                      className="flex-1 text-[12px] text-gray-600 bg-transparent focus:outline-none min-w-0"
                      value={f.answer}
                      onChange={e => {
                        const next = [...config.faqs];
                        next[idx] = { ...next[idx], answer: e.target.value };
                        patch({ faqs: next });
                      }}
                    />
                  </div>
                </div>
              ))}
            </div>
          )}
          <div className="space-y-1.5">
            <input
              type="text"
              className="input-field"
              placeholder="질문 문구 (예: 배송 언제)"
              value={faqDraft.question}
              onChange={e => setFaqDraft(d => ({ ...d, question: e.target.value }))}
            />
            <div className="flex gap-2">
              <input
                type="text"
                className="input-field flex-1 min-w-0"
                placeholder="자동 답변 (예: 결제 후 3~5일 이내 출고됩니다)"
                value={faqDraft.answer}
                onChange={e => setFaqDraft(d => ({ ...d, answer: e.target.value }))}
              />
              <Button
                onClick={() => {
                  if (!faqDraft.question.trim() || !faqDraft.answer.trim()) return;
                  patch({ faqs: [...config.faqs, { question: faqDraft.question.trim(), answer: faqDraft.answer.trim() }] });
                  setFaqDraft({ question: "", answer: "" });
                }}
                disabled={!faqDraft.question.trim() || !faqDraft.answer.trim()}
                icon={<Plus size={14} />}
                className="flex-shrink-0 h-[42px]"
              >
                추가
              </Button>
            </div>
          </div>
        </FeatureCard>

        {/* 6. 구매 유도 메시지 */}
        <FeatureCard
          num={6}
          icon="BuyNow_icon"
          title="구매 유도 메시지"
          desc="설정한 주기마다 구매 유도 메시지를 자동 발송해요."
          on={config.purchaseNudgeEnabled}
          onToggle={() => patch({ purchaseNudgeEnabled: !config.purchaseNudgeEnabled })}
        >
          <input
            type="text"
            className="input-field text-sm"
            placeholder="지금 구매하시면 라이브 특가 적용! (비워두면 기본 문구)"
            value={config.purchaseNudgeMessage}
            onChange={e => patch({ purchaseNudgeMessage: e.target.value })}
          />
          <div className="flex items-center gap-2">
            <span className="text-[11px] text-gray-500">발송 주기</span>
            <input
              type="number"
              min={1}
              max={120}
              className="input-field w-20 px-3"
              value={config.purchaseNudgeInterval}
              onChange={e => patch({ purchaseNudgeInterval: Math.max(1, Math.min(120, parseInt(e.target.value) || 1)) })}
            />
            <span className="text-[11px] text-gray-500">분마다</span>
          </div>
        </FeatureCard>

        {/* 7. 라이브 통계 봇 */}
        <FeatureCard
          num={7}
          icon="StreamStats_icon"
          title="라이브 통계 공지"
          desc="현재 시청자 수와 좋아요 수를 주기적으로 자동 공지해요."
          on={config.statsEnabled}
          onToggle={() => patch({ statsEnabled: !config.statsEnabled })}
        >
          <div className="flex items-center gap-2">
            <span className="text-[11px] text-gray-500">공지 주기</span>
            <input
              type="number"
              min={1}
              max={120}
              className="input-field w-20 px-3"
              value={config.statsInterval}
              onChange={e => patch({ statsInterval: Math.max(1, Math.min(120, parseInt(e.target.value) || 1)) })}
            />
            <span className="text-[11px] text-gray-500">분마다</span>
          </div>
        </FeatureCard>

        {/* 8. 쿠폰 코드 자동 공지 */}
        <FeatureCard
          num={8}
          icon="Coupon_icon"
          title="쿠폰 코드 자동 공지"
          desc="라이브에 발급된 쿠폰 코드를 주기적으로 자동 공지해요. (쿠폰이 있는 라이브에서만 동작)"
          on={config.couponEnabled}
          onToggle={() => patch({ couponEnabled: !config.couponEnabled })}
        >
          <div className="flex items-center gap-2">
            <span className="text-[11px] text-gray-500">공지 주기</span>
            <input
              type="number"
              min={1}
              max={120}
              className="input-field w-20 px-3"
              value={config.couponInterval}
              onChange={e => patch({ couponInterval: Math.max(1, Math.min(120, parseInt(e.target.value) || 1)) })}
            />
            <span className="text-[11px] text-gray-500">분마다</span>
          </div>
        </FeatureCard>
      </div>

      {/* ── 저장 버튼 ──
          바뀐 내용이 있을 때만 화면 아래에 붙는다(sticky). 반투명 버튼이 아래 내용(버튼·토글) 위에
          겹쳐 보이던 문제 → 불투명 흰 바탕 띠 안에 버튼을 두고, 아이폰 홈 바(safe-area) 만큼 띄운다.
          바뀐 내용이 없으면 일반 위치에 비활성 버튼으로 둔다(다른 내용을 가리지 않음). */}
      <div
        className={dirty ? "sticky bottom-0 z-20 -mx-4 sm:mx-0 px-4 sm:px-3 pt-3 bg-white border-t border-gray-100 sm:border sm:rounded-xl shadow-[0_-6px_16px_rgba(0,0,0,0.06)]" : ""}
        style={dirty ? { paddingBottom: "max(0.75rem, env(safe-area-inset-bottom))" } : undefined}
      >
        <Button size="lg" fullWidth onClick={save} loading={saving} disabled={!dirty} icon={<Icon name="Check" size={15} />}>
          {dirty ? "AI 봇 설정 저장" : "변경 사항 없음"}
        </Button>
      </div>

      {/* ── 봇 활동 로그 ── */}
      <div className="bg-white rounded-xl border border-gray-100 p-4">
        <div className="flex items-center justify-between mb-3">
          <p className="text-[13px] font-bold text-gray-900 flex items-center gap-1.5">
            <Icon name="LiveChat_icon" size={15} /> 봇 활동 로그 <span className="text-[11px] font-medium text-gray-400">(최근 발송 {logs.length}건)</span>
          </p>
          <Button variant="ghost" size="sm" onClick={fetchLogs} disabled={logsLoading} icon={<RefreshCw size={12} className={logsLoading ? "animate-spin" : ""} />}>
            새로고침
          </Button>
        </div>
        {logs.length === 0 ? (
          <EmptyState
            card={false}
            compact
            icon={<Bot size={24} />}
            title="아직 봇이 발송한 메시지가 없어요"
            description="봇을 켜고 라이브를 시작하면 활동 내역이 여기에 표시돼요."
          />
        ) : (
          <div className="space-y-1.5 max-h-72 overflow-y-auto">
            {logs.map(log => (
              <div key={log.id} className="flex items-start gap-2.5 p-2.5 bg-brand-50/50 border border-brand-100/70 rounded-xl">
                <Icon name="Bot" size={16} className="flex-shrink-0" />
                <div className="flex-1 min-w-0">
                  <p className="text-[12px] text-gray-700 leading-relaxed break-all">{log.message}</p>
                  <p className="text-[10px] text-gray-400 mt-0.5">
                    {log.liveTitle} · {fmtDateTime(log.createdAt)}
                  </p>
                </div>
              </div>
            ))}
          </div>
        )}
      </div>
    </div>
  );
}
