"use client";

import { Icon } from '@/components/shared/Icon';
import { useState, useEffect, useCallback } from "react";
import Link from "next/link";
import {} from "lucide-react";
import InquiryModal from "@/components/shared/InquiryModal";

interface BannerSlide {
  id: string;
  title: string;
  subtitle: string;
  imageUrl: string;
  linkUrl: string;
  gradient: string;
}

// 운영에 등록된 기존 히어로 3장을 새 라이브커머스 이미지로 교체한다.
// 관리자가 새 이미지를 등록하면 새 URL은 그대로 사용된다.
const HERO_BANNER_IMAGE_REPLACEMENTS: Record<string, string> = {
  "/uploads/1783583568955-t4ufuh.jpg": "/banners/hero-live-beauty-v4.jpg",
  "/uploads/1783583607511-sv4nz7.jpg": "/banners/hero-live-warehouse-v4.jpg",
  "/uploads/1783583642096-ild34r.jpg": "/banners/hero-live-orchard-v4.jpg",
  "/banners/hero-bee-beauty-v2.jpg": "/banners/hero-live-beauty-v4.jpg",
  "/banners/hero-bee-warehouse-v2.jpg": "/banners/hero-live-warehouse-v4.jpg",
  "/banners/hero-bee-orchard-v2.jpg": "/banners/hero-live-orchard-v4.jpg",
  "/banners/hero-live-beauty-v3.jpg": "/banners/hero-live-beauty-v4.jpg",
  "/banners/hero-live-warehouse-v3.jpg": "/banners/hero-live-warehouse-v4.jpg",
  "/banners/hero-live-orchard-v3.jpg": "/banners/hero-live-orchard-v4.jpg",
};

// 기존 히어로 배너의 서비스 안내 문구와 링크를 유지한다.
// 관리자가 다른 이미지를 새로 등록하면 관리자 입력 문구와 링크를 그대로 사용한다.
const HERO_BANNER_CONTENT_REPLACEMENTS: Record<
  string,
  Pick<BannerSlide, "title" | "subtitle" | "linkUrl">
> = {
  "/banners/hero-live-beauty-v4.jpg": {
    title: "방송에는 MO 평생번호만\n노출하세요",
    subtitle: "MO 안심 평생번호",
    linkUrl: "/#mo-lifetime-number",
  },
  "/banners/hero-live-warehouse-v4.jpg": {
    title: "유튜브 라이브 채팅을\n한 화면에서",
    subtitle: "YOUTUBE LIVE CONNECT",
    linkUrl: "/#youtube-live-chat",
  },
  "/banners/hero-live-orchard-v4.jpg": {
    title: "셀러는 방송과 크루에게\n더 집중하세요",
    subtitle: "K LIVE BOX FOR SELLERS",
    linkUrl: "/become-seller",
  },
};

const DEFAULT_BANNERS: BannerSlide[] = [
  {
    id: "default-1",
    title: "방송에는 MO 평생번호만\n노출하세요",
    subtitle: "MO 안심 평생번호",
    imageUrl: "/banners/hero-live-beauty-v4.jpg",
    linkUrl: "/#mo-lifetime-number",
    gradient: "from-gray-900/80 via-gray-900/35 to-transparent",
  },
  {
    id: "default-2",
    title: "유튜브 라이브 채팅을\n한 화면에서",
    subtitle: "YOUTUBE LIVE CONNECT",
    imageUrl: "/banners/hero-live-warehouse-v4.jpg",
    linkUrl: "/#youtube-live-chat",
    gradient: "from-gray-900/80 via-gray-900/35 to-transparent",
  },
  {
    id: "default-3",
    title: "셀러는 방송과 크루에게\n더 집중하세요",
    subtitle: "K LIVE BOX FOR SELLERS",
    imageUrl: "/banners/hero-live-orchard-v4.jpg",
    linkUrl: "/become-seller",
    gradient: "from-gray-900/80 via-gray-900/35 to-transparent",
  },
];

interface HeroBannerSliderProps {
  banners?: Array<{
    id: string;
    title: string;
    subtitle: string | null;
    imageUrl: string;
    linkUrl: string | null;
  }>;
}

export default function HeroBannerSlider({ banners }: HeroBannerSliderProps) {
  const [inquiryOpen, setInquiryOpen] = useState(false);
  const slides: BannerSlide[] =
    banners && banners.length > 0
      ? banners.map((b, i) => {
          const imageUrl = HERO_BANNER_IMAGE_REPLACEMENTS[b.imageUrl] || b.imageUrl;
          const replacement = HERO_BANNER_CONTENT_REPLACEMENTS[imageUrl];

          return {
            id: b.id,
            title: replacement?.title || b.title,
            subtitle: replacement?.subtitle || b.subtitle || "K LIVE BOX Curated",
            imageUrl,
            linkUrl: replacement?.linkUrl || b.linkUrl || "/",
            gradient: DEFAULT_BANNERS[i % DEFAULT_BANNERS.length].gradient,
          };
        })
      : DEFAULT_BANNERS;

  const [current, setCurrent] = useState(0);
  const [isTransitioning, setIsTransitioning] = useState(false);
  const [touchStart, setTouchStart] = useState<number | null>(null);

  const goTo = useCallback(
    (idx: number) => {
      if (isTransitioning) return;
      setIsTransitioning(true);
      setCurrent(idx);
      setTimeout(() => setIsTransitioning(false), 600);
    },
    [isTransitioning]
  );

  const next = useCallback(() => goTo((current + 1) % slides.length), [current, slides.length, goTo]);
  const prev = useCallback(() => goTo((current - 1 + slides.length) % slides.length), [current, slides.length, goTo]);

  // Auto-slide every 5 seconds
  useEffect(() => {
    const timer = setInterval(next, 5000);
    return () => clearInterval(timer);
  }, [next]);

  // Touch swipe support
  const handleTouchStart = (e: React.TouchEvent) => {
    setTouchStart(e.targetTouches[0].clientX);
  };
  const handleTouchEnd = (e: React.TouchEvent) => {
    if (touchStart === null) return;
    const diff = touchStart - e.changedTouches[0].clientX;
    if (Math.abs(diff) > 50) {
      if (diff > 0) next();
      else prev();
    }
    setTouchStart(null);
  };

  const slide = slides[current];

  return (
    <>
    <div
      className="relative aspect-[375/264] overflow-hidden bg-gray-900"
      onTouchStart={handleTouchStart}
      onTouchEnd={handleTouchEnd}
    >
      {/* Background images - all preloaded */}
      {slides.map((s, idx) => (
        <div
          key={s.id}
          className="absolute inset-0 transition-opacity duration-700 ease-in-out"
          style={{ opacity: idx === current ? 1 : 0 }}
        >
          <img
            src={s.imageUrl}
            alt=""
            className="w-full h-full object-cover"
            loading={idx === 0 ? "eager" : "lazy"}
          />
        </div>
      ))}

      {/* Gradient overlay */}
      <div className={`absolute inset-0 bg-gradient-to-t ${slide.gradient}`} />
      <div className="absolute inset-0 bg-gradient-to-r from-black/30 to-transparent" />

      {/* Top bar - slide counter */}
      <div className="absolute top-4 right-4 z-10">
        <span className="text-[10px] text-white/60 bg-black/30 backdrop-blur-sm px-2.5 py-1 rounded-full font-medium">
          {current + 1} / {slides.length}
        </span>
      </div>

      {/* Content */}
      <div className="absolute bottom-0 left-0 right-0 p-5 pb-8">
        <p
          className="text-[10px] uppercase tracking-[0.2em] text-white/60 mb-2.5 font-medium transition-all duration-500"
          key={`sub-${current}`}
        >
          {slide.subtitle}
        </p>
        <h2
          className="text-[22px] font-bold text-white leading-snug mb-4 whitespace-pre-line drop-shadow-lg"
          key={`title-${current}`}
        >
          {slide.title}
        </h2>

        <div className="flex items-center gap-2 mb-5">
          <Link
            href={slide.linkUrl}
            className="inline-flex items-center gap-1.5 text-sm font-medium text-white bg-white/20 backdrop-blur-sm px-4 py-2 rounded-full hover:bg-white/30 transition-all"
          >
            자세히 보기
            <Icon name="ChevronDown" size={14} strokeWidth={1.5} className="-rotate-90" />
          </Link>
          <button
            onClick={() => setInquiryOpen(true)}
            className="inline-flex items-center gap-1.5 text-sm font-bold text-white bg-brand-600 px-4 py-2 rounded-full hover:bg-brand-700 transition-all"
          >
            상담 신청
          </button>
        </div>

        {/* Progress bar style dots */}
        <div className="flex items-center gap-1.5">
          {slides.map((_, idx) => (
            <button
              key={idx}
              onClick={() => goTo(idx)}
              className="h-1 rounded-full transition-all duration-500 overflow-hidden bg-white/20"
              style={{ width: idx === current ? 28 : 8 }}
              aria-label={`배너 ${idx + 1}`}
            >
              {idx === current && (
                <span
                  className="block h-full bg-white rounded-full"
                  style={{
                    animation: "progressBar 5s linear forwards",
                  }}
                />
              )}
            </button>
          ))}
        </div>
      </div>

      {/* Navigation arrows — visible on hover / desktop */}
      <button
        onClick={prev}
        className="absolute left-2 top-1/2 -translate-y-1/2 w-8 h-8 rounded-full bg-black/20 backdrop-blur-sm flex items-center justify-center text-white/70 hover:text-white hover:bg-black/40 transition-all opacity-0 md:opacity-100 md:hover:opacity-100"
        aria-label="이전"
      >
        <Icon name="ChevronDown" size={18} strokeWidth={1.5} className="rotate-90" />
      </button>
      <button
        onClick={next}
        className="absolute right-2 top-1/2 -translate-y-1/2 w-8 h-8 rounded-full bg-black/20 backdrop-blur-sm flex items-center justify-center text-white/70 hover:text-white hover:bg-black/40 transition-all opacity-0 md:opacity-100 md:hover:opacity-100"
        aria-label="다음"
      >
        <Icon name="ChevronDown" size={18} strokeWidth={1.5} className="-rotate-90" />
      </button>

      {/* CSS animation for progress bar */}
      <style jsx>{`
        @keyframes progressBar {
          from { width: 0%; }
          to { width: 100%; }
        }
      `}</style>
    </div>

    {inquiryOpen && <InquiryModal source="HERO_BANNER" onClose={() => setInquiryOpen(false)} />}
  </>
  );
}
