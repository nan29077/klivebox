"use client";
// 라이브 미니 창 — 오른쪽 아래 라이브 버튼을 누르면 화면 가운데 카드형 창이 뜬다(모바일·PC 공통).
// [라이브 | 숏폼] 탭, 각 최대 5개. 큰 영상 카드를 좌우로 밀어(또는 이전·다음 버튼) 넘기고, 보고 있는 카드만 재생한다.
// 규칙: 라이브는 할인 회원이면 바로 재생, 비회원은 실제 라이브를 셀러 라이브 대문(가입 안내)으로 보낸다.
//       예시 라이브·숏폼은 누구나 재생. '크게 보기'는 전체 송출 화면(라이브·숏폼), '전체 보기'는 메뉴 페이지.
import { pickSellerAvatar } from "@/lib/defaults";
import Link from "next/link";
import { useCallback, useEffect, useRef, useState } from "react";
import { ArrowRight, ChevronLeft, ChevronRight, Clapperboard, Eye, Heart, Loader2, Maximize2, Radio, Volume2, VolumeX, X } from "lucide-react";
import IvsPlayer from "@/components/live/IvsPlayer";
import type { MallLiveView } from "@/lib/mall/live-types";
import MallDemoVideo, { isDemoVideo } from "./MallDemoVideo";
import { mallLiveCardHref } from "./MallLiveGrid";
import "./mall-mini-player.css";

type Short = {
  id: string;
  shareCode: string;
  title: string;
  videoUrl: string;
  coverUrl: string | null;
  viewCount: number;
  likeCount: number;
  seller: { name: string; logo?: string | null } | null;
  demo?: boolean;
};
type Tab = "live" | "shorts";
const LIMIT = 5;
const count = (n: number) => (n >= 10000 ? `${(n / 10000).toFixed(1).replace(/\.0$/, "")}만` : n.toLocaleString("ko-KR"));
const isDemoLive = (l: MallLiveView) => l.id.startsWith("demo-live-");

/**
 * site="main": K 라이브 박스 본 사이트 오른쪽 아래 라이브 버튼에서 연다(2026-11-23 라이브 메뉴 이동).
 * 본 사이트 라이브는 누구나 셀러 라이브 화면(/live/코드)에서 시청한다.
 */
export default function MallLiveMiniPlayer({ open, onClose, isMember: memberProp, site = "mall" }: { open: boolean; onClose: () => void; isMember: boolean; site?: "mall" | "main" }) {
  const main = site === "main";
  const isMember = main || memberProp;
  const liveHref = (l: MallLiveView, member: boolean) => (main ? (isDemoLive(l) ? "/live" : "/live/" + encodeURIComponent(l.code)) : mallLiveCardHref(l, member));
  const [tab, setTab] = useState<Tab>("live");
  const [lives, setLives] = useState<MallLiveView[] | null>(null);
  const [shorts, setShorts] = useState<Short[] | null>(null);
  const [idx, setIdx] = useState(0);
  const [muted, setMuted] = useState(true);
  const track = useRef<HTMLDivElement>(null);

  const load = useCallback(async () => {
    const [l, s] = await Promise.all([
      fetch("/api/mall/live", { cache: "no-store" }).then((r) => r.json()).catch(() => null),
      fetch("/api/shortform/mall", { cache: "no-store" }).then((r) => r.json()).catch(() => null),
    ]);
    setLives(Array.isArray(l?.lives) ? l.lives.slice(0, LIMIT) : []);
    setShorts(Array.isArray(s?.shorts) ? s.shorts.slice(0, LIMIT) : []);
  }, []);

  useEffect(() => {
    if (!open) return;
    load();
    const onKey = (e: KeyboardEvent) => e.key === "Escape" && onClose();
    window.addEventListener("keydown", onKey);
    const prev = document.body.style.overflow;
    document.body.style.overflow = "hidden";
    return () => {
      window.removeEventListener("keydown", onKey);
      document.body.style.overflow = prev;
    };
  }, [open, load, onClose]);

  const list: (MallLiveView | Short)[] | null = tab === "live" ? lives : shorts;
  const total = list?.length ?? 0;

  const goTo = useCallback((i: number) => {
    const el = track.current;
    if (!el) return;
    const slide = el.children[i] as HTMLElement | undefined;
    if (slide) el.scrollTo({ left: slide.offsetLeft - el.offsetLeft - (el.clientWidth - slide.clientWidth) / 2, behavior: "smooth" });
  }, []);

  // 모바일 손가락 스와이프(2026-11-23): 영상 위에서 밀어도 다음/이전 카드로 넘어가게 — 브라우저 기본 스크롤이 막혀도 확실히 넘긴다
  const touch = useRef<{ x: number; y: number; i: number } | null>(null);
  const onTouchStart = (e: React.TouchEvent) => {
    const t = e.touches[0];
    if (t) touch.current = { x: t.clientX, y: t.clientY, i: idx };
  };
  const onTouchEnd = (e: React.TouchEvent) => {
    const s = touch.current;
    touch.current = null;
    const t = e.changedTouches[0];
    if (!s || !t) return;
    const dx = t.clientX - s.x;
    const dy = t.clientY - s.y;
    if (Math.abs(dx) < 40 || Math.abs(dx) < Math.abs(dy) * 1.2) return;
    const n = track.current?.children.length ?? 0;
    const next = Math.max(0, Math.min(n - 1, s.i + (dx < 0 ? 1 : -1)));
    if (next !== s.i) goTo(next);
  };

  // 밀어서 멈춘 위치로 지금 보는 카드 계산
  const onScroll = () => {
    const el = track.current;
    if (!el || !el.children.length) return;
    const center = el.scrollLeft + el.clientWidth / 2;
    let best = 0;
    let dist = Infinity;
    Array.from(el.children).forEach((c, i) => {
      const s = c as HTMLElement;
      const d = Math.abs(s.offsetLeft - el.offsetLeft + s.clientWidth / 2 - center);
      if (d < dist) {
        dist = d;
        best = i;
      }
    });
    if (best !== idx) setIdx(best);
  };

  const changeTab = (t: Tab) => {
    setTab(t);
    setIdx(0);
    track.current?.scrollTo({ left: 0 });
  };

  if (!open) return null;

  const liveCount = lives?.length ?? 0;
  const bigHref = (item: MallLiveView | Short) =>
    tab === "live" ? liveHref(item as MallLiveView, isMember) : `/mall/live?tab=shorts&watch=${encodeURIComponent((item as Short).shareCode)}`;

  const media = (item: MallLiveView | Short, on: boolean) => {
    if (tab === "live") {
      const l = item as MallLiveView;
      const locked = !isMember && !isDemoLive(l);
      if (!on || locked)
        return (
          <>
            {l.thumbnail ? <img src={l.thumbnail} alt="" className="lmw-poster" /> : <div className="lmw-poster lmw-poster-empty"><Radio aria-hidden /></div>}
            {locked && on && (
              <div className="lmw-lock">
                <p>셀러 라이브 채널에서 시청할 수 있어요</p>
                <Link href={liveHref(l, false)} className="lmw-lock-btn" onClick={onClose}>
                  라이브 채널에서 보기
                </Link>
              </div>
            )}
          </>
        );
      return isDemoVideo(l.playbackUrl) ? (
        <MallDemoVideo key={l.code} src={l.playbackUrl} poster={l.thumbnail} muted={muted} title={l.title} />
      ) : (
        <IvsPlayer key={l.code} src={l.playbackUrl} muted={muted} title={l.title} />
      );
    }
    const s = item as Short;
    return on ? (
      <video key={s.id} className="lmw-video" src={s.videoUrl} poster={s.coverUrl ?? undefined} autoPlay loop playsInline muted={muted} title={s.title} />
    ) : s.coverUrl ? (
      <img src={s.coverUrl} alt="" className="lmw-poster" />
    ) : (
      <div className="lmw-poster lmw-poster-empty"><Clapperboard aria-hidden /></div>
    );
  };

  return (
    <div className="lmw-backdrop" onClick={onClose} role="presentation">
      <div className="lmw-card" role="dialog" aria-modal="true" aria-labelledby="lmw-title" onClick={(e) => e.stopPropagation()}>
        <div className="lmw-head">
          <span className="lmw-head-icon" aria-hidden>
            <Radio />
          </span>
          <h2 id="lmw-title">라이브 미리보기</h2>
          <button type="button" className="lmw-close" onClick={onClose} aria-label="닫기">
            <X />
          </button>
        </div>

        <div className="lmw-tabs" role="tablist" aria-label="라이브·숏폼 전환">
          <button type="button" role="tab" aria-selected={tab === "live"} className={"lmw-tab live" + (tab === "live" ? " active" : "")} onClick={() => changeTab("live")}>
            <i aria-hidden />
            라이브{liveCount ? ` ${liveCount}` : ""}
          </button>
          {/* 본 사이트(K 라이브 박스)는 라이브만 — 숏폼은 몰(K 브랜드몰) 화면이라 섞지 않는다(2026-11-24 사이트 분리) */}
          {!main && (
            <button type="button" role="tab" aria-selected={tab === "shorts"} className={"lmw-tab" + (tab === "shorts" ? " active" : "")} onClick={() => changeTab("shorts")}>
              숏폼
            </button>
          )}
        </div>

        <div className="lmw-body">
          {list === null ? (
            <div className="lmw-state">
              <Loader2 className="spin" aria-hidden />
              불러오는 중…
            </div>
          ) : total === 0 ? (
            <div className="lmw-state">
              {tab === "live" ? <Radio aria-hidden /> : <Clapperboard aria-hidden />}
              <strong>{tab === "live" ? "지금 방송 중인 라이브가 없어요" : "아직 올라온 숏폼이 없어요"}</strong>
              <span>전체 보기에서 셀러들을 둘러보세요.</span>
            </div>
          ) : (
            <div className="lmw-track" ref={track} onScroll={onScroll} onTouchStart={onTouchStart} onTouchEnd={onTouchEnd} data-testid="lmw-track">
              {list.map((item, i) => {
                const on = i === idx;
                const l = tab === "live" ? (item as MallLiveView) : null;
                const s = tab === "shorts" ? (item as Short) : null;
                const locked = !!l && !isMember && !isDemoLive(l);
                // 본 사이트의 예시 라이브: 갈 방송이 없어 "방송 준비 중", 프로필은 셀러샵 목록 (2026-11-24)
                const mainDemo = main && !!l && isDemoLive(l);
                const seller = l ? l.seller : s?.seller;
                return (
                  <article key={item.id} className={"lmw-slide" + (on ? " on" : "")} aria-current={on}>
                    <div className="lmw-media" onClick={() => !on && goTo(i)}>
                      {media(item, on)}
                      <div className="lmw-badges">
                        {l ? <em className="lmw-live">LIVE</em> : <em className="lmw-kind">숏폼</em>}
                        <span>
                          <Eye aria-hidden />
                          {count(l ? l.viewerCount : s!.viewCount)}
                        </span>
                        {(l ? isDemoLive(l) : s?.demo) && <span>예시</span>}
                      </div>
                      {on && !locked && (
                        <div className="lmw-tools">
                          <button type="button" onClick={() => setMuted((m) => !m)} aria-label={muted ? "소리 켜기" : "소리 끄기"}>
                            {muted ? <VolumeX /> : <Volume2 />}
                          </button>
                          {!mainDemo && (
                            <Link href={bigHref(item)} onClick={onClose} aria-label="크게 보기">
                              <Maximize2 />
                            </Link>
                          )}
                        </div>
                      )}
                    </div>
                    <div className="lmw-info">
                      <strong>{item.title}</strong>
                      {main && l && !isDemoLive(l) ? (
                        // 셀러 사진·이름 → 셀러 라이브 대문(구독·알림) (2026-11-24)
                        <Link href={"/live/" + encodeURIComponent(l.code)} className="lmw-seller" onClick={onClose} data-testid="lmw-seller-link" title="셀러 라이브 대문에서 구독·알림">
                          {/* eslint-disable-next-line @next/next/no-img-element */}<img src={seller?.logo || pickSellerAvatar((seller as { slug?: string } | undefined)?.slug || seller?.name || "seller")} alt="" />
                          <b>{seller?.name ?? "셀러"}</b>
                        </Link>
                      ) : mainDemo ? (
                        <Link href="/sellers" className="lmw-seller" onClick={onClose} data-testid="lmw-seller-link" title="셀러샵 둘러보기">
                          {/* eslint-disable-next-line @next/next/no-img-element */}<img src={seller?.logo || pickSellerAvatar((seller as { slug?: string } | undefined)?.slug || seller?.name || "seller")} alt="" />
                          <b>{seller?.name ?? "셀러"}</b>
                        </Link>
                      ) : (
                        <div className="lmw-seller">
                          {/* eslint-disable-next-line @next/next/no-img-element */}<img src={seller?.logo || pickSellerAvatar((seller as { slug?: string } | undefined)?.slug || seller?.name || "seller")} alt="" />
                          <b>{seller?.name ?? "셀러"}</b>
                        </div>
                      )}
                      <small>
                        {l ? `${count(l.viewerCount)}명 시청 중` : (
                          <>
                            조회 {count(s!.viewCount)} · <Heart aria-hidden /> {count(s!.likeCount)}
                          </>
                        )}
                      </small>
                      {on && !locked && (mainDemo ? (
                        <span className="lmw-big is-idle" aria-disabled="true" data-testid="lmw-big-idle">
                          <Radio aria-hidden />
                          방송 준비 중
                        </span>
                      ) : (
                        <Link href={bigHref(item)} className="lmw-big" onClick={onClose}>
                          <Maximize2 aria-hidden />
                          크게 보기
                        </Link>
                      ))}
                    </div>
                  </article>
                );
              })}
            </div>
          )}
        </div>

        <div className="lmw-foot">
          <Link href={tab === "live" ? (main ? "/live" : "/mall/lives") : "/mall/shorts"} className="lmw-all" onClick={onClose}>
            전체 보기
            <ArrowRight aria-hidden />
          </Link>
          {total > 0 && (
            <div className="lmw-nav">
              <span className="lmw-pos">
                {idx + 1} / {total}
              </span>
              <button type="button" onClick={() => goTo(Math.max(0, idx - 1))} disabled={idx === 0} aria-label="이전 영상">
                <ChevronLeft />
              </button>
              <button type="button" onClick={() => goTo(Math.min(total - 1, idx + 1))} disabled={idx >= total - 1} aria-label="다음 영상">
                <ChevronRight />
              </button>
            </div>
          )}
        </div>
      </div>
    </div>
  );
}
