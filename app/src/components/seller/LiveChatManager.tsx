"use client";

import { roomFetch } from "@/lib/live/roomClient";
import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { Ban, EyeOff, Eye, Loader2, MessageSquareReply, Pin, PinOff, Search, Send, Snowflake, Sparkles, Timer, UserX, X } from "lucide-react";
import SlowChatSelect from "./SlowChatSelect";
import ChatAvatar from "@/components/live/ChatAvatar";
import LiveChatEffect, { EffectSticker, type PlayingEffect } from "@/components/live/LiveChatEffect";
import { useAppDialog } from "@/components/shared/AppDialog";
import { useToast } from "@/components/ui/Toast";
import { useLiveProductEvents } from "@/lib/live/useLiveProductEvents";
import {
  BANNED_MAX, FLOOD_OPTIONS, MUTE_OPTIONS, PIN_MAX, QUICK_MAX, QUICK_TEXT_MAX, type MuteOptionId,
} from "@/lib/live/chatShared";
import { CHAT_EFFECTS, COUNTDOWN_SECONDS, EFFECT_GROUPS, EFFECT_TEXT_MAX, nextEffectAt, type CountdownSeconds } from "@/lib/live/chatEffects";

// 진행자 [채팅 관리] 창(2026-12-16) — 채팅·효과·설정·통계 탭.

type Msg = {
  id: string; userId: string | null; nickname: string; message: string; createdAt: string;
  isManager: boolean; isSystem: boolean; isBot: boolean; isYoutube: boolean; isSms: boolean; isFacebook: boolean; isHidden: boolean;
  avatar: string | null; avatarFallback: string | null; isOwner: boolean; intent: "question" | "purchase" | null;
};
type AdminState = {
  coolUntil: number;
  /** 진행 중인 카운트다운이 끝나는 시각(이 기기 시계 기준). 없으면 0 */
  countdownUntil: number;
  live: { id: string; status: string };
  room: { pin: { text: string; at: number } | null; frozen: boolean; slowSeconds: number; mutes: { userId: string; nickname: string; until: number }[] };
  channel: { quickPhrases: string[]; floodSeconds: number; blocked: { userId: string; nickname: string; at: number }[] };
  bannedWords: string[];
  messages: Msg[];
  stats: { total: number; hidden: number; participants: number; top: { userId: string | null; nickname: string; count: number }[] };
};
type Tab = "chat" | "effect" | "settings" | "stats";
type Filter = "all" | "intent" | "host" | "hidden";

const DEFAULT_QUICK = ["환영합니다!", "잠시 후 시작합니다", "지금 주문하시면 특별 혜택!", "상품 교체 중입니다", "질문은 채팅으로 남겨주세요"];
const timeText = (iso: string) => new Date(iso).toLocaleTimeString("ko-KR", { hour: "2-digit", minute: "2-digit" });

export default function LiveChatManager({ liveId, code }: { liveId: string; code?: string }) {
  const { appConfirm, appAlert } = useAppDialog();
  const toast = useToast();
  const [tab, setTab] = useState<Tab>("chat");
  const [state, setState] = useState<AdminState | null>(null);
  const [loadError, setLoadError] = useState("");
  const [busy, setBusy] = useState<string | null>(null);

  const load = useCallback(async () => {
    try {
      const res = await roomFetch(`/api/live/chat-admin?liveId=${encodeURIComponent(liveId)}`, { cache: "no-store" });
      const data = await res.json().catch(() => ({}));
      if (!res.ok) { setLoadError(data.error || "채팅을 불러오지 못했어요."); return; }
      const until = (at: number) => Date.now() + Math.max(0, at - data.serverTime || 0);
      setState({ ...data, coolUntil: until(data.nextEffectAt), countdownUntil: data.countdownEnd > data.serverTime ? until(data.countdownEnd) : 0 });
      setLoadError("");
    } catch { setLoadError("채팅을 불러오지 못했어요. 연결을 확인해 주세요."); }
  }, [liveId]);
  useEffect(() => {
    void load();
    const t = setInterval(() => { if (!document.hidden) void load(); }, 4000);
    return () => clearInterval(t);
  }, [load]);

  // 새 채팅은 실시간 연결로 바로 다시 읽는다(2026-12-22). 몰려 올라와도 1초에 한 번만 읽는다.
  const soon = useRef<ReturnType<typeof setTimeout> | null>(null);
  const loadSoon = useCallback(() => {
    if (soon.current) return;
    soon.current = setTimeout(() => { soon.current = null; void load(); }, 700);
  }, [load]);
  useEffect(() => () => { if (soon.current) { clearTimeout(soon.current); soon.current = null; } }, [loadSoon]);
  useLiveProductEvents(code, loadSoon, { onChat: loadSoon });

  const call = useCallback(async (action: string, payload: Record<string, unknown> = {}, okText?: string) => {
    setBusy(action);
    try {
      const res = await roomFetch("/api/live/chat-admin", {
        method: "POST", headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ action, liveId, ...payload }),
      });
      const data = await res.json().catch(() => ({}));
      if (!res.ok) { appAlert({ message: data.error || "잠시 후 다시 시도해 주세요.", type: "warning" }); return null; }
      if (okText) toast.success(okText);
      if (action === "slow") await load();
      else void load();
      return data;
    } catch {
      appAlert({ message: "연결을 확인한 뒤 다시 시도해 주세요.", type: "warning" });
      return null;
    } finally { setBusy(null); }
  }, [liveId, load, appAlert, toast]);

  return (
    <div className="flex flex-col" style={{ height: "72vh" }} data-testid="live-chat-manager">
      <div role="tablist" aria-label="채팅 관리" className="flex shrink-0 border-b border-gray-100 px-2">
        {([["chat", "채팅"], ["effect", "효과"], ["settings", "설정"], ["stats", "통계"]] as const).map(([id, label]) => (
          <button key={id} role="tab" aria-selected={tab === id} onClick={() => setTab(id)}
            className={`flex-1 py-2.5 text-[13px] font-bold transition-colors ${tab === id ? "border-b-2 border-brand-600 text-brand-700" : "text-gray-500 hover:text-gray-700"}`}>
            {label}
          </button>
        ))}
      </div>
      {loadError && !state && <p role="alert" className="p-4 text-[13px] text-red-600">{loadError}</p>}
      {!state && !loadError && <div className="flex flex-1 items-center justify-center"><Loader2 className="animate-spin text-gray-300" /></div>}
      {state && tab === "chat" && <ChatTab liveId={liveId} state={state} busy={busy} call={call} confirm={appConfirm} reload={load} />}
      {state && tab === "effect" && <EffectTab state={state} call={call} sending={busy === "effect"} stopping={busy === "effect-cancel"} />}
      {state && tab === "settings" && <SettingsTab state={state} busy={busy} call={call} />}
      {state && tab === "stats" && <StatsTab state={state} />}
    </div>
  );
}

function ChatTab({ liveId, state, busy, call, confirm, reload }: {
  liveId: string; state: AdminState; busy: string | null;
  call: (action: string, payload?: Record<string, unknown>, okText?: string) => Promise<any>;
  confirm: (o: any) => Promise<boolean>; reload: () => void;
}) {
  const [filter, setFilter] = useState<Filter>("all");
  const [q, setQ] = useState("");
  const [picked, setPicked] = useState<Msg | null>(null);
  const [text, setText] = useState("");
  const [asNotice, setAsNotice] = useState(false);
  const [sending, setSending] = useState(false);
  const [error, setError] = useState("");
  const [pinDraft, setPinDraft] = useState("");
  const listRef = useRef<HTMLDivElement>(null);
  const inputRef = useRef<HTMLInputElement>(null);
  const isLive = state.live.status === "LIVE";

  const shown = useMemo(() => {
    const words = q.trim().toLowerCase();
    return [...state.messages].reverse().filter(m => {
      if (filter === "intent" && !m.intent) return false;
      if (filter === "host" && !(m.isManager || m.isOwner || m.isSystem || m.isBot)) return false;
      if (filter === "hidden" && !m.isHidden) return false;
      if (filter !== "hidden" && m.isHidden && filter !== "all") return false;
      if (words && !(`${m.nickname} ${m.message}`.toLowerCase().includes(words))) return false;
      return true;
    });
  }, [state.messages, filter, q]);
  const lastId = shown[shown.length - 1]?.id;
  useEffect(() => {
    const el = listRef.current;
    if (el && el.scrollHeight - el.scrollTop - el.clientHeight < 120) el.scrollTop = el.scrollHeight;
  }, [lastId]);

  const send = async () => {
    const msg = text.trim();
    if (!msg || sending) return;
    if (msg.length > 300) { setError("메시지는 300자까지 보낼 수 있어요."); return; }
    setSending(true); setError("");
    try {
      const res = await roomFetch("/api/live", {
        method: "POST", headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ action: "chat", liveId, message: msg, nickname: asNotice ? "공지사항" : "매니저", isManager: !asNotice, isSystem: asNotice }),
      });
      if (!res.ok) { setError((await res.json().catch(() => ({}))).error || "전송에 실패했어요."); return; }
      setText(v => v === text ? "" : v);
      reload();
    } catch { setError("전송에 실패했어요. 연결을 확인해 주세요."); }
    finally { setSending(false); }
  };

  const quick = state.channel.quickPhrases.length ? state.channel.quickPhrases : DEFAULT_QUICK;
  const member = picked && picked.userId && !picked.isYoutube && !picked.isFacebook && !picked.isSms && !picked.isOwner;

  return (
    <div className="flex min-h-0 flex-1 flex-col">
      {/* 고정 공지·얼리기·느린 채팅 */}
      <div className="shrink-0 space-y-2 border-b border-gray-100 p-3">
        {state.room.pin ? (
          <div className="flex items-start gap-2 rounded-lg bg-amber-50 px-3 py-2 text-[12px] text-amber-900">
            <Pin size={13} className="mt-0.5 shrink-0" />
            <p className="min-w-0 flex-1 whitespace-pre-wrap break-words">{state.room.pin.text}</p>
            <button onClick={() => call("unpin", {}, "고정 공지를 내렸어요.")} className="shrink-0 rounded p-0.5 hover:bg-amber-100" aria-label="고정 공지 내리기"><PinOff size={13} /></button>
          </div>
        ) : (
          <div className="flex items-center gap-2">
            <input value={pinDraft} onChange={e => setPinDraft(e.target.value.slice(0, PIN_MAX))} placeholder={`고정 공지 (최대 ${PIN_MAX}자)`} aria-label="고정 공지"
              className="min-w-0 flex-1 rounded-lg border border-gray-200 px-3 py-1.5 text-[12px]" />
            <button disabled={!pinDraft.trim() || busy === "pin"} onClick={async () => { if (await call("pin", { text: pinDraft }, "공지를 고정했어요.")) setPinDraft(""); }}
              className="shrink-0 rounded-lg bg-gray-900 px-3 py-1.5 text-[12px] font-bold text-white disabled:opacity-40">고정</button>
          </div>
        )}
        <div className="flex flex-wrap items-center gap-2 text-[12px]">
          <button onClick={() => call("freeze", { frozen: !state.room.frozen }, state.room.frozen ? "채팅 얼리기를 풀었어요." : "이제 진행자만 채팅할 수 있어요.")}
            aria-pressed={state.room.frozen} disabled={!isLive}
            className={`inline-flex min-h-9 items-center gap-1 rounded-full px-2 py-1 font-bold sm:px-3 ${state.room.frozen ? "bg-sky-600 text-white" : "bg-gray-100 text-gray-600"} disabled:opacity-40`}>
            <Snowflake size={12} /> 채팅 얼리기 {state.room.frozen ? "ON" : "OFF"}
          </button>
          <SlowChatSelect seconds={state.room.slowSeconds} disabled={!isLive} pending={busy === "slow"}
            onChange={seconds => call("slow", { seconds }, seconds ? `느린 채팅을 ${seconds}초로 설정했어요.` : "느린 채팅을 껐어요.")} />
        </div>
      </div>

      {/* 보기·검색 */}
      <div className="flex shrink-0 flex-wrap items-center gap-1.5 px-3 py-2">
        {([["all", "전체"], ["intent", "질문·구매"], ["host", "진행자"], ["hidden", "가려짐"]] as const).map(([id, label]) => (
          <button key={id} onClick={() => setFilter(id)} aria-pressed={filter === id}
            className={`rounded-full px-2.5 py-1 text-[11px] font-bold ${filter === id ? "bg-brand-600 text-white" : "bg-gray-100 text-gray-600"}`}>{label}</button>
        ))}
        <label className="ml-auto flex min-w-[120px] flex-1 items-center gap-1 rounded-full border border-gray-200 px-2 py-1">
          <Search size={12} className="text-gray-400" />
          <input value={q} onChange={e => setQ(e.target.value)} placeholder="검색" aria-label="채팅 검색" className="min-w-0 flex-1 text-[12px] outline-none" />
        </label>
      </div>

      {/* 목록 — 한 줄을 누르면 답글·고정·가리기·채팅 금지·차단 */}
      <div ref={listRef} className="min-h-0 flex-1 space-y-1 overflow-y-auto bg-gray-50 px-3 py-2">
        {shown.length === 0 && <p className="py-8 text-center text-xs text-gray-400">채팅이 없습니다</p>}
        {shown.map(m => (
          <button key={m.id} onClick={() => setPicked(m)} data-testid="chat-admin-row"
            className={`flex w-full items-start gap-1.5 rounded-lg border px-2.5 py-1.5 text-left text-[12px] ${m.isHidden ? "border-gray-100 bg-gray-50 opacity-60" : m.isSystem || m.isManager || m.isBot ? "border-brand-100 bg-brand-50" : "border-gray-100 bg-white hover:border-brand-200"}`}>
            {m.isYoutube ? <span className="mt-0.5 rounded bg-[#FF0000] px-1 text-[8px] font-bold text-white">YT</span>
              : m.isFacebook ? <span className="mt-0.5 rounded bg-[#1877F2] px-1 text-[8px] font-bold text-white">FB</span>
              : m.isSms ? <span className="mt-0.5 rounded bg-brand-600 px-1 text-[8px] font-bold text-white">문자</span>
              : (m.avatar || m.avatarFallback) ? <ChatAvatar avatar={m.avatar} fallback={m.avatarFallback} size={18} owner={m.isOwner} /> : null}
            <span className="min-w-0 flex-1">
              <span data-chat-nick title={m.nickname} className={`inline-block max-w-full truncate align-bottom font-bold ${m.isOwner ? "text-amber-700" : "text-gray-800"}`}>{m.nickname}</span>
              {m.intent && <span className={`ml-1 rounded px-1 text-[9px] font-bold ${m.intent === "purchase" ? "bg-rose-100 text-rose-700" : "bg-sky-100 text-sky-700"}`}>{m.intent === "purchase" ? "구매" : "질문"}</span>}
              {m.isHidden && <span className="ml-1 text-[10px] text-red-500">[가려짐]</span>}
              <span className="ml-1 break-words text-gray-700">{m.message}</span>
            </span>
            <span className="shrink-0 text-[10px] text-gray-400">{timeText(m.createdAt)}</span>
          </button>
        ))}
      </div>

      {/* 한 줄 조작 */}
      {picked && (
        <div className="shrink-0 border-t border-gray-100 bg-white p-3" data-testid="chat-admin-actions">
          <div className="mb-2 flex items-center gap-2">
            <p className="min-w-0 flex-1 truncate text-[12px] text-gray-600"><b>{picked.nickname}</b> · {picked.message}</p>
            <button onClick={() => setPicked(null)} aria-label="닫기" className="rounded p-1 hover:bg-gray-100"><X size={14} /></button>
          </div>
          <div className="flex flex-wrap gap-1.5 text-[12px]">
            <button onClick={() => { setText(`@${picked.nickname} `); setAsNotice(false); setPicked(null); setTimeout(() => inputRef.current?.focus(), 0); }}
              className="inline-flex items-center gap-1 rounded-lg bg-gray-100 px-2.5 py-1.5 font-semibold"><MessageSquareReply size={12} /> 답글</button>
            <button onClick={async () => { await call("pin", { text: picked.message.slice(0, PIN_MAX) }, "공지로 고정했어요."); setPicked(null); }}
              className="inline-flex items-center gap-1 rounded-lg bg-gray-100 px-2.5 py-1.5 font-semibold"><Pin size={12} /> 고정</button>
            <button onClick={async () => { await call(picked.isHidden ? "unhide" : "hide", { messageId: picked.id }, picked.isHidden ? "다시 보이게 했어요." : "채팅을 가렸어요."); setPicked(null); }}
              className="inline-flex items-center gap-1 rounded-lg bg-gray-100 px-2.5 py-1.5 font-semibold">{picked.isHidden ? <Eye size={12} /> : <EyeOff size={12} />} {picked.isHidden ? "보이기" : "가리기"}</button>
            {member && MUTE_OPTIONS.map(o => (
              <button key={o.id} onClick={async () => { await call("mute", { userId: picked.userId, nickname: picked.nickname, duration: o.id as MuteOptionId }, `${picked.nickname} 님을 채팅 금지했어요 (${o.label}).`); setPicked(null); }}
                className="inline-flex items-center gap-1 rounded-lg bg-amber-50 px-2.5 py-1.5 font-semibold text-amber-800"><UserX size={12} /> 금지 {o.label}</button>
            ))}
            {member && (
              <button onClick={async () => {
                const ok = await confirm({ title: `${picked.nickname} 님을 차단할까요?`, message: "이 셀러의 모든 방송에서 채팅할 수 없게 돼요.", type: "warning", confirmText: "차단" });
                if (!ok) return;
                const hideAll = await confirm({ title: "이 사람의 채팅을 모두 가릴까요?", message: "이 방송에 남긴 채팅을 다른 사람에게 보이지 않게 해요.", type: "confirm", confirmText: "모두 가리기", cancelText: "그대로 두기" });
                await call("block", { userId: picked.userId, nickname: picked.nickname, hideAll }, `${picked.nickname} 님을 차단했어요.`);
                setPicked(null);
              }} className="inline-flex items-center gap-1 rounded-lg bg-red-50 px-2.5 py-1.5 font-semibold text-red-700"><Ban size={12} /> 차단</button>
            )}
          </div>
          {!member && !picked.isOwner && <p className="mt-1.5 text-[11px] text-gray-400">채팅 금지·차단은 사이트 회원 채팅에만 쓸 수 있어요.</p>}
        </div>
      )}

      {/* 보내기 */}
      <div className="shrink-0 space-y-2 border-t border-gray-100 p-3">
        <div className="flex items-center gap-2">
          <button onClick={() => setAsNotice(v => !v)} aria-pressed={asNotice}
            className={`shrink-0 rounded px-2 py-1 text-[10px] font-bold ${asNotice ? "bg-gray-900 text-white" : "bg-brand-50 text-brand-700"}`}>{asNotice ? "공지사항" : "매니저"}</button>
          <input ref={inputRef} value={text} onChange={e => { setError(""); setText(e.target.value); }}
            onKeyDown={e => { if (!e.nativeEvent.isComposing && e.key === "Enter") void send(); }}
            placeholder={asNotice ? "공지사항 입력..." : "매니저 메시지 입력..."} aria-label="진행자 메시지"
            className="min-w-0 flex-1 rounded-lg border border-gray-200 px-3 py-2 text-sm" />
          <button disabled={sending || !text.trim()} onClick={() => void send()} aria-label="보내기" className="shrink-0 rounded-lg bg-brand-600 p-2 text-white disabled:opacity-40"><Send size={14} /></button>
        </div>
        {error && <p role="alert" className="text-xs text-red-700">{error}</p>}
        <div className="flex flex-wrap gap-1.5">
          {quick.map(p => (
            <button key={p} onClick={() => setText(p)} className="rounded-full bg-gray-100 px-2.5 py-1 text-[10px] text-gray-600 hover:bg-gray-200">{p}</button>
          ))}
        </div>
      </div>
    </div>
  );
}

const motionNames = {
  burst: "폭죽", pop: "팝업", rain: "흩날림", rise: "떠오름",
  shake: "흔들림", glow: "빛 번짐", dash: "질주", float: "둥실둥실",
};

function EffectTab({ state, call, sending, stopping }: {
  state: AdminState;
  call: (action: string, payload?: Record<string, unknown>, okText?: string) => Promise<any>;
  sending: boolean;
  stopping: boolean;
}) {
  const [def, setDef] = useState(CHAT_EFFECTS[0]);
  const [countdown, setCountdown] = useState(false);
  const [seconds, setSeconds] = useState<CountdownSeconds>(5);
  const [previewEnd, setPreviewEnd] = useState<number>();
  const [caption, setCaption] = useState("");
  const [text, setText] = useState("");
  const [soft, setSoft] = useState(false);
  const [replay, setReplay] = useState(0);
  const [coolUntil, setCoolUntil] = useState(0);
  useEffect(() => {
    setCoolUntil(current => Math.max(current, state.coolUntil));
  }, [state.coolUntil]);
  const [countdownUntil, setCountdownUntil] = useState(0);
  useEffect(() => { setCountdownUntil(state.countdownUntil); }, [state.countdownUntil]);
  const [, tick] = useState(0);
  useEffect(() => {
    if (coolUntil <= Date.now()) return;
    const t = setInterval(() => {
      tick(n => n + 1);
      if (Date.now() >= coolUntil) clearInterval(t);
    }, 250);
    return () => clearInterval(t);
  }, [coolUntil]);
  const isLive = state.live.status === "LIVE";
  const coolLeft = Math.max(0, Math.ceil((coolUntil - Date.now()) / 1000));
  const running = isLive && countdownUntil > Date.now();
  const message = countdown ? caption : text;
  const needText = !countdown && !!def.requiresText && !text.trim();
  const selection: Omit<PlayingEffect, "key" | "endAt"> = {
    ...(countdown ? { effect: "countdown", seconds } : { effect: def.id }),
    text: message.trim(), intensity: soft ? "soft" : "normal",
  };
  const showPreview = () => {
    if (countdown) setPreviewEnd(Date.now() + seconds * 1000);
    setReplay(n => n + 1);
  };

  return (
    <div className="min-h-0 flex-1 space-y-3 overflow-y-auto p-3 sm:p-4">
      <div role="group" aria-label="효과 방식" className="grid grid-cols-2 gap-1 rounded-xl bg-slate-100 p-1">
        {[false, true].map(timer => (
          <button type="button" key={String(timer)} aria-pressed={countdown === timer}
            onClick={() => { setCountdown(timer); setPreviewEnd(undefined); }}
            className={`inline-flex min-h-10 items-center justify-center gap-1.5 rounded-lg text-sm font-bold ${countdown === timer ? "bg-white text-brand-700 shadow-sm" : "text-slate-600"}`}>
            {timer ? <Timer size={17} /> : <Sparkles size={17} />}
            {timer ? "카운트다운" : "스티커 효과"}
          </button>
        ))}
      </div>
      {countdown ? (
        <div role="group" aria-label="카운트다운 시간" className="grid grid-cols-5 gap-1.5 sm:gap-2">
          {COUNTDOWN_SECONDS.map(duration => (
            <button type="button" key={duration} aria-pressed={duration === seconds}
              onClick={() => { setSeconds(duration); setPreviewEnd(undefined); }}
              className={`min-h-11 rounded-xl border text-sm font-bold tabular-nums ${duration === seconds ? "border-brand-600 bg-brand-600 text-white" : "border-gray-200 bg-white text-slate-700 hover:border-brand-300"}`}>
              {duration}초
            </button>
          ))}
        </div>
      ) : <>
      <div role="group" aria-label="효과 종류" className="flex flex-wrap gap-1 min-[365px]:grid min-[365px]:grid-cols-5 sm:gap-1.5">
        {EFFECT_GROUPS.map(g => (
          <button key={g} onClick={() => {
            if (g !== def.group) setDef(CHAT_EFFECTS.find(d => d.group === g)!);
          }} aria-pressed={def.group === g}
            className={`rounded-full px-2.5 py-1.5 text-[11px] font-bold transition-colors min-[365px]:px-0 sm:text-xs ${def.group === g ? "bg-brand-600 text-white" : "bg-gray-100 text-gray-600 hover:bg-brand-50 hover:text-brand-700"}`}>{g}</button>
        ))}
      </div>
      <div role="group" aria-label={def.group} className="grid grid-cols-5 gap-1 sm:gap-2">
        {CHAT_EFFECTS.filter(d => d.group === def.group).map(d => (
          <button key={d.id} onClick={() => { setDef(d); showPreview(); }} aria-pressed={def.id === d.id} data-testid={`effect-${d.id}`}
            className={`flex min-w-0 flex-col items-center gap-1.5 rounded-xl border px-0.5 py-2 text-[10px] font-bold transition-colors sm:text-xs ${def.id === d.id ? "border-brand-500 bg-brand-50 text-brand-800 ring-1 ring-inset ring-brand-500" : "border-gray-200 bg-white text-gray-600 hover:border-brand-300"}`}>
            <EffectSticker def={d} className="aspect-square w-full max-w-[66px] object-contain drop-shadow-sm" />
            <span className="my-auto break-keep leading-tight">{d.label}</span>
          </button>
        ))}
      </div>
      </>}
      <div className="relative h-48 overflow-hidden rounded-2xl bg-[radial-gradient(ellipse_at_top,#2452a1,#0a204d_72%)] sm:h-52" aria-label="효과 미리보기">
        <span className="absolute left-2 top-2 z-[46] rounded-full bg-brand-950/75 px-2 py-1 text-[10px] font-semibold text-white">{countdown ? "미리보기" : motionNames[def.motion]}</span>
        <LiveChatEffect preview play={{ ...selection, key: `${selection.effect}-${seconds}-${soft}-${replay}`, endAt: previewEnd }} />
      </div>
      <div className="space-y-2">
        <input value={message} onChange={e => (countdown ? setCaption : setText)(e.target.value)} maxLength={EFFECT_TEXT_MAX}
          placeholder={countdown ? "안내 문구 (선택) · 예) 특가 마감까지" : def.requiresText ? "시청자에게 보여 줄 문구를 입력하세요" : `문구를 비우면 ‘${def.text}’로 보여요`} aria-label="효과 문구"
          className="w-full rounded-lg border border-gray-200 px-3 py-2 text-sm" />
        <div className="flex items-center justify-between">
          <label className="flex items-center gap-2 text-xs text-gray-700">
            <input type="checkbox" className="accent-brand-600" checked={soft} onChange={e => setSoft(e.target.checked)} /> 연출 약하게
          </label>
          <span className="text-[11px] text-gray-500">{message.length}/{EFFECT_TEXT_MAX}</span>
        </div>
      </div>
      <div className="flex gap-2">
        <button onClick={showPreview} disabled={needText} className="h-11 flex-1 rounded-xl border border-gray-200 text-[13px] font-bold text-gray-700 disabled:opacity-40">미리보기</button>
        {running ? (
          <button type="button" disabled={stopping} data-testid="countdown-stop"
            onClick={async () => {
              const r = await call("effect-cancel", {}, "카운트다운을 멈췄어요.");
              if (!r?.effect) return;
              setCountdownUntil(0);
              setPreviewEnd(undefined);
              setCoolUntil(nextEffectAt([r.effect]) + Date.now() - (r.serverTime ?? r.effect.at));
            }}
            className="inline-flex h-11 flex-[1.5] items-center justify-center gap-1 rounded-xl border border-red-200 bg-red-50 text-[13px] font-bold text-red-600 disabled:opacity-40">
            <Timer size={16} />
            {stopping ? "멈추는 중…" : `카운트다운 멈추기 (${Math.ceil((countdownUntil - Date.now()) / 1000)}초)`}
          </button>
        ) : (
        <button disabled={sending || !isLive || needText || coolLeft > 0} data-testid="effect-send" data-strong
          onClick={async () => {
            const r = await call("effect", selection, countdown ? `${seconds}초 카운트다운을 시작했어요.` : "효과를 보냈어요.");
            if (!r?.effect) return;
            const offset = Date.now() - (r.serverTime ?? r.effect.at);
            setCoolUntil(nextEffectAt([r.effect]) + offset);
            if (countdown) {
              setPreviewEnd(r.effect.at + seconds * 1000 + offset);
              setCountdownUntil(r.effect.at + seconds * 1000 + offset);
            }
          }}
          className="inline-flex h-11 flex-[1.5] items-center justify-center gap-1 rounded-xl bg-brand-600 text-[13px] font-bold text-white disabled:opacity-40">
          {countdown ? <Timer size={16} /> : <Sparkles size={14} />}
          {sending ? "보내는 중…" : coolLeft > 0 ? `${coolLeft}초 뒤 보내기` : countdown ? `${seconds}초 카운트다운 시작` : "시청 화면에 보내기"}
        </button>
        )}
      </div>
      <p className="text-[11px] text-gray-500">
        {!isLive ? "효과는 방송 중에만 보낼 수 있어요." : countdown
          ? "시청 화면에 남은 시간이 표시되고, 시간이 끝나면 자동으로 사라져요. 진행 중에 멈출 수도 있어요."
          : "효과는 3.6초 동안 재생되고, 4초마다 한 번 보낼 수 있어요."}
      </p>
    </div>
  );
}

function SettingsTab({ state, busy, call }: { state: AdminState; busy: string | null; call: (action: string, payload?: Record<string, unknown>, okText?: string) => Promise<any> }) {
  const [banned, setBanned] = useState(state.bannedWords.join("\n"));
  const [quick, setQuick] = useState<string[]>(state.channel.quickPhrases);
  const [quickDraft, setQuickDraft] = useState("");
  const [flood, setFlood] = useState(state.channel.floodSeconds);
  const bannedCount = banned.split("\n").map(w => w.trim()).filter(Boolean).length;
  const now = Date.now();
  return (
    <div className="min-h-0 flex-1 space-y-5 overflow-y-auto p-4 text-[13px]">
      <section className="space-y-1.5">
        <h3 className="font-bold text-gray-900">금칙어 <span className="text-[11px] font-normal text-gray-400">({bannedCount}/{BANNED_MAX})</span></h3>
        <p className="text-[11px] text-gray-500">한 줄에 하나씩. 띄어쓰기·문장부호를 끼워 넣어도 잡아요. 걸린 채팅은 저장은 하되 다른 사람에게는 가려요. AI 챗봇의 금지어와 같은 목록이에요.</p>
        <textarea value={banned} onChange={e => setBanned(e.target.value)} rows={5} aria-label="금칙어"
          className="w-full rounded-lg border border-gray-200 px-3 py-2 text-[13px]" />
      </section>
      <section className="space-y-1.5">
        <h3 className="font-bold text-gray-900">자주 쓰는 문구 <span className="text-[11px] font-normal text-gray-400">({quick.length}/{QUICK_MAX})</span></h3>
        <div className="flex flex-wrap gap-1.5">
          {quick.map(p => (
            <span key={p} className="inline-flex items-center gap-1 rounded-full bg-gray-100 px-2.5 py-1 text-[12px]">
              {p}<button onClick={() => setQuick(q => q.filter(x => x !== p))} aria-label={`${p} 지우기`}><X size={11} /></button>
            </span>
          ))}
        </div>
        <div className="flex gap-2">
          <input value={quickDraft} onChange={e => setQuickDraft(e.target.value.slice(0, QUICK_TEXT_MAX))} placeholder="문구 추가" aria-label="자주 쓰는 문구 추가"
            className="min-w-0 flex-1 rounded-lg border border-gray-200 px-3 py-1.5" />
          <button disabled={!quickDraft.trim() || quick.length >= QUICK_MAX}
            onClick={() => { setQuick(q => Array.from(new Set([...q, quickDraft.trim()]))); setQuickDraft(""); }}
            className="shrink-0 rounded-lg bg-gray-900 px-3 text-white disabled:opacity-40">추가</button>
        </div>
      </section>
      <section className="space-y-1.5">
        <h3 className="font-bold text-gray-900">도배 방지</h3>
        <label className="flex items-center gap-2 text-gray-700">
          같은 사람이 연달아 보낼 수 있는 간격
          <select value={flood} onChange={e => setFlood(Number(e.target.value))} className="rounded border border-gray-200 px-1.5 py-0.5">
            {FLOOD_OPTIONS.map(s => <option key={s} value={s}>{s === 0 ? "끔" : `${s}초`}</option>)}
          </select>
        </label>
        <p className="text-[11px] text-gray-500">같은 내용은 30초 안에 다시 보낼 수 없어요.</p>
      </section>
      <button disabled={busy === "settings"} onClick={() => call("settings", { bannedWords: banned.split("\n"), quickPhrases: quick, floodSeconds: flood }, "설정을 저장했어요.")}
        className="h-11 w-full rounded-xl bg-brand-600 font-bold text-white disabled:opacity-40">설정 저장</button>

      <section className="space-y-1.5">
        <h3 className="font-bold text-gray-900">채팅 금지 중 <span className="text-[11px] font-normal text-gray-400">(이 방송)</span></h3>
        {state.room.mutes.length === 0 ? <p className="text-[12px] text-gray-400">없어요</p> : state.room.mutes.map(m => (
          <div key={m.userId} className="flex items-center gap-2 text-[12px]">
            <span className="min-w-0 flex-1 truncate" title={m.nickname}>{m.nickname}</span>
            <span className="shrink-0 whitespace-nowrap text-gray-500">{m.until === 0 ? "방송 끝까지" : `${Math.max(1, Math.ceil((m.until - now) / 60000))}분 남음`}</span>
            <button onClick={() => call("unmute", { userId: m.userId }, "채팅 금지를 풀었어요.")} className="rounded bg-gray-100 px-2 py-0.5">풀기</button>
          </div>
        ))}
      </section>
      <section className="space-y-1.5">
        <h3 className="font-bold text-gray-900">차단 목록 <span className="text-[11px] font-normal text-gray-400">({state.channel.blocked.length}/500, 모든 방송)</span></h3>
        {state.channel.blocked.length === 0 ? <p className="text-[12px] text-gray-400">없어요</p> : state.channel.blocked.map(b => (
          <div key={b.userId} className="flex items-center gap-2 text-[12px]">
            <span className="min-w-0 flex-1 truncate" title={b.nickname}>{b.nickname}</span>
            <button onClick={() => call("unblock", { userId: b.userId }, "차단을 풀었어요.")} className="rounded bg-gray-100 px-2 py-0.5">풀기</button>
          </div>
        ))}
      </section>
    </div>
  );
}

function StatsTab({ state }: { state: AdminState }) {
  const s = state.stats;
  return (
    <div className="min-h-0 flex-1 space-y-4 overflow-y-auto p-4">
      <div className="grid grid-cols-3 gap-2">
        {[["채팅 수", s.total], ["참여자 수", s.participants], ["가려진 수", s.hidden]].map(([label, value]) => (
          <div key={label as string} className="rounded-xl bg-gray-50 p-3 text-center">
            <p className="text-[20px] font-extrabold text-gray-900">{Number(value).toLocaleString()}</p>
            <p className="text-[11px] text-gray-500">{label}</p>
          </div>
        ))}
      </div>
      <div>
        <h3 className="mb-2 text-[13px] font-bold text-gray-900">많이 쓴 시청자</h3>
        {s.top.length === 0 ? <p className="text-[12px] text-gray-400">아직 없어요</p> : (
          <ol className="space-y-1">
            {s.top.map((t, i) => (
              <li key={`${t.userId}-${t.nickname}`} className="flex items-center gap-2 rounded-lg bg-white px-3 py-1.5 text-[12px] ring-1 ring-gray-100">
                <span className="w-4 font-bold text-brand-700">{i + 1}</span>
                <span className="flex-1 truncate">{t.nickname}</span>
                <span className="text-gray-500">{t.count}개</span>
              </li>
            ))}
          </ol>
        )}
      </div>
    </div>
  );
}
