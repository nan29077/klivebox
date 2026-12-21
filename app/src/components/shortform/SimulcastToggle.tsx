"use client";
// 자체 송출 → 내 YouTube 채널 동시 송출 스위치.
// 켜 두면 방송을 시작할 때 서비스가 내 채널에 YouTube 방송을 자동으로 만들고 같은 영상을 보내요(YouTube 채팅도 함께 모아요).
import { useRoomLinks } from "@/components/live/useHostRoom";
import { roomFetch } from "@/lib/live/roomClient";
import { useEffect, useState } from "react";
import { Switch } from "@/components/ui/Switch";

type State = {
  configured: boolean;
  enabled: boolean;
  youtube: { connected: boolean; channelTitle: string | null; envReady: boolean };
  last: { status: string; error: string | null; startedAt: string; youtubeUrl: string | null } | null;
};

export default function SimulcastToggle({ compact = false }: { compact?: boolean }) {
  const links = useRoomLinks();
  const [s, setS] = useState<State | null>(null);
  const [saving, setSaving] = useState(false);
  const [err, setErr] = useState("");
  useEffect(() => {
    roomFetch("/api/seller/simulcast", { cache: "no-store" })
      .then(async (r) => (r.ok ? setS(await r.json()) : setErr("동시 송출 설정을 불러오지 못했어요.")))
      .catch(() => setErr("동시 송출 설정을 불러오지 못했어요."));
  }, []);
  if (err) return <p className="text-[10px] text-gray-400">{err}</p>;
  if (!s) return null;
  const toggle = async () => {
    const next = !s.enabled;
    setSaving(true);
    setS({ ...s, enabled: next });
    try {
      const r = await roomFetch("/api/shortform/studio/setting", { method: "PUT", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ ytSimulcastEnabled: next }) });
      if (!r.ok) throw new Error();
    } catch {
      setS((p) => (p ? { ...p, enabled: !next } : p));
      setErr("저장하지 못했어요. 잠시 후 다시 시도해 주세요.");
    } finally {
      setSaving(false);
    }
  };
  return (
    <div className={"rounded-xl border border-rose-100 bg-white " + (compact ? "p-2.5" : "p-4")}>
      <div className="flex items-start gap-3">
        <div className="min-w-0 flex-1">
          <p className="text-[12px] font-bold text-gray-900">내 YouTube 채널로 동시 송출</p>
          <p className="mt-0.5 text-[10.5px] leading-relaxed text-gray-500">
            켜 두면 방송을 시작할 때 내 YouTube 채널에 방송이 자동으로 만들어지고 같은 영상이 함께 나가요. YouTube 채팅도 K LIVE BOX 채팅에 함께 보여요.
          </p>
        </div>
        <Switch checked={s.enabled} onChange={toggle} loading={saving} disabled={!s.youtube.connected && !s.enabled} label="YouTube 동시 송출" size="sm" />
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
      {!s.configured && s.enabled && <p className="mt-1 text-[10.5px] text-amber-700">동시 송출 서버를 준비 중이에요. 준비되면 자동으로 함께 송출돼요.</p>}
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
