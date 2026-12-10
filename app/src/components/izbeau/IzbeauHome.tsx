"use client";

import {
  useEffect,
  useLayoutEffect,
  useRef,
  useState,
  type CSSProperties,
  type ReactNode,
} from "react";
import Link from "next/link";
import {
  ChevronLeft,
  ChevronRight,
  Pause,
  Play,
  RefreshCw,
} from "lucide-react";
import type { Design, SiteConfig } from "@/lib/izbeau/config";
import { bannerImages } from "@/lib/izbeau/banner";
import { WIDE_BANNER_MEDIA } from "@/lib/izbeau/banner-presets";
import type { FooterSettings } from "@/lib/settings";
import IzbeauShell, { SiteFooter } from "./IzbeauShell";
import "./landing.css";
import HomeBannerGallery from "./HomeBannerGallery";
import { galleryItems, bannerWindow } from "@/lib/izbeau/home-video";
import MainLiveFab from "@/components/shared/MainLiveFab";
import "./home-start.css";
import "./home-video.css";
import "./home-gallery.css";

export default function IzbeauHome({
  config,
  business,
  design,
  brandMark,
}: {
  config: SiteConfig;
  business: FooterSettings;
  design?: Design;
  brandMark?: ReactNode;
}) {
  const slides = config.landing.banners.filter((banner) => banner.enabled);
  // 모바일 메인은 화면을 완전히 고정해(바닥 튕김·하단 빈 공간 없음) 흔들리지 않게 하고,
  // 브라우저 기본 "당겨서 새로고침" 대신 같은 동작을 직접 구현한다.
  // (브라우저 기본 방식은 화면 전체가 위아래로 튕겨야만 동작해서 흔들림을 없앨 수 없다.)
  const pullRef = useRef<HTMLDivElement>(null);
  useEffect(() => {
    const PULL_MAX = 110;
    const PULL_TRIGGER = 70;
    let startX = 0;
    let startY = 0;
    let pulling = false;
    let distance = 0;
    let done = false;
    const paint = (value: number, spinning = false) => {
      const el = pullRef.current;
      if (!el) return;
      el.style.setProperty("--pull", `${value}px`);
      el.style.opacity = String(Math.min(1, value / PULL_TRIGGER));
      el.dataset.ready = value >= PULL_TRIGGER ? "true" : "false";
      el.dataset.spinning = spinning ? "true" : "false";
    };
    const short = window.matchMedia("(max-height: 540px)");
    const onStart = (event: TouchEvent) => {
      pulling = false;
      if (done || short.matches || event.touches.length !== 1) return;
      const target = event.target as Element | null;
      if (target?.closest?.("dialog")) return;
      startX = event.touches[0].clientX;
      startY = event.touches[0].clientY;
      pulling = true;
      distance = 0;
      paint(0);
    };
    const onMove = (event: TouchEvent) => {
      if (short.matches || event.touches.length !== 1) return;
      const target = event.target as Element | null;
      if (target?.closest?.("dialog")) return;
      // 한 손가락 움직임은 브라우저가 화면을 끌지 못하게 전부 막는다(아이폰 튕김·하단 여백 방지).
      // 배너 좌우 넘기기는 포인터 이벤트로, 새로고침은 아래 코드로 따로 처리한다.
      if (event.cancelable) event.preventDefault();
      if (!pulling) return;
      const dx = event.touches[0].clientX - startX;
      const dy = event.touches[0].clientY - startY;
      if (distance === 0 && Math.abs(dx) > Math.abs(dy)) {
        pulling = false; // 배너 좌우 넘기기
        return;
      }
      distance = Math.max(0, Math.min(PULL_MAX, dy * 0.55));
      paint(distance);
    };
    const onEnd = () => {
      if (!pulling) return;
      pulling = false;
      if (distance >= PULL_TRIGGER) {
        done = true;
        paint(PULL_TRIGGER, true);
        window.location.reload();
        return;
      }
      distance = 0;
      paint(0);
    };
    document.addEventListener("touchstart", onStart, { passive: true });
    document.addEventListener("touchmove", onMove, { passive: false });
    document.addEventListener("touchend", onEnd, { passive: true });
    document.addEventListener("touchcancel", onEnd, { passive: true });
    return () => {
      document.removeEventListener("touchstart", onStart);
      document.removeEventListener("touchmove", onMove);
      document.removeEventListener("touchend", onEnd);
      document.removeEventListener("touchcancel", onEnd);
    };
  }, []);
  const [selectedId, setSelectedId] = useState<string | null>(null);
  const active = Math.max(
    0,
    slides.findIndex((slide) => slide.id === selectedId),
  );
  const activeHasVideo = Boolean(
    slides[active]?.videoEnabled &&
    (slides[active]?.desktopVideo || slides[active]?.mobileVideo),
  );
  const [wrapped, setWrapped] = useState(false);
  const [paused, setPaused] = useState(false);
  const [videoPaused, setVideoPaused] = useState(false);
  const [allowVideoMotion, setAllowVideoMotion] = useState(false);
  const [hovered, setHovered] = useState(false);
  const [focused, setFocused] = useState(false);
  const [hidden, setHidden] = useState(false);
  const [reduced, setReduced] = useState(true);
  const [menuOpen, setMenuOpen] = useState(false);
  const regions = useRef<(HTMLElement | null)[]>([]);
  const pointer = useRef<{ x: number; y: number; id: number } | null>(null);
  const choose = (index: number) => {
    if (!slides.length) return;
    const next = (index + slides.length) % slides.length;
    if (regions.current[active]?.contains(document.activeElement)) {
      document
        .querySelector<HTMLButtonElement>(`[data-banner-dot="${next}"]`)
        ?.focus({ preventScroll: true });
    }
    setWrapped(Math.abs(next - active) > 1);
    setSelectedId(slides[next].id);
  };
  const chooseRef = useRef(choose);
  chooseRef.current = choose;
  const activeRef = useRef(active);
  activeRef.current = active;
  useEffect(() => {
    // 2026-11-25 PC 마우스 휠로 배너 한 칸씩 넘기기(아래로 굴리면 다음, 위로 굴리면 이전).
    // 메인은 한 화면 고정이라 세로 스크롤이 없어 휠을 배너 넘기기에 쓴다.
    // 휠을 한 번 굴리면 한 칸만 넘어가도록, 넘긴 뒤에는 휠 입력이 잠시 멈출 때까지(관성 포함) 다음 칸으로 가지 않는다.
    if (slides.length < 2 || menuOpen) return;
    const pc = matchMedia("(hover: hover) and (pointer: fine)");
    // 아주 낮은 창(높이 540px 이하)은 메인이 세로로 스크롤되므로(landing.css) 휠은 원래대로 스크롤에 쓴다
    const short = matchMedia("(max-height: 540px)");
    let acc = 0;
    let last = 0;
    let stepAt = 0;
    let lockUntil = 0;
    const onWheel = (event: WheelEvent) => {
      if (!pc.matches || short.matches || event.ctrlKey) return; // Ctrl+휠(화면 확대)은 그대로
      const target = event.target as Element | null;
      if (target?.closest?.("dialog,[role=dialog],input,textarea,select,[data-wheel-scroll]")) return;
      // 팝업(메뉴·사업자 정보·라이브 미리보기 창)이 열려 있으면 뒤 배너는 넘기지 않는다
      if (document.querySelector("dialog[open], .lmw-backdrop, [aria-modal=true]")) return;
      const now = performance.now();
      const gap = now - last;
      last = now;
      if (now < lockUntil) {
        // 넘긴 직후 이어지는 휠(관성)은 무시하고, 계속 들어오면 잠금을 조금씩 늘린다(최대 1.5초)
        if (gap < 200) lockUntil = Math.min(stepAt + 1500, Math.max(lockUntil, now + 200));
        return;
      }
      if (gap > 300) acc = 0;
      const delta = Math.abs(event.deltaY) >= Math.abs(event.deltaX) ? event.deltaY : event.deltaX;
      const unit = event.deltaMode === 1 ? 40 : event.deltaMode === 2 ? 400 : 1; // 줄·쪽 단위 휠 보정
      acc += delta * unit;
      if (Math.abs(acc) < 30) return;
      const dir = acc > 0 ? 1 : -1;
      acc = 0;
      stepAt = now;
      lockUntil = now + 650;
      chooseRef.current(activeRef.current + dir);
    };
    window.addEventListener("wheel", onWheel, { passive: true });
    return () => window.removeEventListener("wheel", onWheel);
  }, [slides.length, menuOpen]);
  useEffect(() => {
    const media = matchMedia("(prefers-reduced-motion: reduce)");
    const sync = () => setReduced(media.matches);
    const visibility = () => setHidden(document.hidden);
    const menu = (event: Event) =>
      setMenuOpen(Boolean((event as CustomEvent).detail));
    sync();
    visibility();
    media.addEventListener("change", sync);
    document.addEventListener("visibilitychange", visibility);
    window.addEventListener("izbeau-menu", menu);
    return () => {
      media.removeEventListener("change", sync);
      document.removeEventListener("visibilitychange", visibility);
      window.removeEventListener("izbeau-menu", menu);
    };
  }, []);
  useEffect(() => {
    regions.current.forEach((region, index) => {
      if (region) region.inert = index !== active;
    });
  }, [active, slides.length]);
  useEffect(() => {
    // 자동 넘김(2026-11-24 대표 요청: 일정 시간이 되면 옆으로 넘어가야 함)
    // - 마우스를 올려 두거나 버튼을 눌러 포커스가 남아 있어도 계속 넘긴다(PC 는 배너가 화면을 덮어 마우스가 늘 위에 있어 멈춰 있었음)
    // - 윈도우 '애니메이션 효과 끄기'(동작 줄이기) 설정이어도 넘긴다. 멈추고 싶으면 일시정지 버튼으로
    // - 화살표·점·스와이프로 직접 넘긴 뒤에도 그 장면부터 다시 시간을 세어 자동으로 이어 간다
    if (
      !config.landing.autoPlay ||
      paused ||
      hidden ||
      menuOpen ||
      slides.length < 2
    )
      return;
    const timer = setTimeout(
      () => chooseRef.current(active + 1),
      Math.max(config.landing.interval, activeHasVideo ? 12 : 0) * 1000,
    );
    return () => clearTimeout(timer);
  }, [
    active,
    config.landing.autoPlay,
    activeHasVideo,
    config.landing.interval,
    paused,
    hidden,
    menuOpen,
    slides.length,
  ]);
  return (
    <IzbeauShell
      config={config}
      business={business}
      home
      design={design}
      brandMark={brandMark}
    >
      <div ref={pullRef} className="landing-pull" aria-hidden="true">
        <RefreshCw size={18} strokeWidth={2.2} />
      </div>
      <main className="iz-landing">
        <header className="landing-intro">
          <h1 className="landing-headline">
            지금, <strong>상위 1%</strong> K-브랜드 라방셀러가 되세요
          </h1>
          <p>소싱•공급· 정산은 본사가, 셀러는 방송에만 집중</p>
        </header>
        <section
          className="landing-carousel"
          aria-roledescription="캐러셀"
          aria-label="K 라이브 박스 소개 배너"
          onMouseEnter={() => setHovered(true)}
          onMouseLeave={() => setHovered(false)}
          onFocusCapture={() => setFocused(true)}
          onBlurCapture={(event) => {
            if (!event.currentTarget.contains(event.relatedTarget as Node))
              setFocused(false);
          }}
          onKeyDown={(event) => {
            if (
              event.target instanceof HTMLElement &&
              event.target.closest("input,textarea,select")
            )
              return;
            if (event.key === "ArrowRight" || event.key === "ArrowLeft") {
              event.preventDefault();
              choose(active + (event.key === "ArrowRight" ? 1 : -1));
            }
          }}
          onPointerDown={(event) => {
            if (
              event.pointerType !== "touch" ||
              !event.isPrimary ||
              (event.target as Element).closest("a,button")
            )
              return;
            pointer.current = {
              x: event.clientX,
              y: event.clientY,
              id: event.pointerId,
            };
          }}
          onPointerCancel={() => {
            pointer.current = null;
          }}
          onPointerUp={(event) => {
            const origin = pointer.current;
            pointer.current = null;
            if (!origin || origin.id !== event.pointerId) return;
            const dx = origin.x - event.clientX,
              dy = origin.y - event.clientY;
            if (Math.abs(dx) > 50 && Math.abs(dx) > Math.abs(dy) * 1.3) {
              choose(active + (dx > 0 ? 1 : -1));
            }
          }}
        >
          <div
            className="landing-track"
            data-wrapped={wrapped || undefined}
            style={{ "--banner-index": active } as CSSProperties}
          >
            {slides.map((banner, index) => {
              const images = bannerImages(banner, design);
              return (
                <article
                  key={banner.id}
                  className="landing-banner"
                  data-wide-photo={Boolean(images.wide)}
                  data-video={
                    banner.videoEnabled &&
                    Boolean(banner.desktopVideo || banner.mobileVideo)
                  }
                  data-pure={pureVideo(banner) || undefined}
                  ref={(el) => {
                    regions.current[index] = el;
                  }}
                  aria-hidden={index !== active}
                  aria-label={`${index + 1} / ${slides.length}`}
                  aria-roledescription="배너"
                  style={
                    {
                      "--banner-image": `url(${JSON.stringify(images.desktop)})`,
                    } as CSSProperties
                  }
                >
                  {banner.videoEnabled &&
                  (banner.desktopVideo || banner.mobileVideo) ? (
                    <HomeBannerGallery
                      items={galleryItems(slides.filter(pureVideo), banner.id)}
                      primaryId={banner.id}
                      active={index === active}
                      playing={
                        !videoPaused &&
                        !hidden &&
                        !menuOpen &&
                        (!reduced || allowVideoMotion)
                      }
                      onPlay={() => {
                        setAllowVideoMotion(true);
                        setVideoPaused(false);
                      }}
                    />
                  ) : (
                    <div className="landing-photo" aria-hidden="true">
                      <picture>
                        <source
                          media="(max-width: 760px)"
                          srcSet={images.mobile}
                        />
                        {images.wide && (
                          <source
                            media={WIDE_BANNER_MEDIA}
                            srcSet={images.wide}
                          />
                        )}
                        <img
                          src={images.desktop}
                          alt=""
                          loading={index === 0 ? "eager" : "lazy"}
                          fetchPriority={index === 0 ? "high" : "auto"}
                        />
                      </picture>
                    </div>
                  )}
                  {pureVideo(banner) ? (
                    // 2026-11-23 메인 배너는 순수 영상만 — 글자·버튼을 올리지 않는다(검색·화면낭독용 제목만 숨겨서 남김)
                    <div className="landing-sr">
                      <h2>{banner.title}</h2>
                    </div>
                  ) : (
                    <>
                      <div className="landing-shade" aria-hidden="true" />
                      <div className="landing-copy">
                        <p className="landing-kicker">
                          {banner.eyebrow || "LIVE COMMERCE, ALL TOGETHER"}
                        </p>
                        <h2>{banner.title}</h2>
                        {banner.description && (
                          <p className="landing-description">
                            {banner.description}
                          </p>
                        )}
                        <div className="landing-actions">
                          {banner.buttons.map((button, i) => (
                            <Link
                              key={i}
                              className={`landing-button ${i ? "secondary" : "primary"}`}
                              href={button.href}
                            >
                              {button.label}
                            </Link>
                          ))}
                        </div>
                      </div>
                    </>
                  )}
                </article>
              );
            })}
          </div>
          {/* 2026-11-24 오른쪽 위 LIVE STORIES 표시·재생 버튼은 뺐다 — 아래 배너 버튼 하나로 넘김·영상 재생을 함께 조절 */}
          {slides.length > 1 && (
            <div className="landing-controls">
              <button
                type="button"
                aria-label="이전 배너"
                onClick={() => choose(active - 1)}
              >
                <ChevronLeft size={18} />
              </button>
              <div className="landing-dots" aria-label="배너 선택">
                {bannerWindow(slides.length, active).map((index) => {
                  const banner = slides[index];
                  return (
                    <button
                      type="button"
                      key={banner.id}
                      data-banner-dot={index}
                      aria-label={`${index + 1}번 배너 ${banner.title.replaceAll("\n", " ")}`}
                      aria-current={active === index ? "true" : undefined}
                      onClick={() => choose(index)}
                    >
                      <span />
                    </button>
                  );
                })}
              </div>
              <button
                type="button"
                aria-label="다음 배너"
                onClick={() => choose(active + 1)}
              >
                <ChevronRight size={18} />
              </button>
              {config.landing.autoPlay && (
                <button
                  type="button"
                  className="landing-play"
                  aria-label={
                    paused ? "배너 자동재생 시작" : "배너 자동재생 정지"
                  }
                  aria-pressed={paused}
                  onClick={() => {
                    const next = !paused;
                    setPaused(next);
                    // 영상도 함께 멈추고 다시 튼다(위쪽 버튼을 뺀 대신)
                    setVideoPaused(next);
                    if (!next && reduced && !allowVideoMotion) setAllowVideoMotion(true);
                  }}
                >
                  {paused ? <Play size={15} /> : <Pause size={15} />}
                </button>
              )}
            </div>
          )}
        </section>
        <aside className="landing-metrics" aria-label="플랫폼 소개 통계">
          <div>
            {config.landing.metrics.map((metric, index) => (
              <div className="landing-metric" key={index}>
                <strong aria-label={metric.value}>
                  <CountUp value={metric.value} />
                </strong>
                <span>{metric.label}</span>
              </div>
            ))}
          </div>
          {/* 2026-11-23 예전 기본 문구("미리보기용 예시 수치")는 저장돼 있어도 보이지 않게 — 관리자가 새로 쓴 문구만 표시 */}
          {config.landing.metricsNote &&
            config.landing.metricsNote.trim() !== "미리보기용 예시 수치" && (
              <p>{config.landing.metricsNote}</p>
            )}
        </aside>
        <nav className="landing-start" aria-label="시작하기" data-testid="home-start">
          <div className="landing-start-group main">
            <Link
              className="landing-start-button primary"
              href="/auth/login?for=business"
              data-testid="home-start-captain"
              data-strong=""
            >
              셀러로 시작하기
            </Link>
            <Link
              className="landing-start-button secondary"
              href="/products"
              data-testid="home-start-products"
            >
              셀러 상품 보기
            </Link>
          </div>
          <div className="landing-start-group sub">
            <Link className="landing-start-button primary" href="/auth/login?for=buyer" data-testid="home-start-buyer">
              라방회원가입
            </Link>
            <MainLiveFab placement="inline" />
          </div>
        </nav>
      </main>
      <SiteFooter business={business} />
    </IzbeauShell>
  );
}

/** 영상이 켜진 배너는 글자 없이 영상만 보여 준다(2026-11-23). 사진 배너는 기존처럼 문구·버튼 표시 */
function pureVideo(banner: {
  videoEnabled?: boolean;
  desktopVideo?: string;
  mobileVideo?: string;
}) {
  return Boolean(
    banner.videoEnabled && (banner.desktopVideo || banner.mobileVideo),
  );
}

const useIsomorphicLayoutEffect =
  typeof window === "undefined" ? useEffect : useLayoutEffect;

/** "2,000+" 같은 숫자를 페이지가 열릴 때 0부터 올라가게 보여 준다. 숫자가 없거나 동작 줄이기 설정이면 그대로 표시. */
function CountUp({ value }: { value: string }) {
  const match = value.match(/^(\D*)([\d,]+(?:\.\d+)?)(.*)$/);
  const target = match ? Number(match[2].replace(/,/g, "")) : NaN;
  const decimals = match?.[2].split(".")[1]?.length ?? 0;
  // 서버 HTML·검색엔진에는 실제 숫자를 그대로 내보내고, 브라우저에서 화면에 그리기 직전에 0부터 올린다.
  const [shown, setShown] = useState<string>(value);
  useIsomorphicLayoutEffect(() => {
    if (!match || !Number.isFinite(target)) {
      setShown(value);
      return;
    }
    const format = (n: number) =>
      `${match[1]}${n.toLocaleString("ko-KR", {
        minimumFractionDigits: decimals,
        maximumFractionDigits: decimals,
      })}${match[3]}`;
    if (window.matchMedia("(prefers-reduced-motion: reduce)").matches) {
      setShown(format(target));
      return;
    }
    setShown(format(0));
    const duration = 1400;
    let frame = 0;
    const start = performance.now();
    const tick = (now: number) => {
      const t = Math.min(1, (now - start) / duration);
      const eased = 1 - Math.pow(1 - t, 3);
      setShown(format(target * eased));
      if (t < 1) frame = requestAnimationFrame(tick);
    };
    frame = requestAnimationFrame(tick);
    return () => cancelAnimationFrame(frame);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [value]);
  return <>{shown}</>;
}
