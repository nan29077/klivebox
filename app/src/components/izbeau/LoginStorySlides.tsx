"use client";

import { useEffect, useRef, useState } from "react";
import { ChevronLeft, ChevronRight } from "lucide-react";
import type { AuthScope } from "@/components/auth/AuthScopeTabs";

type LoginSlide = {
  image: string;
  desktopImage?: string;
  title: string;
  description: string;
};

const SELLER_SLIDES: LoginSlide[] = [
  {
    image: "seller-sms",
    title: "셀러 고유번호 문자주문",
    description: "셀러마다 받는 고유번호를 홍보하고, 그 번호로 고객의 문자 주문을 받아요.",
  },
  {
    image: "seller-live",
    desktopImage: "seller-live-desktop",
    title: "여러 채널로 동시 송출",
    description: "한 번의 라이브를 여러 채널로 연결해 더 많은 고객과 만나요.",
  },
  {
    image: "seller-platform",
    title: "맞춤 플랫폼 무료 세팅",
    description: "나에게 맞는 라이브 커머스 플랫폼을 무료로 세팅하고 상품·방송·주문·정산을 함께 관리해요.",
  },
];

const BUYER_SLIDES: LoginSlide[] = [
  {
    image: "buyer-live",
    title: "라이브를 보며 쇼핑해요",
    description: "셀러가 직접 소개하는 상품을 방송에서 살펴보고, 마음에 들면 바로 구매해 보세요.",
  },
  {
    image: "buyer-follow",
    title: "좋아하는 셀러를 구독해요",
    description: "내 취향에 맞는 셀러를 구독하고, 알림을 켜 두면 라이브가 시작될 때 소식을 받을 수 있어요.",
  },
  {
    image: "buyer-deals",
    title: "셀러가 전하는 특별가",
    description: "구독한 셀러가 보내는 쿠폰과 추천 링크로 마음에 드는 상품을 특별가에 만나보세요.",
  },
];

const INTERVAL = 5000;
const MOBILE_STORY_MEDIA =
  "(max-width: 760px), (max-height: 500px) and (orientation: landscape) and (pointer: coarse)";

export default function LoginStorySlides({ scope }: { scope: AuthScope }) {
  const isBuyer = scope === "buyer";
  const slides = isBuyer ? BUYER_SLIDES : SELLER_SLIDES;
  const label = isBuyer ? "구매자 쇼핑 안내" : "셀러 혜택 안내";
  const total = slides.length;
  const [active, setActive] = useState(0);
  const [hovered, setHovered] = useState(false);
  const [focused, setFocused] = useState(false);
  const [reduced, setReduced] = useState(false);
  const touch = useRef<number | null>(null);

  function step(offset: number) {
    setActive((index) => (index + offset + total) % total);
  }

  useEffect(() => {
    const motion = window.matchMedia("(prefers-reduced-motion: reduce)");
    const update = () => setReduced(motion.matches);
    update();
    motion.addEventListener?.("change", update);
    return () => motion.removeEventListener?.("change", update);
  }, []);

  const paused = hovered || focused || reduced;
  useEffect(() => {
    if (paused) return;
    const timer = setTimeout(() => setActive((index) => (index + 1) % total), INTERVAL);
    return () => clearTimeout(timer);
  }, [active, paused, total]);

  return (
    <aside
      className="iz-login-story"
      aria-roledescription="슬라이드 모음"
      aria-label={label}
      data-testid={isBuyer ? "login-buyer-slides" : "login-benefit-slides"}
      onPointerEnter={(e) => {
        if (e.pointerType === "mouse") setHovered(true);
      }}
      onPointerLeave={() => setHovered(false)}
      onFocusCapture={() => setFocused(true)}
      onBlurCapture={(e) => {
        if (!e.currentTarget.contains(e.relatedTarget)) setFocused(false);
      }}
      onTouchStart={(e) => {
        touch.current = e.touches[0]?.clientX ?? null;
      }}
      onTouchCancel={() => {
        touch.current = null;
      }}
      onTouchEnd={(e) => {
        const start = touch.current;
        touch.current = null;
        const end = e.changedTouches[0]?.clientX;
        if (start === null || end === undefined) return;
        const dx = end - start;
        if (Math.abs(dx) < 40) return;
        step(dx < 0 ? 1 : -1);
      }}
    >
      <div className="iz-login-slides" aria-live={paused ? "polite" : "off"}>
        {slides.map((slide, index) => {
          const desktopSrc = `/izbeau/login/${slide.desktopImage ?? slide.image}.webp`;
          const mobileSrc = `/izbeau/login/${slide.image}-mobile.webp`;
          return (
            <div
              key={slide.image}
              className="iz-login-slide"
              role="group"
              aria-roledescription="슬라이드"
              aria-label={`전체 ${total}장 중 ${index + 1}번째`}
              aria-hidden={index !== active}
              data-active={index === active}
            >
              <div className="iz-login-slide-art" aria-hidden="true">
                <picture>
                  <source media={MOBILE_STORY_MEDIA} srcSet={mobileSrc} />
                  {/* eslint-disable-next-line @next/next/no-img-element */}
                  <img src={desktopSrc} alt="" decoding="async" />
                </picture>
              </div>
              <div className="iz-login-slide-copy">
                <h1>{slide.title}</h1>
                <p>{slide.description}</p>
              </div>
            </div>
          );
        })}
      </div>
      <div className="iz-login-slide-controls" role="group" aria-label="슬라이드 선택">
        <button type="button" className="iz-login-slide-arrow" aria-label="이전 슬라이드" onClick={() => step(-1)}>
          <ChevronLeft size={16} aria-hidden="true" />
        </button>
        <div className="iz-login-slide-dots">
          {slides.map((slide, index) => (
            <button
              key={slide.image}
              type="button"
              aria-label={slide.title}
              aria-current={index === active ? "true" : undefined}
              onClick={() => setActive(index)}
            />
          ))}
        </div>
        <button type="button" className="iz-login-slide-arrow" aria-label="다음 슬라이드" onClick={() => step(1)}>
          <ChevronRight size={16} aria-hidden="true" />
        </button>
      </div>
    </aside>
  );
}
