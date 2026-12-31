"use client";

import {
  createContext, useContext, useEffect, useLayoutEffect, useMemo, useRef, useState,
  type ReactNode, type RefObject,
} from "react";
import { createPortal } from "react-dom";

type Active = { id: string; container: HTMLDivElement; host: HTMLElement | null; preview: boolean };
type Entry = {
  prepare: (code: string, liveId: string) => void;
  take: (code: string) => Promise<Response | null> | undefined;
  mount: (host: HTMLElement, id: string, preview: boolean, node: ReactNode) => void;
  detach: (host: HTMLElement) => void;
};
const Context = createContext<Entry | null>(null);
export const useLiveEntry = () => useContext(Context);
export const detailUrl = (code: string) => `/api/live?mode=detail&code=${encodeURIComponent(code)}`;

// 연결된 DOM 사이에서 옮겨야 브라우저가 iframe의 문서와 영상 버퍼를 유지한다.
function move(parent: HTMLElement, child: HTMLElement) {
  if (child.parentElement === parent) return;
  const target = parent as HTMLElement & { moveBefore?: (child: Node, before: Node | null) => void };
  if (child.isConnected && target.isConnected && target.moveBefore) {
    target.moveBefore(child, null);
  } else {
    parent.appendChild(child);
  }
}

// 대문 → 시청 주소 전환 중에도 플레이어의 React 트리와 SDK 인스턴스를 유지한다.
// 클릭한 방송만 짧게 보관한다. 다른 방송, 뒤로가기, 휴식, 녹화는 새로 판정한다.
export function LiveEntryProvider({ children }: { children: ReactNode }) {
  const parking = useRef<HTMLDivElement>(null);
  const active = useRef<Active | null>(null);
  const [portal, setPortal] = useState<ReactNode>(null);
  const entry = useMemo(() => {
    type Pending = { code: string; liveId: string; receivedAt?: number; detail?: Promise<Response | null> };
    let pending: Pending | undefined;
    let timer: ReturnType<typeof setTimeout> | undefined;
    const release = () => {
      active.current?.container.remove();
      active.current = null;
      setPortal(null);
    };
    const clear = () => {
      clearTimeout(timer);
      pending = undefined;
      if (active.current && !active.current.host) release();
    };
    return {
      prepare(code: string, liveId: string) {
        if (pending?.liveId === liveId && pending.detail && !pending.receivedAt) return;
        clear();
        const request: Pending = { code, liveId };
        pending = request;
        request.detail = fetch(detailUrl(code), { cache: "no-store" })
          .then(response => {
            request.receivedAt = Date.now();
            return response.ok ? response : null;
          }).catch(() => null);
        // 대문이 화면에 남아 있는 동안에는 전환 시간이 길어져도 같은 재생 연결을 넘긴다.
        timer = setTimeout(() => {
          if (pending === request) request.detail = undefined;
        }, 30000);
      },
      take(code: string) {
        if (pending?.code !== code) return;
        const detail = pending.detail;
        pending.detail = undefined;
        // 요청 중인 조회는 중복 실행하지 않는다. 이미 도착한 결과만 수신 시각 기준으로 만료한다.
        return pending.receivedAt && Date.now() - pending.receivedAt >= 4000 ? undefined : detail;
      },
      mount(host: HTMLElement, id: string, preview: boolean, node: ReactNode) {
        if (!active.current || active.current.id !== id) {
          active.current?.container.remove();
          const container = document.createElement("div");
          container.className = "absolute inset-0";
          active.current = { id, container, host, preview };
        }
        const current = active.current;
        current.host = host;
        current.preview = preview;
        move(host, current.container);
        setPortal(createPortal(node, current.container, id));
        if (!preview) clear();
      },
      detach(host: HTMLElement) {
        const current = active.current;
        if (!current || current.host !== host) return;
        const canMove = !current.container.querySelector("iframe") || (parking.current && "moveBefore" in parking.current);
        if (canMove && current.preview && pending && current.id.startsWith(pending.liveId + ":") && parking.current) {
          clearTimeout(timer);
          timer = setTimeout(clear, 15000);
          current.host = null;
          move(parking.current, current.container);
        } else release();
      },
      dispose() { clearTimeout(timer); pending = undefined; },
    };
  }, []);
  useEffect(() => () => entry.dispose(), [entry]);
  return (
    <Context.Provider value={entry}>
      {children}
      <div ref={parking} aria-hidden className="fixed -left-[200vw] top-0 h-px w-px overflow-hidden pointer-events-none" />
      {portal}
    </Context.Provider>
  );
}

export function EntryPlayer({ id, preview = false, children }: { id: string; preview?: boolean; children: ReactNode }) {
  const entry = useLiveEntry();
  const host = useRef<HTMLDivElement>(null);
  useLayoutEffect(() => {
    if (!entry || !host.current) return;
    const el = host.current;
    return () => entry.detach(el);
  }, [entry, id]);
  useLayoutEffect(() => {
    if (host.current) entry?.mount(host.current, id, preview, children);
  }, [entry, id, preview, children]);
  return entry ? <div ref={host} className="absolute inset-0" /> : <>{children}</>;
}

export function youtubeEmbedUrl(url: string) {
  const match = url.match(/(?:youtube\.com\/(?:watch\?(?:[^#]*&)?v=|live\/|embed\/)|youtu\.be\/)([\w-]+)/);
  return match ? `https://www.youtube-nocookie.com/embed/${match[1]}?enablejsapi=1&autoplay=1&mute=0&rel=0&modestbranding=1&iv_load_policy=3&playsinline=1` : null;
}

export function EntryYouTube({ src, title, frame }: {
  src: string; title: string; frame?: RefObject<HTMLIFrameElement | null>;
}) {
  // 미리보기의 음소거는 주소를 다시 쓰지 않고 시청 화면이 열릴 때 해제한다.
  const [initialUrl] = useState(() => frame ? src : src.replace("mute=0", "mute=1"));
  useEffect(() => {
    const el = frame?.current;
    if (!el) return;
    const subscribe = () => el.contentWindow?.postMessage(JSON.stringify({ event: "listening", id: 1, channel: "widget" }), "https://www.youtube-nocookie.com");
    if (initialUrl !== src) {
      el.contentWindow?.postMessage(JSON.stringify({ event: "command", func: "unMute", args: [] }), "https://www.youtube-nocookie.com");
    }
    el.addEventListener("load", subscribe);
    subscribe();
    return () => el.removeEventListener("load", subscribe);
  }, [frame, initialUrl, src]);
  return <iframe ref={frame} src={initialUrl} title={title} className="absolute inset-0 h-full w-full"
    style={{ pointerEvents: frame ? undefined : "none" }}
    allow="accelerometer; autoplay; clipboard-write; encrypted-media; gyroscope; picture-in-picture" allowFullScreen />;
}
