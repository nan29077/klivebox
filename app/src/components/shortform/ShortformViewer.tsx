"use client";
// 숏폼 전체 화면 보기 — 위로 넘기며 보는 세로 피드(셀러샵·몰 공용).
// 화면에 보이는 영상만 재생하고, 조회·끝까지 봄·시청 시간·상품 클릭을 기록한다.
import { pickSellerAvatar } from "@/lib/defaults";
import { useCallback, useEffect, useRef, useState } from "react";
import { ChevronDown, ChevronUp, Heart, Share2, ShoppingBag, Volume2, VolumeX, X } from "lucide-react";
import type { ShortFormCard, ShortFormProductView } from "@/lib/shortform/server";

const won = (n: number) => `${Math.round(n).toLocaleString("ko-KR")}원`;
const compact = (n: number) => (n >= 10000 ? `${(n / 10000).toFixed(1).replace(/\.0$/, "")}만` : n.toLocaleString("ko-KR"));

function send(body: Record<string, unknown>) {
  try {
    const data = JSON.stringify(body);
    if (navigator.sendBeacon) navigator.sendBeacon("/api/shortform/event", new Blob([data], { type: "application/json" }));
    else fetch("/api/shortform/event", { method: "POST", headers: { "Content-Type": "application/json" }, body: data, keepalive: true });
  } catch {}
}

export type ShortformBuyHandler = (short: ShortFormCard, product: ShortFormProductView) => void;

export default function ShortformViewer({
  items,
  initialIndex = 0,
  onClose,
  onBuy,
  shareUrl,
  accent = "#0050c8",
  priceLabel,
  topSlot,
  embedded = false,
}: {
  items: ShortFormCard[];
  initialIndex?: number;
  onClose?: () => void;
  onBuy: ShortformBuyHandler;
  /** 숏폼별 공유 주소 */
  shareUrl: (s: ShortFormCard) => string;
  accent?: string;
  /** 상품 가격 표시를 바꿀 때(몰 회원가 등) */
  priceLabel?: (p: ShortFormProductView) => { price: number; list?: number | null; badge?: string | null };
  /** 위쪽에 덧붙일 영역(라이브│숏폼 탭 등) */
  topSlot?: React.ReactNode;
  /** 페이지 자체로 쓰면 true(닫기 대신 뒤로) */
  embedded?: boolean;
}) {
  const scroller = useRef<HTMLDivElement>(null);
  const [active, setActive] = useState(Math.min(Math.max(0, initialIndex), Math.max(0, items.length - 1)));
  const [muted, setMuted] = useState(true);
  const [liked, setLiked] = useState<Record<string, { on: boolean; count: number }>>({});
  const [toast, setToast] = useState("");

  // 처음 위치로 스크롤
  useEffect(() => {
    const el = scroller.current?.children[active] as HTMLElement | undefined;
    el?.scrollIntoView({ block: "start" });
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  // 화면에 가장 많이 보이는 숏폼을 활성으로
  useEffect(() => {
    const root = scroller.current;
    if (!root) return;
    const io = new IntersectionObserver(
      (entries) => {
        for (const e of entries) if (e.isIntersecting && e.intersectionRatio > 0.6) setActive(Number((e.target as HTMLElement).dataset.index));
      },
      { root, threshold: [0.6] },
    );
    Array.from(root.children).forEach((c) => io.observe(c));
    return () => io.disconnect();
  }, [items.length]);

  // 키보드 ↑↓ · ESC
  const go = useCallback(
    (d: number) => {
      const next = Math.max(0, Math.min(items.length - 1, active + d));
      (scroller.current?.children[next] as HTMLElement | undefined)?.scrollIntoView({ behavior: "smooth", block: "start" });
    },
    [active, items.length],
  );
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (e.key === "ArrowDown") (e.preventDefault(), go(1));
      if (e.key === "ArrowUp") (e.preventDefault(), go(-1));
      if (e.key === "Escape" && onClose) onClose();
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [go, onClose]);

  useEffect(() => {
    if (!toast) return;
    const t = setTimeout(() => setToast(""), 2000);
    return () => clearTimeout(t);
  }, [toast]);

  const toggleLike = async (s: ShortFormCard) => {
    const cur = liked[s.id] ?? { on: false, count: s.likeCount };
    const next = { on: !cur.on, count: Math.max(0, cur.count + (cur.on ? -1 : 1)) };
    setLiked((m) => ({ ...m, [s.id]: next }));
    try {
      const r = await fetch("/api/shortform/like", { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ id: s.id, like: next.on }) });
      const d = await r.json();
      if (r.ok && typeof d.count === "number") setLiked((m) => ({ ...m, [s.id]: { on: next.on, count: d.count } }));
    } catch {}
  };

  const share = async (s: ShortFormCard) => {
    const url = shareUrl(s);
    try {
      if (navigator.share) await navigator.share({ title: s.title, url });
      else {
        await navigator.clipboard.writeText(url);
        setToast("링크를 복사했어요");
      }
    } catch {}
  };

  return (
    <div className={(embedded ? "relative h-[100dvh]" : "fixed inset-0 z-[80]") + " bg-black text-white"} role="dialog" aria-label="숏폼 보기">
      <div className="pointer-events-none absolute inset-x-0 top-0 z-20 flex items-start justify-between gap-2 p-3">
        <div className="pointer-events-auto">{topSlot}</div>
        {onClose && (
          <button type="button" onClick={onClose} className="pointer-events-auto grid h-10 w-10 place-items-center rounded-full bg-black/40 backdrop-blur" aria-label="닫기">
            <X className="h-5 w-5" />
          </button>
        )}
      </div>
      <div ref={scroller} className="mx-auto h-full max-w-[480px] snap-y snap-mandatory overflow-y-scroll [scrollbar-width:none]">
        {items.map((s, i) => (
          <Slide
            key={s.id}
            s={s}
            index={i}
            active={i === active}
            near={Math.abs(i - active) <= 1}
            muted={muted}
            onMute={() => setMuted((m) => !m)}
            like={liked[s.id] ?? { on: false, count: s.likeCount }}
            onLike={() => toggleLike(s)}
            onShare={() => share(s)}
            onBuy={(p) => {
              send({ id: s.id, type: "click", itemId: p.itemId });
              onBuy(s, p);
            }}
            accent={accent}
            priceLabel={priceLabel}
          />
        ))}
      </div>
      <div className="absolute right-4 top-1/2 z-20 hidden -translate-y-1/2 flex-col gap-2 md:flex">
        <button type="button" onClick={() => go(-1)} disabled={active === 0} className="grid h-11 w-11 place-items-center rounded-full bg-white/15 disabled:opacity-30" aria-label="이전 숏폼">
          <ChevronUp />
        </button>
        <button type="button" onClick={() => go(1)} disabled={active >= items.length - 1} className="grid h-11 w-11 place-items-center rounded-full bg-white/15 disabled:opacity-30" aria-label="다음 숏폼">
          <ChevronDown />
        </button>
      </div>
      {toast && <div className="absolute bottom-24 left-1/2 z-30 -translate-x-1/2 rounded-full bg-black/80 px-4 py-2 text-sm">{toast}</div>}
    </div>
  );
}

function Slide({
  s, index, active, near, muted, onMute, like, onLike, onShare, onBuy, accent, priceLabel,
}: {
  s: ShortFormCard; index: number; active: boolean; near: boolean; muted: boolean; onMute: () => void;
  like: { on: boolean; count: number }; onLike: () => void; onShare: () => void; onBuy: (p: ShortFormProductView) => void;
  accent: string; priceLabel?: (p: ShortFormProductView) => { price: number; list?: number | null; badge?: string | null };
}) {
  const video = useRef<HTMLVideoElement>(null);
  const [t, setT] = useState(0);
  const [paused, setPaused] = useState(false);
  const watch = useRef({ start: 0, viewed: false, completed: false });

  useEffect(() => {
    const v = video.current;
    if (!v) return;
    if (active) {
      v.currentTime = 0;
      v.muted = muted;
      v.play().catch(() => {
        v.muted = true;
        v.play().catch(() => {});
      });
      setPaused(false);
      watch.current = { start: Date.now(), viewed: false, completed: false };
      const timer = setTimeout(() => {
        if (!watch.current.viewed) {
          watch.current.viewed = true;
          send({ id: s.id, type: "view" });
        }
      }, 1000);
      return () => {
        clearTimeout(timer);
        const secs = (Date.now() - watch.current.start) / 1000;
        if (watch.current.viewed && secs > 1) send({ id: s.id, type: "watch", seconds: Math.round(secs) });
        v.pause();
      };
    }
    v.pause();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [active]);
  useEffect(() => {
    if (video.current) video.current.muted = muted;
  }, [muted]);

  const onTime = () => {
    const v = video.current;
    if (!v) return;
    setT(v.currentTime);
    if (!watch.current.completed && v.duration && v.currentTime >= v.duration - 0.35) {
      watch.current.completed = true;
      send({ id: s.id, type: "complete" });
    }
  };
  const highlighted = s.products.filter((p) => p.showAtSec != null && t >= p.showAtSec).map((p) => p.itemId).slice(-1)[0];

  return (
    <section data-index={index} className="relative h-[100dvh] w-full snap-start overflow-hidden bg-black">
      <video
        ref={video}
        src={near ? s.videoUrl : undefined}
        poster={s.coverUrl ?? undefined}
        className="absolute inset-0 h-full w-full object-cover"
        playsInline
        loop
        muted={muted}
        preload={near ? "auto" : "none"}
        onTimeUpdate={onTime}
        onClick={() => {
          const v = video.current;
          if (!v) return;
          if (v.paused) (v.play().catch(() => {}), setPaused(false));
          else (v.pause(), setPaused(true));
        }}
      />
      {paused && <div className="pointer-events-none absolute inset-0 grid place-items-center text-sm text-white/80">일시정지 · 화면을 누르면 다시 재생돼요</div>}
      <div className="pointer-events-none absolute inset-x-0 top-0 h-28 bg-gradient-to-b from-black/50 to-transparent" />
      <div className="pointer-events-none absolute inset-x-0 bottom-0 h-[55%] bg-gradient-to-t from-black/85 via-black/40 to-transparent" />

      {/* 오른쪽 버튼 */}
      <div className="absolute bottom-48 right-3 z-10 flex flex-col items-center gap-4">
        <button type="button" onClick={onLike} className="flex flex-col items-center gap-1 text-[11px]" aria-pressed={like.on} aria-label="좋아요">
          <span className="grid h-11 w-11 place-items-center rounded-full bg-black/35 backdrop-blur">
            <Heart className={"h-6 w-6 " + (like.on ? "fill-rose-500 text-rose-500" : "")} />
          </span>
          {compact(like.count)}
        </button>
        <button type="button" onClick={onShare} className="flex flex-col items-center gap-1 text-[11px]" aria-label="공유하기">
          <span className="grid h-11 w-11 place-items-center rounded-full bg-black/35 backdrop-blur">
            <Share2 className="h-5 w-5" />
          </span>
          공유
        </button>
        <button type="button" onClick={onMute} className="flex flex-col items-center gap-1 text-[11px]" aria-label={muted ? "소리 켜기" : "소리 끄기"}>
          <span className="grid h-11 w-11 place-items-center rounded-full bg-black/35 backdrop-blur">{muted ? <VolumeX className="h-5 w-5" /> : <Volume2 className="h-5 w-5" />}</span>
          {muted ? "소리 켜기" : "소리 끄기"}
        </button>
      </div>

      {/* 아래 정보·상품 */}
      <div className="absolute inset-x-0 bottom-0 z-10 p-4 pb-[max(16px,env(safe-area-inset-bottom))]">
        {s.seller && (
          <div className="mb-2 flex items-center gap-2">
            <span className="grid h-8 w-8 place-items-center overflow-hidden rounded-full bg-white/20 text-xs font-bold ring-1 ring-white/60">
              {/* 로고가 없으면 캐릭터 이미지 */}
              {/* eslint-disable-next-line @next/next/no-img-element */}
              <img src={s.seller.logo || pickSellerAvatar(s.seller.slug || s.seller.name)} alt="" className="h-full w-full object-cover" />
            </span>
            <span className="text-sm font-semibold">{s.seller.name}</span>
            {s.demo && <span className="rounded bg-white/85 px-1.5 py-0.5 text-[10px] font-bold text-gray-700">예시</span>}
          </div>
        )}
        <p className="line-clamp-2 pr-16 text-[15px] font-bold leading-snug">{s.title}</p>
        <p className="mt-1 text-[11px] text-white/60">조회 {compact(s.viewCount)}</p>
        {s.products.length > 0 && (
          <div className="mt-3 flex snap-x gap-2 overflow-x-auto pb-1 [scrollbar-width:none]">
            {s.products.map((p) => {
              const label = priceLabel ? priceLabel(p) : { price: p.salePrice, list: p.discountRate > 0 ? p.price : null, badge: p.discountRate > 0 ? `숏폼 ${p.discountRate}%` : null };
              const on = highlighted === p.itemId;
              return (
                <button
                  key={p.itemId}
                  type="button"
                  onClick={() => onBuy(p)}
                  disabled={p.soldOut}
                  aria-label={`${p.name} ${p.soldOut ? "품절" : "구매하기"} — ${won(label.price)}`}
                  className={
                    "flex w-[78%] max-w-[300px] shrink-0 snap-start items-center gap-2.5 rounded-xl bg-white p-2 text-left text-gray-900 shadow transition " +
                    (on ? "ring-2 ring-offset-2 ring-offset-black" : "") +
                    (p.soldOut ? " opacity-60" : "")
                  }
                  style={on ? ({ ["--tw-ring-color" as string]: accent } as React.CSSProperties) : undefined}
                >
                  <span className="h-14 w-14 shrink-0 overflow-hidden rounded-lg bg-gray-100">
                    {p.thumbnail && (
                      // eslint-disable-next-line @next/next/no-img-element
                      <img src={p.thumbnail} alt="" className="h-full w-full object-cover" />
                    )}
                  </span>
                  <span className="min-w-0 flex-1">
                    <span className="line-clamp-1 text-[12.5px] font-semibold">{p.name}</span>
                    <span className="mt-0.5 flex items-baseline gap-1.5">
                      {label.badge && <b className="text-[12px] text-rose-600">{label.badge}</b>}
                      <b className="text-[14px]">{won(label.price)}</b>
                      {label.list ? <s className="text-[11px] text-gray-400">{won(label.list)}</s> : null}
                    </span>
                  </span>
                  <span className="grid h-9 w-9 shrink-0 place-items-center rounded-full text-white" style={{ backgroundColor: accent }} aria-hidden>
                    <ShoppingBag className="h-4 w-4" />
                  </span>
                  {p.soldOut && <span className="sr-only">품절</span>}
                </button>
              );
            })}
          </div>
        )}
      </div>
    </section>
  );
}
