"use client";

// 라이브 커머스 › 채널 연동 (2026-11-30)
// YouTube · Facebook 탭으로 나눠 계정 연결과 채팅 주고받기 설정을 한곳에서 한다.
// 방송을 만들 때는 링크 칸 하나에 YouTube 또는 Facebook 방송 링크를 넣으면, 링크에 맞는 쪽 채팅이 자동으로 연결된다.

import { useRoomLinks } from "@/components/live/useHostRoom";
import { roomFetch } from "@/lib/live/roomClient";
import { useCallback, useEffect, useState } from "react";
import { Loader2, Copy, ExternalLink, ChevronDown, ChevronUp, Check, Link2 } from "lucide-react";
import { Icon } from "@/components/shared/Icon";
import IntegrationNotice from "@/components/shared/IntegrationNotice";
import { Switch } from "@/components/ui/Switch";
import { buttonClass } from "@/components/ui/Button";
import { useToast } from "@/components/ui/Toast";
import { useAppDialog } from "@/components/shared/AppDialog";
import { copyText } from "@/lib/clipboard";

type ChannelKey = "youtube" | "facebook";

type YtStatus = { connected: boolean; channelTitle: string | null; envReady: boolean };
type FbStatus = {
  tableReady: boolean;
  serviceReady: boolean;
  mode: "SERVICE" | "OWN";
  ownAppId: string;
  ownSecretSet: boolean;
  appReady: boolean;
  connected: boolean;
  pageId: string | null;
  pageName: string | null;
  needsPick: boolean;
  maskName: boolean;
  botSend: boolean;
  connectedAt: string | null;
  callbackUrl: string;
  siteUrl: string;
  pages?: { id: string; name: string }[];
};

const FB_BLUE = "#1877F2";
const YT_RED = "#FF0000";
/** 우리 채팅이 YouTube 채팅에 올라가는 모양 (서비스 이름이 앞에 붙는다) */
const FORWARD_EXAMPLE = "[K 라이브 박스] 홍길동: 내용";

/** Facebook 서비스 앱이 아직 준비 전(DB 표·키 없음)일 때 — K 라이브 박스는 오픈 때와 같은 화면을 보여 주고, 버튼을 누르면 안내만 띄운다 (2026-11-30) */
const FB_SOON_SUFFIX = "";
const FB_SOON_MESSAGE = "Facebook 페이지 연결을 곧 열어요. 준비되면 이 버튼으로 바로 연결할 수 있어요.\n지금도 Facebook 공개 방송 링크를 넣으면 방송 화면은 나와요.";

const FB_RESULT: Record<string, { ok: boolean; text: string }> = {
  connected: { ok: true, text: "Facebook 페이지가 연결됐어요." },
  pick: { ok: true, text: "관리하는 페이지가 여러 개예요. 연결할 페이지를 골라 주세요." },
  no_page: { ok: false, text: "관리하는 Facebook 페이지를 찾지 못했어요. 페이지 관리자 계정으로 다시 연결해 주세요." },
  cancelled: { ok: false, text: "Facebook 연결을 취소했어요." },
  env_missing: { ok: false, text: "서비스 앱 연결은 아직 준비 중이에요. '내 Meta 앱으로 연결'을 이용해 주세요." },
  own_missing: { ok: false, text: "먼저 내 Meta 앱의 앱 ID와 비밀 키를 저장해 주세요." },
  db_not_ready: { ok: false, text: "Facebook 연동을 준비하고 있어요. 잠시 후 다시 시도해 주세요." },
  not_allowed: { ok: false, text: "셀러 승인 후 이용할 수 있어요." },
  error: { ok: false, text: "Facebook 연결 중 문제가 생겼어요. 잠시 후 다시 시도해 주세요." },
};

export default function ChannelLinkPanel({ initialChannel = "youtube", fbResult, onGoBot }: { initialChannel?: ChannelKey; fbResult?: string | null; onGoBot?: () => void }) {
  const [channel, setChannel] = useState<ChannelKey>(initialChannel);
  useEffect(() => setChannel(initialChannel), [initialChannel]);

  return (
    <div className="space-y-4" data-testid="channel-link-panel">
      <div className="rounded-2xl border border-gray-100 bg-white p-4">
        <p className="text-sm font-bold text-gray-900">채널 연동</p>
        <p className="mt-1 text-[12px] leading-relaxed text-gray-500">
          방송을 만들 때 <b className="text-gray-700">YouTube 또는 Facebook 방송 링크</b>를 넣으면, 링크에 맞는 쪽 채팅이 자동으로 연결돼요. 여기서는 계정 연결과 채팅 주고받기 방법을 정해요.
        </p>
        <div className="mt-3 grid grid-cols-2 gap-2" role="tablist" aria-label="채널 선택">
          {([
            { key: "youtube" as const, label: "YouTube", color: YT_RED, icon: <Icon name="YouTube_icon" size={16} /> },
            { key: "facebook" as const, label: "Facebook", color: FB_BLUE, icon: <span className="flex h-4 w-4 items-center justify-center rounded-[4px] text-[11px] font-black leading-none text-white" style={{ backgroundColor: FB_BLUE }}>f</span> },
          ]).map((t) => {
            const on = channel === t.key;
            return (
              <button
                key={t.key}
                type="button"
                role="tab"
                aria-selected={on}
                onClick={() => setChannel(t.key)}
                data-testid={`channel-tab-${t.key}`}
                className={`flex items-center justify-center gap-2 rounded-xl border-2 px-3 py-2.5 text-sm font-bold transition-colors ${on ? "" : "border-gray-100 bg-gray-50 text-gray-500 hover:border-gray-200"}`}
                style={on ? { borderColor: t.color, backgroundColor: `${t.color}0d`, color: "#111827" } : undefined}
              >
                {t.icon}
                {t.label}
              </button>
            );
          })}
        </div>
      </div>
      {channel === "youtube" ? <YoutubeSection onGoBot={onGoBot} /> : <FacebookSection fbResult={fbResult} onGoBot={onGoBot} />}
    </div>
  );
}

function Steps({ items }: { items: React.ReactNode[] }) {
  return (
    <ol className="space-y-1.5">
      {items.map((t, i) => (
        <li key={i} className="flex gap-2 text-[12px] leading-relaxed text-gray-600">
          <span className="mt-[1px] flex h-[18px] w-[18px] flex-shrink-0 items-center justify-center rounded-full bg-gray-100 text-[10px] font-bold text-gray-600">{i + 1}</span>
          <span className="min-w-0">{t}</span>
        </li>
      ))}
    </ol>
  );
}

/* ───────────── 두 탭이 함께 쓰는 모양 ─────────────
   YouTube · Facebook 탭은 같은 순서·같은 모양으로 보인다.
   ① 계정 연결  ② 채팅 주고받기  ③ 이렇게 연결돼요 */
function PlatformMark({ channel }: { channel: ChannelKey }) {
  return channel === "youtube" ? (
    <Icon name="YouTube_icon" size={16} />
  ) : (
    <span className="flex h-4 w-4 items-center justify-center rounded-[4px] text-[11px] font-black leading-none text-white" style={{ backgroundColor: FB_BLUE }}>f</span>
  );
}

function Card({ title, step, children, testId }: { title: React.ReactNode; step: number; children: React.ReactNode; testId?: string }) {
  return (
    <div className="rounded-2xl border border-gray-100 bg-white p-4" data-testid={testId}>
      <p className="flex items-center gap-2 text-sm font-bold text-gray-900">
        <span className="flex h-5 w-5 flex-shrink-0 items-center justify-center rounded-full bg-gray-900 text-[11px] font-bold text-white">{step}</span>
        {title}
      </p>
      <div className="mt-3">{children}</div>
    </div>
  );
}

/** 연결됨 상태 — 두 탭 같은 초록 상자 */
function ConnectedBox({ name, sub, actions, testId }: { name: string; sub: React.ReactNode; actions: React.ReactNode; testId?: string }) {
  return (
    <div className="flex flex-wrap items-center gap-3 rounded-xl border border-green-100 bg-green-50 p-3" data-testid={testId}>
      <span className="flex h-8 w-8 flex-shrink-0 items-center justify-center rounded-full bg-white text-green-600"><Check size={16} /></span>
      <div className="min-w-0 flex-1 basis-[calc(100%-3.5rem)] sm:basis-0">
        <p className="break-all text-[13px] font-bold text-green-800">{name} 연결됨</p>
        <p className="text-[11px] text-green-700/80">{sub}</p>
      </div>
      <div className="ml-11 flex gap-2 sm:ml-0">{actions}</div>
    </div>
  );
}

/** 연결 전 상태 — 두 탭 같은 회색 상자 */
function IdleBox({ text, action }: { text: React.ReactNode; action: React.ReactNode }) {
  return (
    <div className="flex flex-wrap items-center gap-3 rounded-xl border border-gray-100 bg-gray-50 p-3">
      <span className="flex h-8 w-8 flex-shrink-0 items-center justify-center rounded-full bg-white text-gray-400"><Link2 size={15} /></span>
      <p className="min-w-0 flex-1 basis-[calc(100%-3.5rem)] text-[12px] leading-relaxed text-gray-600 sm:basis-0">{text}</p>
      <div className="ml-11 sm:ml-0">{action}</div>
    </div>
  );
}

/** 채팅 주고받기 한 줄 — 왼쪽 설명, 오른쪽 상태·스위치·버튼 */
function ChatRow({ title, desc, right, dim, testId }: { title: string; desc: React.ReactNode; right: React.ReactNode; dim?: boolean; testId?: string }) {
  return (
    <div className="flex flex-wrap items-center gap-x-3 gap-y-2 py-3 first:pt-0 last:pb-0" data-testid={testId}>
      <div className="min-w-0 flex-1 basis-[calc(100%-6rem)] sm:basis-0">
        <p className={`text-[13px] font-semibold ${dim ? "text-gray-400" : "text-gray-800"}`}>{title}</p>
        <p className="mt-0.5 text-[11px] leading-relaxed text-gray-500">{desc}</p>
      </div>
      <div className="flex-shrink-0">{right}</div>
    </div>
  );
}

function StateChip({ on, onText, offText }: { on: boolean; onText: string; offText: string }) {
  return (
    <span className={`inline-flex items-center gap-1 rounded-full px-2 py-1 text-[11px] font-bold ${on ? "bg-green-50 text-green-700" : "bg-gray-100 text-gray-500"}`}>
      {on ? <Check size={11} /> : null}
      {on ? onText : offText}
    </span>
  );
}

/* ───────────── YouTube ───────────── */
function YoutubeSection({ onGoBot }: { onGoBot?: () => void }) {
  const links = useRoomLinks();
  const toast = useToast();
  const { appConfirm } = useAppDialog();
  const [st, setSt] = useState<YtStatus | null>(null);
  const [busy, setBusy] = useState(false);
  const load = useCallback(() => {
    roomFetch("/api/auth/youtube/status")
      .then((r) => r.json())
      .then((d) => setSt({ connected: !!d?.connected, channelTitle: d?.channelTitle ?? null, envReady: d?.envReady !== false }))
      .catch(() => setSt({ connected: false, channelTitle: null, envReady: false }));
  }, []);
  useEffect(load, [load]);

  const disconnect = async () => {
    const ok = await appConfirm({ message: "YouTube 채널 연결을 끊을까요?\n끊으면 우리 채팅을 YouTube로 보내기와 챗봇 YouTube 보내기가 꺼져요. (방송 화면과 YouTube 채팅 보기는 그대로예요)", confirmText: "연결 끊기" });
    if (!ok) return;
    setBusy(true);
    try {
      await roomFetch("/api/auth/youtube/status", { method: "DELETE" });
      toast.success("YouTube 채널 연결을 끊었어요.");
      load();
    } finally {
      setBusy(false);
    }
  };

  if (!st) {
    return (
      <div className="rounded-2xl border border-gray-100 bg-white py-10 text-center text-gray-400">
        <Loader2 size={18} className="mx-auto animate-spin" />
      </div>
    );
  }

  return (
    <div className="space-y-4" data-testid="channel-youtube">
      <Card step={1} title={<><PlatformMark channel="youtube" /> YouTube 채널 연결</>}>
        {st.connected ? (
          <ConnectedBox
            name={st.channelTitle || "내 YouTube 채널"}
            sub="YouTube 링크로 만든 방송은 채팅을 주고받아요."
            actions={
              <>
                <a href={links.connect("/api/auth/youtube/connect")} className={buttonClass("secondary", "sm")}>다시 연결</a>
                <button type="button" onClick={disconnect} disabled={busy} className={buttonClass("danger", "sm")} data-testid="yt-disconnect">연결 끊기</button>
              </>
            }
          />
        ) : !st.envReady ? (
          <IntegrationNotice compact message="YouTube 계정 연결을 준비하고 있어요. 지금도 YouTube 방송 링크를 넣으면 방송 화면과 YouTube 채팅 보기는 바로 돼요." />
        ) : (
          <IdleBox
            text="채널을 연결하면 우리 채팅을 YouTube 채팅으로도 보내고, 방송을 만들 때 내 방송을 자동으로 찾을 수 있어요."
            action={
              <a href={links.connect("/api/auth/youtube/connect")} className={buttonClass("primary", "sm", { className: "!bg-[#FF0000] hover:!bg-[#d90000]" })} data-testid="yt-connect">
                YouTube 채널 연결
              </a>
            }
          />
        )}
        <p className="mt-2 text-[11px] leading-relaxed text-gray-400">서비스가 승인받은 연동이라 API 키를 따로 만들 필요가 없어요.</p>
      </Card>

      <Card step={2} title="채팅 주고받기" testId="yt-chat-card">
        <div className="divide-y divide-gray-50">
          <ChatRow
            title="YouTube 채팅 → 우리 채팅창"
            desc={<>YouTube 채팅이 <b className="text-[#FF0000]">YT 배지</b>를 달고 우리 채팅창에 함께 보여요. 채널 연결 없이도 돼요.</>}
            right={<StateChip on onText="자동" offText="" />}
          />
          <ChatRow
            title="우리 채팅 → YouTube 채팅"
            dim={!st.connected}
            desc={<>내 채널 이름으로 &ldquo;{FORWARD_EXAMPLE}&rdquo;처럼 올라가요. 방송 카드의 <b>YT채팅전달</b>로 방송마다 켜고 꺼요.</>}
            right={<StateChip on={st.connected} onText="사용 가능" offText="채널 연결 필요" />}
          />
          <ChatRow
            title="AI 챗봇 메시지 → YouTube 채팅"
            dim={!st.connected}
            desc="자동 응답·안내 메시지를 YouTube 채팅에도 올려요. 켜고 끄기는 AI 챗봇 탭에서 해요."
            right={onGoBot ? <button type="button" onClick={onGoBot} className={buttonClass("secondary", "sm")} data-testid="yt-go-bot">AI 챗봇에서 설정</button> : null}
          />
        </div>
      </Card>

      <Card step={3} title="이렇게 연결돼요">
        <Steps
          items={[
            <>YouTube에서 방송을 시작하고, 방송을 만들 때 그 <b>방송 링크</b>를 넣어요. 방송 전이라면 비워 두고 &lsquo;YouTube에서 방송&rsquo;을 고르면 시작 후 자동으로 연결해요(채널 연결 필요).</>,
            <>방송 화면은 우리 시청 페이지에 그대로 나와요.</>,
            <>YouTube 채팅은 우리 채팅창에 함께 보이고, 우리 채팅은 YouTube 채팅으로 올라가요.</>,
          ]}
        />
      </Card>
    </div>
  );
}

/* ───────────── Facebook ───────────── */
function FacebookSection({ fbResult, onGoBot }: { fbResult?: string | null; onGoBot?: () => void }) {
  const links = useRoomLinks();
  const toast = useToast();
  const { appAlert, appConfirm } = useAppDialog();
  const [st, setSt] = useState<FbStatus | null>(null);
  const [loadError, setLoadError] = useState(false);
  const [busy, setBusy] = useState<string | null>(null);
  const [appId, setAppId] = useState("");
  const [appSecret, setAppSecret] = useState("");
  const [pick, setPick] = useState("");
  const [guideOpen, setGuideOpen] = useState(false);
  // DB 표가 없을 때(미리보기) 연결 방식 고르기는 화면에서만 바꾼다 — 저장하지 않음
  const [previewMode, setPreviewMode] = useState<"SERVICE" | "OWN">("SERVICE");

  const load = useCallback(async () => {
    try {
      const r = await roomFetch("/api/seller/facebook");
      const d = await r.json();
      if (!r.ok) throw new Error(d?.error);
      setSt(d);
      setAppId((v) => v || d.ownAppId || "");
      setLoadError(false);
    } catch {
      setLoadError(true);
    }
  }, []);
  useEffect(() => {
    load();
  }, [load]);

  // Facebook 로그인에서 돌아왔을 때 결과 안내(한 번만)
  useEffect(() => {
    const r = fbResult ? FB_RESULT[fbResult] : null;
    if (!r) return;
    if (r.ok) toast.success(r.text);
    else appAlert({ message: r.text, type: "warning" });
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [fbResult]);

  const soon = () => appAlert({ message: FB_SOON_MESSAGE, type: "alert" });

  const post = async (key: string, body: Record<string, unknown>, okText?: string) => {
    // 미리보기(DB 표 없음): 저장하지 않고 안내만
    if (st && !st.tableReady) {
      soon();
      return false;
    }
    setBusy(key);
    try {
      const r = await roomFetch("/api/seller/facebook", { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify(body) });
      const d = await r.json().catch(() => ({}));
      if (!r.ok) {
        appAlert({ message: d?.error || "저장하지 못했어요. 잠시 후 다시 시도해 주세요.", type: "warning" });
        return false;
      }
      if (d?.status) setSt((prev) => ({ ...(prev as FbStatus), ...d.status, pages: [] }));
      if (okText) toast.success(okText);
      return true;
    } catch {
      appAlert({ message: "저장 중 문제가 생겼어요. 잠시 후 다시 시도해 주세요.", type: "warning" });
      return false;
    } finally {
      setBusy(null);
    }
  };

  const changeMode = async (mode: "SERVICE" | "OWN") => {
    if (!st) return;
    if (!st.tableReady) {
      setPreviewMode(mode);
      return;
    }
    if (st.mode === mode) return;
    if (st.connected || st.needsPick) {
      const ok = await appConfirm({ message: "연결 방식을 바꾸면 지금 연결된 페이지는 끊기고, 바꾼 방식으로 다시 연결해야 해요. 바꿀까요?", confirmText: "바꾸기" });
      if (!ok) return;
    }
    await post("mode", { action: "set_mode", mode });
  };

  const disconnect = async () => {
    const ok = await appConfirm({ message: "Facebook 페이지 연결을 끊을까요?\n끊으면 Facebook 댓글 가져오기·보내기가 멈춰요. (방송 화면은 그대로 나와요)", confirmText: "연결 끊기" });
    if (!ok) return;
    await post("disconnect", { action: "disconnect" }, "Facebook 페이지 연결을 끊었어요.");
  };

  const copy = async (t: string) => {
    if (await copyText(t)) toast.success("복사했어요.");
  };

  if (loadError && !st) {
    return <IntegrationNotice message="Facebook 연동 정보를 불러오지 못했어요. 잠시 후 다시 열어 주세요." title="불러오지 못했어요" />;
  }
  if (!st) {
    return (
      <div className="rounded-2xl border border-gray-100 bg-white py-10 text-center text-gray-400">
        <Loader2 size={18} className="mx-auto animate-spin" />
      </div>
    );
  }
  // DB 표가 아직 없으면(서버 분리·SQL 전) 오픈 때와 같은 화면을 '연결 전' 상태로 보여 준다.
  // 버튼을 누르면 Facebook으로 넘어가지 않고 안내만 띄운다. 표·키가 들어가면 코드 수정 없이 실제 연결로 바뀐다.
  const preview = !st.tableReady;
  const v: FbStatus = preview
    ? { ...st, mode: previewMode, connected: false, needsPick: false, appReady: false, ownSecretSet: false, pages: [] }
    : st;
  /** 서비스 앱(공용 키)으로 실제 연결할 수 있는지 */
  const serviceOpen = !preview && v.serviceReady;
  /** 아직 열리지 않은 연결 — 누르면 안내만 */
  const connectSoon = !v.appReady && (preview || v.mode === "SERVICE");

  const connectHref = links.connect(`/api/auth/facebook/connect?mode=${v.mode}`);

  return (
    <div className="space-y-4" data-testid="channel-facebook">
      {/* ① 계정 연결 */}
      <Card step={1} title={<><PlatformMark channel="facebook" /> Facebook 페이지 연결</>}>

        {v.connected ? (
          <ConnectedBox
            testId="fb-connected"
            name={v.pageName || "Facebook 페이지"}
            sub={<>{v.mode === "OWN" ? "내 Meta 앱으로 연결" : "서비스 앱으로 연결"} · Facebook 링크로 만든 방송은 댓글을 주고받아요.</>}
            actions={
              <>
                <a href={connectHref} className={buttonClass("secondary", "sm")}>다시 연결</a>
                <button type="button" onClick={disconnect} disabled={busy !== null} className={buttonClass("danger", "sm")} data-testid="fb-disconnect">연결 끊기</button>
              </>
            }
          />
        ) : v.needsPick ? (
          <div className="rounded-xl border border-blue-100 bg-[#f0f6ff] p-3" data-testid="fb-pick">
            <p className="text-[12px] font-bold text-gray-800">연결할 페이지를 골라 주세요</p>
            {(v.pages ?? []).length === 0 ? (
              <p className="mt-2 text-[12px] text-gray-500">페이지 목록을 불러오지 못했어요. <a href={connectHref} className="font-bold underline">다시 연결</a>해 주세요.</p>
            ) : (
              <div className="mt-2 space-y-1.5">
                {(v.pages ?? []).map((p) => (
                  <label key={p.id} className={`flex cursor-pointer items-center gap-2 rounded-lg border bg-white px-3 py-2 text-[13px] ${pick === p.id ? "border-[#1877F2]" : "border-gray-100"}`}>
                    <input type="radio" name="fb-page" className="accent-[#1877F2]" checked={pick === p.id} onChange={() => setPick(p.id)} />
                    <span className="truncate font-semibold text-gray-800">{p.name}</span>
                  </label>
                ))}
                <button type="button" disabled={!pick || busy !== null} onClick={() => post("pick", { action: "pick_page", pageId: pick }, "Facebook 페이지가 연결됐어요.")} className={buttonClass("primary", "sm", { className: "mt-1" })} style={{ backgroundColor: FB_BLUE }} data-testid="fb-pick-save">
                  {busy === "pick" ? <Loader2 size={12} className="animate-spin" /> : null} 이 페이지로 연결
                </button>
              </div>
            )}
          </div>
        ) : (
          <IdleBox
            text={v.appReady || connectSoon ? "페이지를 연결하면 Facebook 댓글을 우리 채팅창에 함께 보여 주고, 우리 채팅도 Facebook 댓글로 보낼 수 있어요." : "아래에 내 Meta 앱의 앱 ID와 비밀 키를 저장한 뒤 연결해 주세요."}
            action={
              v.appReady ? (
                <a href={connectHref} className={buttonClass("primary", "sm")} style={{ backgroundColor: FB_BLUE }} data-testid="fb-connect">Facebook 페이지 연결</a>
              ) : connectSoon ? (
                <button type="button" onClick={soon} className={buttonClass("primary", "sm")} style={{ backgroundColor: FB_BLUE }} data-testid="fb-connect-soon">Facebook 페이지 연결{FB_SOON_SUFFIX}</button>
              ) : (
                <span className={buttonClass("secondary", "sm", { className: "pointer-events-none opacity-50" })} aria-disabled="true">Facebook 페이지 연결</span>
              )
            }
          />
        )}

        {/* 연결 방식 */}
        <p className="mt-4 text-[12px] font-bold text-gray-700">연결 방식</p>
        <div className="mt-2 grid gap-2 sm:grid-cols-2">
          {([
            { mode: "SERVICE" as const, title: `서비스 앱으로 연결${serviceOpen ? "" : FB_SOON_SUFFIX}`, tag: "추천", desc: "버튼 한 번으로 바로 연결해요.", ready: true },
            { mode: "OWN" as const, title: `내 Meta 앱으로 연결${preview ? FB_SOON_SUFFIX : ""}`, tag: "", desc: "내가 만든 Meta 앱으로 연결해요. 심사 전에도 내 페이지에 쓸 수 있어요.", ready: true },
          ]).map((o) => {
            const on = v.mode === o.mode;
            return (
              <button
                key={o.mode}
                type="button"
                onClick={() => changeMode(o.mode)}
                disabled={busy !== null}
                data-testid={`fb-mode-${o.mode}`}
                className={`rounded-xl border-2 p-3 text-left transition-colors ${on ? "border-[#1877F2] bg-[#f0f6ff]" : "border-gray-100 bg-white hover:border-gray-200"}`}
              >
                <span className="flex items-center gap-1.5 text-[13px] font-bold text-gray-900">
                  <span className={`flex h-4 w-4 items-center justify-center rounded-full border-2 ${on ? "border-[#1877F2]" : "border-gray-300"}`}>{on && <span className="h-2 w-2 rounded-full bg-[#1877F2]" />}</span>
                  {o.title}
                  {o.tag && <span className="rounded-full bg-blue-100 px-1.5 py-0.5 text-[10px] font-bold text-[#1877F2]">{o.tag}</span>}
                  {!o.ready && <span className="rounded-full bg-gray-100 px-1.5 py-0.5 text-[10px] font-bold text-gray-500">준비 중</span>}
                </span>
                <span className="mt-1 block pl-[22px] text-[11px] leading-relaxed text-gray-500">{o.desc}</span>
              </button>
            );
          })}
        </div>

        {/* 내 Meta 앱 */}
        {v.mode === "OWN" && (
          <div className="mt-3 rounded-xl border border-gray-100 bg-gray-50 p-3" data-testid="fb-own-app">
            <div className="grid gap-2 sm:grid-cols-2">
              <label className="block">
                <span className="text-[11px] font-bold text-gray-600">앱 ID</span>
                <input className="input-field mt-1 font-mono text-sm" inputMode="numeric" placeholder="예: 1234567890123456" value={appId} onChange={(e) => setAppId(e.target.value.trim())} data-testid="fb-app-id" />
              </label>
              <label className="block">
                <span className="text-[11px] font-bold text-gray-600">앱 비밀 키(앱 시크릿 코드)</span>
                <input className="input-field mt-1 font-mono text-sm" type="password" autoComplete="off" placeholder={v.ownSecretSet ? "저장됨 — 바꿀 때만 입력" : "앱 설정 › 기본 설정에서 복사"} value={appSecret} onChange={(e) => setAppSecret(e.target.value.trim())} data-testid="fb-app-secret" />
              </label>
            </div>
            <div className="mt-2 flex flex-wrap items-center gap-2">
              <button
                type="button"
                disabled={busy !== null || (!preview && (!appId || (!appSecret && !v.ownSecretSet)))}
                onClick={async () => {
                  if (await post("own", { action: "save_own_app", appId, appSecret }, "내 Meta 앱 정보를 저장했어요.")) setAppSecret("");
                }}
                className={buttonClass("dark", "sm")}
                data-testid="fb-app-save"
              >
                {busy === "own" ? <Loader2 size={12} className="animate-spin" /> : null} 저장{preview ? FB_SOON_SUFFIX : ""}
              </button>
              <button type="button" onClick={() => setGuideOpen((v) => !v)} className="inline-flex items-center gap-1 text-[12px] font-semibold text-[#1877F2]" data-testid="fb-guide-toggle">
                내 Meta 앱 만드는 방법 {guideOpen ? <ChevronUp size={14} /> : <ChevronDown size={14} />}
              </button>
            </div>
            {guideOpen && (
              <div className="mt-3 rounded-xl bg-white p-3" data-testid="fb-guide">
                <Steps
                  items={[
                    <>
                      <a href="https://developers.facebook.com/apps" target="_blank" rel="noopener noreferrer" className="inline-flex items-center gap-0.5 font-bold text-[#1877F2]">
                        Meta 개발자 사이트 <ExternalLink size={11} />
                      </a>
                      에 Facebook 계정으로 로그인하고 개발자로 등록해요(무료).
                    </>,
                    <>&lsquo;앱 만들기&rsquo;를 눌러 사용 사례에서 <b>&lsquo;페이지에 있는 모든 항목 관리&rsquo;</b>를 골라 앱을 만들어요.</>,
                    <>
                      앱 설정 › 기본 설정에서 <b>앱 도메인</b>에 아래 사이트 주소를 넣어요.
                      <CopyLine value={v.siteUrl} onCopy={copy} />
                    </>,
                    <>
                      &lsquo;Facebook 로그인&rsquo; 설정의 <b>유효한 OAuth 리디렉션 URI</b>에 아래 주소를 넣고 저장해요.
                      <CopyLine value={v.callbackUrl} onCopy={copy} />
                    </>,
                    <>앱 설정 › 기본 설정의 <b>앱 ID</b>와 <b>앱 시크릿 코드</b>를 위 칸에 넣고 저장해요.</>,
                    <>위의 <b>Facebook 페이지 연결</b>을 눌러 내 페이지를 고르면 끝이에요. 앱은 &lsquo;개발 모드&rsquo; 그대로 두면 돼요(내 페이지에만 사용).</>,
                  ]}
                />
                <p className="mt-2 text-[11px] leading-relaxed text-gray-400">앱 비밀 키는 암호화해서 저장하고 화면에 다시 보여 주지 않아요.</p>
              </div>
            )}
          </div>
        )}
      </Card>

      {/* ② 채팅 주고받기 */}
      <Card step={2} title="채팅 주고받기" testId="fb-chat-card">
        <div className="divide-y divide-gray-50">
          <ChatRow
            title="Facebook 댓글 → 우리 채팅창"
            dim={!v.connected}
            desc={<>Facebook 댓글이 <b style={{ color: FB_BLUE }}>FB 배지</b>를 달고 우리 채팅창에 함께 보여요. 페이지 연결이 필요해요.</>}
            right={<StateChip on={v.connected} onText="자동" offText="페이지 연결 필요" />}
          />
          <ChatRow
            title="우리 채팅 → Facebook 댓글"
            dim={!v.connected}
            desc={<>내 페이지 이름으로 &ldquo;[{v.maskName ? "홍*동" : "홍길동"}] 내용&rdquo;처럼 올라가요. 방송 카드의 <b>FB댓글전달</b>로 방송마다 켜고 꺼요.</>}
            right={<StateChip on={v.connected} onText="사용 가능" offText="페이지 연결 필요" />}
          />
          <ChatRow
            title="보낼 때 이름 가리기"
            desc={<>켜면 홍길동이 &lsquo;홍*동&rsquo;으로 올라가요. Facebook 댓글은 누구나 볼 수 있어서 켜 두는 걸 추천해요.</>}
            right={<Switch checked={v.maskName} loading={busy === "mask"} onChange={(v) => post("mask", { action: "settings", maskName: v })} label="이름 가리기" size="sm" />}
          />
          <ChatRow
            title="AI 챗봇 메시지 → Facebook 댓글"
            dim={!v.connected}
            desc="자동 응답·안내 메시지를 Facebook 댓글에도 올려요. 켜고 끄기는 AI 챗봇 탭에서 해요."
            right={onGoBot ? <button type="button" onClick={onGoBot} className={buttonClass("secondary", "sm")} data-testid="fb-go-bot">AI 챗봇에서 설정</button> : null}
          />
        </div>
      </Card>

      {/* ③ 이렇게 연결돼요 */}
      <Card step={3} title="이렇게 연결돼요">
        <Steps
          items={[
            <>Facebook <b>페이지</b>에서 방송을 시작하고, 방송을 만들 때 그 <b>방송 링크</b>를 넣어요. 방송 전이라면 비워 두고 &lsquo;Facebook에서 방송&rsquo;을 고르면 시작 후 자동으로 연결해요(페이지 연결 필요).</>,
            <>방송 화면은 우리 시청 페이지에 그대로 나와요. <b>공개 방송</b>만 재생돼요.</>,
            <>Facebook 댓글은 우리 채팅창에 함께 보이고, 우리 채팅은 Facebook 댓글로 올라가요.</>,
          ]}
        />
      </Card>
    </div>
  );
}

function CopyLine({ value, onCopy }: { value: string; onCopy: (v: string) => void }) {
  return (
    <span className="mt-1 flex items-center gap-1.5 rounded-lg border border-gray-100 bg-gray-50 px-2 py-1">
      <code className="min-w-0 flex-1 truncate font-mono text-[11px] text-gray-700">{value}</code>
      <button type="button" onClick={() => onCopy(value)} className="flex-shrink-0 rounded p-1 text-gray-500 hover:bg-gray-100" aria-label="복사">
        <Copy size={12} />
      </button>
    </span>
  );
}
