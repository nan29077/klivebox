"use client";
// 자체 송출 → 내 YouTube 채널 연동 스위치. 생성 화면과 방송 카드의 [송출 설정]에서 함께 쓴다.
// 동시 송출 서버가 있으면: 방송을 시작할 때 서비스가 내 채널에 YouTube 방송을 만들고 같은 영상을 보낸다.
// 없으면: 셀러가 프리즘·OBS에서 YouTube 로도 직접 보내는 방송을 찾아 채팅만 서로 잇는다.
import { useHostRoom, useRoomLinks } from "@/components/live/useHostRoom";
import { roomFetch } from "@/lib/live/roomClient";
import { useEffect, useRef, useState } from "react";
import { Switch } from "@/components/ui/Switch";

type State = {
  chatLinked: boolean | null; // 방송 중일 때만 값이 있다
  configured: boolean;
  enabled: boolean;
  youtube: { connected: boolean; channelTitle: string | null; envReady: boolean };
  last: { status: string; error: string | null; startedAt: string; youtubeUrl: string | null } | null;
};

export default function SimulcastToggle({ compact = false, liveId, onChanged }: { compact?: boolean; liveId?: string; onChanged?: () => void }) {
  const links = useRoomLinks();
  const hostRoom = useHostRoom();
  const [s, setS] = useState<State | null>(null);
  const [saving, setSaving] = useState(false);
  const [err, setErr] = useState("");
  useEffect(() => {
    let stopped = false;
    const load = (first: boolean) =>
      roomFetch("/api/seller/simulcast" + (liveId ? "?liveId=" + encodeURIComponent(liveId) : ""), { cache: "no-store" })
        .then(async (r) => {
          if (!r.ok) throw new Error();
          const next: State = await r.json();
          // 다시 읽을 때 방금 누른 스위치는 건드리지 않는다
          if (!stopped) setS((p) => (p && !first ? { ...next, enabled: p.enabled } : next));
        })
        .catch(() => { if (first && !stopped) setErr("YouTube 연동 설정을 불러오지 못했어요."); });
    void load(true);
    // 방송 중에는 YouTube 채팅과 이어졌는지 10초마다 확인한다
    const timer = liveId ? setInterval(() => void load(false), 10000) : undefined;
    return () => { stopped = true; clearInterval(timer); };
  }, [liveId]);
  // 채팅방과 이어지거나 끊기면 방송 카드의 표시도 바로 맞춘다
  const linked = s?.chatLinked ?? null;
  const lastLinked = useRef<boolean | null>(null);
  useEffect(() => {
    if (lastLinked.current !== null && linked !== null && lastLinked.current !== linked) onChanged?.();
    lastLinked.current = linked;
  }, [linked, onChanged]);
  if (!s) return err ? <p className="text-[10px] text-gray-400">{err}</p> : null;
  const toggle = async () => {
    const next = !s.enabled;
    setSaving(true);
    setErr("");
    setS({ ...s, enabled: next });
    try {
      const r = await roomFetch("/api/seller/simulcast", { method: "PUT", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ enabled: next }) });
      if (!r.ok) throw new Error();
      onChanged?.();
    } catch {
      setS((p) => (p ? { ...p, enabled: !next } : p));
      setErr("저장하지 못했어요. 잠시 후 다시 시도해 주세요.");
    } finally {
      setSaving(false);
    }
  };
  return (
    <div data-testid="youtube-link" className={"rounded-xl border border-rose-100 bg-white break-keep " + (compact ? "p-2.5" : "p-4")}>
      <div className="flex items-start gap-3">
        <div className="min-w-0 flex-1">
          <p className="text-[12px] font-bold text-gray-900">{s.configured ? "내 YouTube 채널로 동시 송출" : "내 YouTube 방송과 채팅 잇기"}</p>
          <p className="mt-0.5 text-[10.5px] leading-relaxed text-gray-500">
            {s.configured
              ? "켜 두면 방송을 시작할 때 내 YouTube 채널에 방송이 자동으로 만들어지고 같은 영상이 함께 나가요. YouTube 채팅도 K LIVE BOX 채팅에 함께 보여요."
              : "프리즘·OBS에서 YouTube로도 직접 송출해 주세요. 켜 두면 YouTube 채팅이 우리 채팅에 함께 보이고, 우리 채팅도 YouTube 채팅으로 올라가요."}
          </p>
        </div>
        <Switch checked={s.enabled} onChange={toggle} loading={saving} disabled={!s.youtube.connected && !s.enabled} label="YouTube 연동" size="sm" />
      </div>
      {!s.youtube.connected ? (
        <p className="mt-2 text-[10.5px] text-amber-700">
          먼저 YouTube 채널을 연결해 주세요.{" "}
          {s.youtube.envReady && (
            <a href={links.connect("/api/auth/youtube/connect")} className="font-bold underline">
              YouTube 채널 연결하기
            </a>
          )}
        </p>
      ) : (
        <p className="mt-2 text-[10.5px] text-gray-500">연결된 채널: {s.youtube.channelTitle || "YouTube 채널"} · 채널에서 라이브 스트리밍이 사용 설정돼 있어야 해요.</p>
      )}
      <p className="mt-1 text-[10.5px] text-amber-700">
        {s.configured
          ? "프리즘·OBS에서는 YouTube로 따로 보내지 마세요. 함께 쓰면 YouTube 방송이 두 개 생겨요."
          : "지금은 이 스위치를 켜도 영상이 YouTube로 자동으로 나가지 않아요."}
        {hostRoom && !s.configured && " 방송실마다 따로 켜요. YouTube로 함께 보내는 방송실에서만 켜 주세요."}
      </p>
      {liveId && s.enabled && s.youtube.connected && s.chatLinked !== null && (
        <p role="status" data-testid="youtube-chat-state" className={"mt-1.5 flex items-center gap-1.5 text-[11px] font-bold " + (s.chatLinked ? "text-green-700" : "text-gray-600")}>
          <span className={"h-2 w-2 shrink-0 rounded-full " + (s.chatLinked ? "bg-green-500" : "animate-pulse bg-gray-300")} />
          {s.chatLinked ? "YouTube 채팅과 이어졌어요" : "YouTube 방송을 찾는 중이에요(최대 1분)"}
        </p>
      )}
      {err && <p className="mt-1 text-[10.5px] text-rose-600">{err}</p>}
      {s.last && (
        <p className={"mt-1 text-[10.5px] " + (s.last.status === "FAILED" ? "text-rose-600" : "text-gray-500")}>
          최근 동시 송출: {s.last.status === "LIVE" ? "송출 중" : s.last.status === "STARTING" ? "준비 중" : s.last.status === "ENDED" ? "종료" : "실패"}
          {s.last.error && s.last.status === "FAILED" ? ` — ${s.last.error}` : ""}
          {s.last.youtubeUrl && (
            <>
              {" · "}
              <a href={s.last.youtubeUrl} target="_blank" rel="noopener noreferrer" className="underline">
                YouTube에서 보기
              </a>
            </>
          )}
        </p>
      )}
    </div>
  );
}
