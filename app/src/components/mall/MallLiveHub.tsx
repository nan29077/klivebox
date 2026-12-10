"use client";
import { pickSellerAvatar } from "@/lib/defaults";
import Link from "next/link";
import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import {
  ArrowDown,
  ArrowUp,
  ArrowUpDown,
  ChevronLeft,
  ChevronRight,
  Eye,
  Loader2,
  Maximize2,
  MessageCircle,
  Pause,
  Play,
  Radio,
  RefreshCw,
  Search,
  Share2,
  Volume2,
  VolumeX,
  X,
} from "lucide-react";
import IvsPlayer, { type IvsPlayerHandle } from "@/components/live/IvsPlayer";
import MallDemoVideo, { isDemoVideo } from "./MallDemoVideo";
import MallLogo from "./MallLogo";
import MallLiveShortSwitch from "./MallLiveShortSwitch";
import ProductCard from "./ProductCard";
import {
  nextLiveIndex,
  type MallLiveFeed,
  type MallLiveView,
} from "@/lib/mall/live-types";
import type { MallProductView } from "@/lib/mall/types";
const GUIDE = "brandmall-live-swipe-guide";
function clock(iso: string | null) {
  return iso
    ? new Date(iso).toLocaleTimeString("ko-KR", {
        hour: "2-digit",
        minute: "2-digit",
        hour12: false,
        timeZone: "Asia/Seoul",
      })
    : "";
}
export default function MallLiveHub({
  initial,
  initialCode = "",
  suggestions = [],
  rate = 0,
}: {
  initial: MallLiveFeed;
  initialCode?: string;
  suggestions?: MallProductView[];
  rate?: number;
}) {
  const [feed, setFeed] = useState(initial),
    [busy, setBusy] = useState(false),
    [desktop, setDesktop] = useState<boolean | null>(null);
  const [activeCode, setActiveCode] = useState(
      initialCode || initial.lives[0]?.code || "",
    ),
    [query, setQuery] = useState(""),
    [category, setCategory] = useState("");
  const [muted, setMuted] = useState(true),
    [armed, setArmed] = useState(false),
    [playing, setPlaying] = useState(false),
    [paused, setPaused] = useState(false),
    [guide, setGuide] = useState(false),
    [toast, setToast] = useState("");
  const player = useRef<IvsPlayerHandle>(null),
    scroll = useRef<HTMLDivElement>(null),
    stage = useRef<HTMLDivElement>(null);
  const categories = useMemo(
    () => [...new Set(feed.lives.map((l) => l.seller.category))],
    [feed.lives],
  );
  const filtered = useMemo(
    () =>
      feed.lives.filter(
        (l) =>
          (!category || l.seller.category === category) &&
          (!query.trim() ||
            (l.title + " " + l.seller.name + " " + l.seller.category)
              .toLocaleLowerCase()
              .includes(query.trim().toLocaleLowerCase())),
      ),
    [feed.lives, category, query],
  );
  const index = Math.max(
      0,
      filtered.findIndex((l) => l.code === activeCode),
    ),
    current = filtered[index];
  const codes = filtered.map((l) => l.code).join(",");
  useEffect(() => {
    const m = matchMedia("(min-width:768px)");
    const sync = () => setDesktop(m.matches);
    sync();
    m.addEventListener("change", sync);
    return () => m.removeEventListener("change", sync);
  }, []);
  useEffect(() => {
    if (current && current.code !== activeCode) setActiveCode(current.code);
    setPlaying(false);
    setPaused(false);
  }, [current?.code]);
  const refresh = useCallback(async () => {
    if (document.visibilityState === "hidden") return;
    setBusy(true);
    try {
      const r = await fetch("/api/mall/live", { cache: "no-store" });
      const next = await r.json();
      if (!r.ok) {
        setFeed((old) => ({ ...old, unavailable: true }));
        return;
      }
      setFeed(next);
    } catch {
      setFeed((old) => ({ ...old, unavailable: true }));
    } finally {
      setBusy(false);
    }
  }, []);
  useEffect(() => {
    let pending = false;
    const run = async () => {
      if (pending) return;
      pending = true;
      try {
        await refresh();
      } finally {
        pending = false;
      }
    };
    const t = setInterval(run, 15000);
    const visible = () => {
      if (document.visibilityState === "visible") {
        run();
        player.current?.play();
      } else player.current?.pause();
    };
    document.addEventListener("visibilitychange", visible);
    return () => {
      clearInterval(t);
      document.removeEventListener("visibilitychange", visible);
    };
  }, [refresh]);
  useEffect(() => {
    if (desktop !== false || !scroll.current) return;
    const root = scroll.current;
    const observer = new IntersectionObserver(
      (entries) => {
        const best = entries
          .filter((x) => x.isIntersecting && x.intersectionRatio >= 0.6)
          .sort((a, b) => b.intersectionRatio - a.intersectionRatio)[0];
        if (best) {
          setActiveCode((best.target as HTMLElement).dataset.code || "");
          setPaused(false);
        }
      },
      { root, threshold: [0.6, 0.8] },
    );
    root
      .querySelectorAll(".mall-live-slide")
      .forEach((el) => observer.observe(el));
    return () => observer.disconnect();
  }, [desktop, codes]);
  useEffect(() => {
    if (desktop !== false || filtered.length < 2) return;
    try {
      if (sessionStorage.getItem(GUIDE)) return;
      sessionStorage.setItem(GUIDE, "1");
    } catch {}
    setGuide(true);
    const t = setTimeout(() => setGuide(false), 5500);
    return () => clearTimeout(t);
  }, [desktop, filtered.length]);
  useEffect(() => {
    if (desktop !== false || !initialCode || !scroll.current) return;
    const row = Array.from(
      scroll.current.querySelectorAll<HTMLElement>(".mall-live-slide"),
    ).find((el) => el.dataset.code === initialCode);
    row?.scrollIntoView({ block: "start", behavior: "auto" });
  }, [desktop, initialCode]);
  useEffect(() => {
    if (!toast) return;
    const t = setTimeout(() => setToast(""), 2500);
    return () => clearTimeout(t);
  }, [toast]);
  useEffect(() => {
    if (!current || !playing || feed.readonlyPreview) return;
    const code = current.code;
    let key = "";
    try {
      key =
        sessionStorage.getItem("brandmall-live-viewer") || crypto.randomUUID();
      sessionStorage.setItem("brandmall-live-viewer", key);
    } catch {
      return;
    }
    const send = (leave = false) => {
      const body = JSON.stringify({ viewerKey: key, leave });
      if (leave) {
        navigator.sendBeacon?.(
          "/api/live/" + encodeURIComponent(code) + "/viewers",
          new Blob([body], { type: "application/json" }),
        );
      } else
        fetch("/api/live/" + encodeURIComponent(code) + "/viewers", {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body,
        }).catch(() => {});
    };
    send();
    const t = setInterval(() => {
      if (document.visibilityState === "visible") send();
    }, 20000);
    return () => {
      clearInterval(t);
      send(true);
    };
  }, [current?.code, playing, feed.readonlyPreview]);
  const select = (n: number) => {
    const l = filtered[nextLiveIndex(index, n, filtered.length)];
    if (!l) return;
    setGuide(false);
    setActiveCode(l.code);
    setArmed(true);
    setPaused(false);
    if (desktop === false) {
      const el = Array.from(
        scroll.current?.querySelectorAll<HTMLElement>(".mall-live-slide") ?? [],
      ).find((e) => e.dataset.code === l.code);
      el?.scrollIntoView({
        block: "start",
        behavior: matchMedia("(prefers-reduced-motion:reduce)").matches
          ? "auto"
          : "smooth",
      });
    }
  };
  const choose = (l: MallLiveView) => {
    setActiveCode(l.code);
    setArmed(true);
    setPaused(false);
    stage.current?.scrollIntoView({ block: "start", behavior: "smooth" });
  };
  const share = async (l: MallLiveView) => {
    const url =
      location.origin + "/mall/live?watch=" + encodeURIComponent(l.code);
    try {
      if (navigator.share) await navigator.share({ title: l.title, url });
      else {
        await navigator.clipboard.writeText(url);
        setToast("라이브 링크를 복사했어요.");
      }
    } catch {}
  };
  const togglePause = () => {
    if (paused) player.current?.play();
    else player.current?.pause();
    setPaused(!paused);
  };
  const video = (l: MallLiveView, on: boolean) =>
    on ? (
      isDemoVideo(l.playbackUrl) ? (
        // 미리보기 예시 라이브(일반 영상)
        <MallDemoVideo
          key={l.code}
          ref={player}
          src={l.playbackUrl}
          poster={l.thumbnail}
          muted={muted}
          title={l.title}
          onPlayingChange={setPlaying}
        />
      ) : (
      <IvsPlayer
        key={l.code}
        ref={player}
        src={l.playbackUrl}
        muted={muted}
        title={l.title}
        onPlayingChange={setPlaying}
      />
      )
    ) : (
      <>
        {l.thumbnail ? (
          <img src={l.thumbnail} alt="" className="mall-live-poster" />
        ) : (
          <div className="mall-live-poster mall-live-poster-fallback">
            <Radio />
          </div>
        )}
      </>
    );
  const controls = (l: MallLiveView) => (
    <div className="mall-live-player-tools">
      <button
        type="button"
        onClick={() => setMuted((x) => !x)}
        aria-label={muted ? "소리 켜기" : "음소거"}
      >
        {muted ? <VolumeX /> : <Volume2 />}
      </button>
      <button
        type="button"
        onClick={togglePause}
        aria-label={paused ? "재생" : "일시 정지"}
      >
        {paused ? <Play /> : <Pause />}
      </button>
      <button type="button" onClick={() => share(l)} aria-label="라이브 공유">
        <Share2 />
      </button>
      <Link
        href={"/live/" + encodeURIComponent(l.code) + "/watch?from=mall"}
        aria-label="라이브 참여하기"
      >
        <Maximize2 />
      </Link>
    </div>
  );
  const empty = (
    <div className="mall-live-empty">
      <div className="mall-live-empty-icon">
        <Radio />
        <span />
      </div>
      <p className="mall-eyebrow">WE WILL BE LIVE SOON</p>
      <h2>
        {feed.unavailable
          ? "라이브 목록을 불러오지 못했어요"
          : query || category
            ? "조건에 맞는 라이브가 없어요"
            : "곧, 라이브에서 만나요."}
      </h2>
      <p>
        {feed.unavailable
          ? "연결을 확인한 뒤 다시 시도해 주세요."
          : query || category
            ? "다른 검색어나 카테고리를 선택해 보세요."
            : "K 라이브 박스 자체 송출 방송이 시작되면\n이곳에서 바로 만나볼 수 있어요."}
      </p>
      <div>
        <button
          type="button"
          className="mall-btn"
          onClick={() => {
            if (query || category) {
              setQuery("");
              setCategory("");
            } else refresh();
          }}
        >
          {busy ? (
            <Loader2 className="animate-spin" size={16} />
          ) : (
            <RefreshCw size={16} />
          )}{" "}
          {query || category ? "전체 라이브 보기" : "새로고침"}
        </button>
        <Link className="mall-btn outline" href="/mall/products">
          상품 둘러보기
        </Link>
      </div>
      <span className="mall-live-empty-hint">
        <ArrowUpDown size={15} />
        모바일은 위아래로, PC는 좌우 화살표로 라이브를 탐색해요.
      </span>
    </div>
  );
  return (
    <div className="mall-live-hub">
      <div className="mall-live-desktop">
        <div className="mall-live-heading mall-container">
          <div>
            <p className="mall-eyebrow">MEET YOUR FAVORITES, LIVE</p>
            <h1>
              K 브랜드몰 <span>LIVE</span>
              <i />
            </h1>
            <p>좋아하는 셀러와 함께, 지금 이 순간의 쇼핑.</p>
          </div>
          <div className="mall-live-heading-meta">
            <MallLiveShortSwitch active="live" />
            <span>
              <Radio size={15} />
              {feed.lives.length}개의 자체 송출 라이브
            </span>
            <button
              type="button"
              onClick={refresh}
              disabled={busy}
              aria-label="라이브 목록 새로고침"
            >
              <RefreshCw size={16} className={busy ? "animate-spin" : ""} />
            </button>
          </div>
        </div>
        <div className="mall-container mall-live-discovery">
          <div className="mall-tabs">
            <button
              type="button"
              className={!category ? "active" : ""}
              onClick={() => setCategory("")}
            >
              전체 라이브
            </button>
            {categories.map((c) => (
              <button
                type="button"
                key={c}
                className={category === c ? "active" : ""}
                onClick={() => setCategory(c)}
              >
                {c}
              </button>
            ))}
          </div>
          <label className="mall-live-search">
            <Search size={17} />
            <input
              aria-label="라이브 검색"
              value={query}
              onChange={(e) => setQuery(e.target.value)}
              maxLength={60}
              placeholder="라이브·셀러 검색"
            />
          </label>
        </div>
        {feed.unavailable && feed.lives.length > 0 && (
          <p className="mall-container mall-live-network" role="status">
            연결이 원활하지 않아 마지막 목록을 보여드리고 있어요.
            <button type="button" onClick={refresh}>
              다시 불러오기
            </button>
          </p>
        )}
        {current ? (
          <>
            <div className="mall-live-feature-wrap">
              <div
                className="mall-container mall-live-feature"
                ref={stage}
                onKeyDown={(e) => {
                  if (e.key === "ArrowLeft") {
                    e.preventDefault();
                    select(-1);
                  }
                  if (e.key === "ArrowRight") {
                    e.preventDefault();
                    select(1);
                  }
                }}
              >
                <div className="mall-live-feature-video">
                  <div className="mall-live-video-frame">
                    {video(current, desktop === true && armed)}
                    <div className="mall-live-top-badges">
                      <b>
                        <i />
                        LIVE
                      </b>
                      {current.viewerCount > 0 && (
                        <span>
                          <Eye size={13} />
                          {current.viewerCount.toLocaleString()}
                        </span>
                      )}
                    </div>
                    {!armed && (
                      <button
                        type="button"
                        className="mall-live-big-play"
                        aria-label={current.title + " 재생"}
                        onClick={() => setArmed(true)}
                      >
                        <Play fill="currentColor" />
                      </button>
                    )}
                    {armed && controls(current)}
                    <button
                      type="button"
                      className="mall-live-stage-arrow prev"
                      onClick={() => select(-1)}
                      disabled={filtered.length < 2}
                      aria-label="이전 라이브"
                    >
                      <ChevronLeft />
                    </button>
                    <button
                      type="button"
                      className="mall-live-stage-arrow next"
                      onClick={() => select(1)}
                      disabled={filtered.length < 2}
                      aria-label="다음 라이브"
                    >
                      <ChevronRight />
                    </button>
                    <span className="mall-live-stage-count">
                      {index + 1} / {filtered.length}
                    </span>
                  </div>
                </div>
                <aside className="mall-live-feature-info">
                  <span className="mall-live-onair">지금 방송 중</span>
                  <h2>{current.title}</h2>
                  <div className="mall-live-seller">
                    {/* 로고가 없으면 캐릭터 이미지 */}
                    <img src={current.seller.logo || pickSellerAvatar(current.seller.slug || current.seller.name)} alt="" />
                    <div>
                      <b>{current.seller.name}</b>
                      <p>
                        {current.seller.category}
                        {current.startedAt
                          ? " · " + clock(current.startedAt) + " 시작"
                          : ""}
                      </p>
                    </div>
                  </div>
                  {current.description && (
                    <p className="mall-live-description">
                      {current.description}
                    </p>
                  )}
                  {current.products.slice(0, 2).map((p) => (
                    <Link
                      className="mall-live-product-mini"
                      href={
                        "/live/" +
                        encodeURIComponent(current.code) +
                        "/watch?from=mall"
                      }
                      key={p.id}
                    >
                      {p.thumbnail && <img src={p.thumbnail} alt="" />}
                      <div>
                        <p>{p.name}</p>
                        <b>{p.price.toLocaleString("ko-KR")}원</b>
                      </div>
                      <ChevronRight />
                    </Link>
                  ))}
                  <Link
                    className="mall-btn"
                    href={
                      "/live/" +
                      encodeURIComponent(current.code) +
                      "/watch?from=mall"
                    }
                  >
                    <MessageCircle size={17} />
                    라이브 참여하기
                  </Link>
                  <p className="mall-live-navigation-hint">
                    좌우 화살표로 다른 라이브를 만나보세요.
                  </p>
                </aside>
              </div>
            </div>
            <section className="mall-container mall-section">
              <div className="mall-section-head">
                <div>
                  <p className="mall-eyebrow">ON AIR, RIGHT NOW</p>
                  <h2>
                    지금 만나는 라이브{" "}
                    <span className="text-[#0050c8]">{filtered.length}</span>
                  </h2>
                  <p>K 라이브 박스 자체 송출로 실시간 진행 중인 방송이에요.</p>
                </div>
              </div>
              <div className="mall-live-card-grid">
                {filtered.map((l) => (
                  <button
                    type="button"
                    className={
                      "mall-live-card" +
                      (l.code === current.code ? " active" : "")
                    }
                    key={l.id}
                    onClick={() => choose(l)}
                  >
                    <div className="mall-live-card-image">
                      {l.thumbnail ? (
                        <img src={l.thumbnail} alt="" loading="lazy" />
                      ) : (
                        <Radio />
                      )}
                      <b>LIVE</b>
                      <span>
                        <Play fill="currentColor" />
                      </span>
                      {l.viewerCount > 0 && (
                        <small>
                          <Eye size={12} />
                          {l.viewerCount.toLocaleString()}
                        </small>
                      )}
                    </div>
                    <h3>{l.title}</h3>
                    <p>
                      {l.seller.name}
                      <ChevronRight size={12} />
                    </p>
                  </button>
                ))}
              </div>
            </section>
          </>
        ) : (
          <div className="mall-container">{empty}</div>
        )}
        {suggestions.length > 0 && (
          <section className="mall-container mall-section mall-live-suggestions">
            <div className="mall-section-head">
              <div>
                <p className="mall-eyebrow">DISCOVER SOMETHING GOOD</p>
                <h2>라이브와 함께 즐기는 좋은 선택</h2>
                <p>K 브랜드몰의 다양한 상품도 만나보세요.</p>
              </div>
              <Link href="/mall/products" className="mall-more">
                전체보기
                <ChevronRight size={14} />
              </Link>
            </div>
            <div className="mall-product-grid">
              {suggestions.slice(0, 4).map((p) => (
                <ProductCard key={p.id} p={p} rate={rate} />
              ))}
            </div>
          </section>
        )}
      </div>
      <div className="mall-live-mobile">
        <div className="mall-live-mobile-top">
          <Link href="/mall" aria-label="K 브랜드몰 홈">
            <MallLogo tone={current ? "dark" : "light"} className="w-auto" />
          </Link>
          <MallLiveShortSwitch active="live" variant="full" />
          <button
            type="button"
            onClick={refresh}
            disabled={busy}
            aria-label="라이브 목록 새로고침"
          >
            <RefreshCw className={busy ? "animate-spin" : ""} />
          </button>
          <Link href="/mall" aria-label="라이브 닫기">
            <X />
          </Link>
        </div>
        {filtered.length > 0 ? (
          <>
            <div
              className="mall-live-scroll"
              ref={scroll}
              tabIndex={0}
              aria-label="라이브 피드. 위아래로 넘겨 방송을 탐색하세요."
              onScroll={() => setGuide(false)}
              onKeyDown={(e) => {
                if (e.key === "ArrowDown") {
                  e.preventDefault();
                  select(1);
                }
                if (e.key === "ArrowUp") {
                  e.preventDefault();
                  select(-1);
                }
              }}
            >
              {filtered.map((l, n) => (
                <section
                  className="mall-live-slide"
                  data-code={l.code}
                  key={l.code}
                  aria-label={n + 1 + "번째 라이브: " + l.title}
                >
                  {video(l, desktop === false && current?.code === l.code)}
                  <div className="mall-live-mobile-gradient" />
                  <div className="mall-live-mobile-badges">
                    <b>
                      <i />
                      LIVE
                    </b>
                    {l.viewerCount > 0 && (
                      <span>
                        <Eye size={12} />
                        {l.viewerCount.toLocaleString()} 시청 중
                      </span>
                    )}
                    <span>
                      {n + 1} / {filtered.length}
                    </span>
                  </div>
                  {current?.code === l.code && (
                    <div className="mall-live-mobile-tools">
                      <button
                        type="button"
                        onClick={() => setMuted((x) => !x)}
                        aria-label={muted ? "소리 켜기" : "음소거"}
                      >
                        {muted ? <VolumeX /> : <Volume2 />}
                      </button>
                      <button
                        type="button"
                        onClick={() => share(l)}
                        aria-label="라이브 공유"
                      >
                        <Share2 />
                      </button>
                      <button
                        type="button"
                        onClick={() => select(-1)}
                        disabled={filtered.length < 2}
                        aria-label="이전 라이브"
                      >
                        <ArrowUp />
                      </button>
                      <button
                        type="button"
                        onClick={() => select(1)}
                        disabled={filtered.length < 2}
                        aria-label="다음 라이브"
                      >
                        <ArrowDown />
                      </button>
                    </div>
                  )}
                  <div className="mall-live-mobile-info">
                    <Link
                      href={"/shop/" + encodeURIComponent(l.seller.slug)}
                      className="mall-live-mobile-seller"
                    >
                      <img src={l.seller.logo || pickSellerAvatar(l.seller.slug || l.seller.name)} alt="" />
                      {l.seller.name}
                      <ChevronRight size={13} />
                    </Link>
                    <h2>{l.title}</h2>
                    {l.products[0] && (
                      <Link
                        className="mall-live-mobile-product"
                        href={
                          "/live/" +
                          encodeURIComponent(l.code) +
                          "/watch?from=mall"
                        }
                      >
                        {l.products[0].thumbnail && (
                          <img src={l.products[0].thumbnail} alt="" />
                        )}
                        <span>
                          <small>방송에서 만나는 상품</small>
                          <p>{l.products[0].name}</p>
                          <b>{l.products[0].price.toLocaleString("ko-KR")}원</b>
                        </span>
                        <ChevronRight />
                      </Link>
                    )}
                    <Link
                      className="mall-live-mobile-watch"
                      href={
                        "/live/" +
                        encodeURIComponent(l.code) +
                        "/watch?from=mall"
                      }
                    >
                      <MessageCircle size={17} />
                      라이브 참여하기
                      <ChevronRight size={16} />
                    </Link>
                  </div>
                </section>
              ))}
            </div>
            <div className="mall-live-mobile-swipe-hint">
              <ArrowUpDown size={13} />
              위아래로 넘겨 라이브 탐색
            </div>
          </>
        ) : (
          <div className="mall-live-mobile-empty">{empty}</div>
        )}
        {guide && (
          <div
            className="mall-live-swipe-guide"
            role="dialog"
            aria-label="라이브 탐색 안내"
          >
            <button
              type="button"
              onClick={() => setGuide(false)}
              aria-label="안내 닫기"
            >
              <X />
            </button>
            <div className="mall-live-gesture">
              <ArrowUp />
              <span />
            </div>
            <h2>위로 올려 보세요</h2>
            <p>
              다음 라이브가 기다리고 있어요.
              <br />
              화면을 위아래로 넘기며 시청해 보세요.
            </p>
            <button
              type="button"
              className="mall-live-guide-confirm"
              onClick={() => setGuide(false)}
            >
              알겠어요
            </button>
          </div>
        )}
      </div>
      {toast && (
        <div className="mall-live-toast" role="status">
          {toast}
        </div>
      )}
    </div>
  );
}
