"use client";

import Link from "next/link";
import { useEffect, useRef, useState, type ReactNode } from "react";
import { ArrowDown, ArrowRight, ArrowUp, ArrowUpRight, Menu, X } from "lucide-react";
import type { LandingAccount } from "@/lib/klivebox/landingAccount";
import {
  regularDesign,
  regularImage,
  regularPages,
  regularUrl,
  type RegularId,
} from "@/lib/klivebox/regular";
import BrandLogo from "@/components/shared/BrandLogo";
import { SeasonLayer } from "@/components/shared/ThemeEffect";
import LandingAccountActions from "./LandingAccountActions";
import css from "./regular.module.css";

type Props = { id: RegularId; preview?: RegularId; children: ReactNode };

export function RegularHeader({
  id,
  account,
  home,
  current,
  preview,
  children,
}: Props & {
  account: LandingAccount;
  home: string;
  current: string;
}) {
  const dialog = useRef<HTMLDialogElement>(null);
  const design = regularDesign(id)!;
  const items = regularPages.map((page) => (
    <Link
      key={page.id}
      href={regularUrl(page.id, preview)}
      aria-current={current === page.id ? "page" : undefined}
      onClick={() => dialog.current?.close()}
    >
      {page.label}
    </Link>
  ));
  return (
    <header className={css.header}>
      <Link className={css.logo} href={home} aria-label="K 라이브 박스 홈">
        <BrandLogo seasonal tone={`regular-${design.id}`} variant={design.dark ? "dark" : "light"} />
      </Link>
      <nav className={css.fullNav} aria-label="서비스 메뉴">
        {items}
      </nav>
      <LandingAccountActions account={account} dark={design.dark} />
      <button aria-label="전체 메뉴 열기" aria-haspopup="dialog" onClick={() => dialog.current?.showModal()}>
        <Menu />
      </button>
      <dialog
        aria-label="전체 메뉴"
        className={css.menu}
        ref={dialog}
        onClick={(e) => {
          if (e.target === dialog.current) dialog.current.close();
        }}
      >
        <div>
          <div>
            <strong>{design.edition}</strong>
            <button aria-label="전체 메뉴 닫기" onClick={() => dialog.current?.close()}>
              <X />
            </button>
          </div>
          <nav aria-label="전체 서비스">{items}</nav>
          <Link href="/auth/register?for=business">
            셀러·파트너 가입 <ArrowUpRight size={16} />
          </Link>
          <Link href="/live">
            라이브 방송 <ArrowUpRight size={16} />
          </Link>
          {children}
        </div>
      </dialog>
    </header>
  );
}

const titles: Record<string, string> = {
  "live-sellers": "방송에서 바로 만나는\n라이브 셀러",
  "group-sellers": "함께 살수록 즐거운\n공동구매",
  products: "다음 방송을 채울\n상품을 찾아보세요",
  "brand-mall": "한곳에 모은\nK 브랜드몰",
  coupon: "초대 쿠폰으로\n회원가를 열어보세요",
  "seller-support": "첫 판매 준비,\n함께 도와드려요",
  roof: "오늘부터 나도\n셀러로 시작하기",
};
const number = (i: number) => String(i + 1).padStart(2, "0");
const last = regularPages.length - 1;

export function RegularSlides({ id, preview, children }: Props) {
  const design = regularDesign(id)!;
  const [index, setIndex] = useState(0);
  const stage = useRef<HTMLDivElement>(null);
  const touch = useRef<{ x: number; y: number } | null>(null);
  const move = (delta: number) => setIndex((prev) => Math.max(0, Math.min(last, prev + delta)));

  useEffect(() => {
    const target = stage.current!;
    let lastEvent = -Infinity,
      lastMove = -Infinity,
      sum = 0;
    function wheel(e: WheelEvent) {
      if (e.ctrlKey || Math.abs(e.deltaX) > Math.abs(e.deltaY)) return;
      e.preventDefault();
      const now = performance.now();
      const gap = now - lastEvent;
      lastEvent = now;
      // 트랙패드의 관성 이벤트를 한 번의 동작으로 묶는다.
      if (now - lastMove < 450 || (gap < 110 && sum === 0)) return;
      sum = (gap > 150 ? 0 : sum) + e.deltaY * (e.deltaMode === 0 ? 1 : 40);
      if (Math.abs(sum) < 24) return;
      move(Math.sign(sum));
      sum = 0;
      lastMove = now;
    }
    function key(e: KeyboardEvent) {
      if (e.defaultPrevented || e.metaKey || e.ctrlKey || e.altKey || document.querySelector("dialog[open]"))
        return;
      if (["ArrowDown", "PageDown", "ArrowUp", "PageUp", "Home", "End"].includes(e.key)) {
        e.preventDefault();
        if (e.key === "Home" || e.key === "End") setIndex(e.key === "Home" ? 0 : last);
        else move(e.key.endsWith("Down") ? 1 : -1);
      }
    }
    target.addEventListener("wheel", wheel, { passive: false });
    window.addEventListener("keydown", key);
    return () => {
      target.removeEventListener("wheel", wheel);
      window.removeEventListener("keydown", key);
    };
  }, []);
  const page = regularPages[index];
  const detail = regularUrl(page.id, preview);
  const action = index === 0 ? regularPages[last].actions[0] : page.actions[0];
  const search = page.id === "live-sellers" || page.id === "group-sellers";
  return (
    <div
      ref={stage}
      className={css.stage}
      role="region"
      aria-label="서비스 슬라이드"
      onTouchStart={(e) => {
        const p = e.touches[0];
        touch.current = e.touches.length === 1 ? { x: p.clientX, y: p.clientY } : null;
      }}
      onTouchCancel={() => {
        touch.current = null;
      }}
      onTouchEnd={(e) => {
        const start = touch.current;
        touch.current = null;
        if (!start) return;
        const p = e.changedTouches[0],
          distance = start.y - p.clientY;
        if (Math.abs(distance) > 42 && Math.abs(distance) > Math.abs(start.x - p.clientX))
          move(Math.sign(distance));
      }}
    >
      {regularPages.map(
        (item, i) =>
          Math.abs(i - index) <= 1 && (
            <picture key={item.id} className={css.art} data-visible={i === index} data-cover={!i}>
              {i === 0 && (
                <source
                  media="(max-width:720px) and (orientation:portrait)"
                  srcSet={regularImage(id, "portrait")}
                />
              )}
              <img src={regularImage(id, item.id)} alt="" fetchPriority={i === index ? "high" : "low"} />
            </picture>
          ),
      )}
      <SeasonLayer layout="regular" />
      <div className={css.copy} aria-live="polite" aria-atomic="true">
        <div key={page.id}>
          <span className={css.kicker}>{index === 0 ? design.edition : page.label}</span>
          <h1>{titles[page.id] ?? design.copy}</h1>
          <p>{index === 0 ? "라이브와 공동구매, 셀러와 고객이 만나는 K 라이브 박스" : page.lead}</p>
        </div>
        <div className={css.slideActions}>
          <Link className={css.cta} href={search ? detail + "#seller-finder" : action.href}>
            {action.label} <ArrowRight size={17} />
          </Link>
          <Link href={detail}>
            {index === 0 ? "서비스 소개" : "이용 안내"} <ArrowUpRight size={15} />
          </Link>
        </div>
      </div>
      <nav className={css.dots} aria-label="슬라이드 선택">
        {regularPages.map((item, i) => (
          <button
            key={item.id}
            title={item.label}
            aria-label={item.label}
            aria-current={i === index ? "step" : undefined}
            onClick={() => setIndex(i)}
          />
        ))}
      </nav>
      <div className={css.pager}>
        <button aria-label="이전 화면" disabled={!index} onClick={() => move(-1)}>
          <ArrowUp size={17} />
        </button>
        <button aria-label="다음 화면" disabled={index === last} onClick={() => move(1)}>
          <ArrowDown size={17} />
        </button>
        <b>{number(index)}</b>
        <span>
          <i style={{ width: ((index + 1) * 100) / (last + 1) + "%" }} />
        </span>
        {number(last)}
      </div>
      {index === last && children}
    </div>
  );
}
