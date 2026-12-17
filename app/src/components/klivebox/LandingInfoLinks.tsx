"use client";

import dynamic from "next/dynamic";
import Link from "next/link";
import { useEffect, useId, useRef, useState, useSyncExternalStore } from "react";
import { createPortal } from "react-dom";
import { ArrowRight, X } from "lucide-react";
import {
  infoLinks, infoStyles, infoTitle, scrollTheme,
  type InfoLink, type InfoSlug, type InfoTheme, type LandingInfo,
} from "@/lib/klivebox/landingInfo";
import css from "./landing-info.module.css";

const LandingInfoBody = dynamic(() => import("./LandingInfoBody"), {
  loading: () => <p role="status">불러오는 중…</p>,
});
const mobile = "(max-width: 767px), (max-width: 950px) and (max-height: 540px) and (pointer: coarse)";

function subscribe(listener: () => void) {
  const media = window.matchMedia(mobile);
  media.addEventListener("change", listener);
  return () => media.removeEventListener("change", listener);
}
const canOpenSheet = () => window.matchMedia(mobile).matches && !!window.HTMLDialogElement?.prototype.showModal;

export default function LandingInfoLinks({ theme = scrollTheme, current }: { theme?: InfoTheme; current?: InfoSlug }) {
  const isMobile = useSyncExternalStore(subscribe, canOpenSheet, () => false);
  const [active, setActive] = useState<InfoLink | null>(null);
  const trigger = useRef<HTMLAnchorElement>(null);
  return (
    <>
      {infoLinks.map((link) => (
        <Link
          key={link.slug}
          href={link.path + "?" + theme.query}
          prefetch={false}
          data-info-popup={isMobile || undefined}
          aria-haspopup={isMobile ? "dialog" : undefined}
          aria-current={link.slug === current ? "page" : undefined}
          onClick={(event) => {
            if (event.button !== 0 || event.metaKey || event.ctrlKey || event.shiftKey || event.altKey ||
                !isMobile) return;
            event.preventDefault();
            trigger.current = event.currentTarget;
            setActive(link);
          }}
        >
          {link.label}
          {current && <ArrowRight size={16} aria-hidden="true" />}
        </Link>
      ))}
      {active && createPortal(
        <InfoSheet link={active} theme={theme} onClose={() => {
          setActive(null);
          trigger.current?.focus({ preventScroll: true });
        }} />,
        document.body,
      )}
    </>
  );
}

function InfoSheet({ link, theme, onClose }: { link: InfoLink; theme: InfoTheme; onClose: () => void }) {
  const dialog = useRef<HTMLDialogElement>(null);
  const startY = useRef<number | null>(null);
  const titleId = useId();
  const [info, setInfo] = useState<LandingInfo | null>(null);
  const [failed, setFailed] = useState(false);
  const title = info ? infoTitle(info) : link.label;

  useEffect(() => {
    const sheet = dialog.current!;
    sheet.showModal();
    const media = window.matchMedia(mobile);
    const resize = () => { if (!media.matches) sheet.close(); };
    media.addEventListener("change", resize);
    const controller = new AbortController();
    fetch("/api/public/landing-info/" + link.slug, { signal: controller.signal, cache: "no-store" })
      .then((response) => {
        if (!response.ok) throw new Error();
        return response.json();
      })
      .then(setInfo)
      .catch(() => { if (!controller.signal.aborted) setFailed(true); });
    return () => {
      controller.abort();
      media.removeEventListener("change", resize);
    };
  }, [link.slug]);

  function dismiss() {
    const sheet = dialog.current!;
    if (window.matchMedia("(prefers-reduced-motion: reduce)").matches) {
      sheet.close();
      return;
    }
    const motion = sheet.animate([{ translate: "0 100%" }], { duration: 180, easing: "ease-in", fill: "forwards" });
    motion.onfinish = () => sheet.close();
  }

  function release(close: boolean) {
    startY.current = null;
    const sheet = dialog.current!;
    sheet.style.removeProperty("transition");
    if (close) dismiss();
    else sheet.style.removeProperty("translate");
  }

  return (
    <dialog
      ref={dialog}
      className={css.sheet}
      style={infoStyles(theme)}
      data-regular={theme.regular}
      aria-labelledby={titleId}
      onClose={onClose}
      onCancel={(event) => {
        event.preventDefault();
        dismiss();
      }}
      onClick={(event) => {
        if (event.target === event.currentTarget && event.clientY < event.currentTarget.getBoundingClientRect().top)
          dismiss();
      }}
      onKeyDown={(event) => event.stopPropagation()}
      onTouchStart={(event) => event.stopPropagation()}
      onTouchEnd={(event) => event.stopPropagation()}
    >
      <div
        className={css.grip}
        aria-hidden="true"
        onPointerDown={(event) => {
          if (!event.isPrimary || event.button !== 0) return;
          event.currentTarget.setPointerCapture(event.pointerId);
          startY.current = event.clientY;
          dialog.current!.style.transition = "none";
        }}
        onPointerMove={(event) => {
          if (event.isPrimary && startY.current !== null)
            dialog.current!.style.translate = "0 " + Math.max(0, event.clientY - startY.current) + "px";
        }}
        onPointerUp={(event) => {
          if (event.isPrimary && startY.current !== null) release(event.clientY - startY.current > 64);
        }}
        onPointerCancel={() => release(false)}
      />
      <div className={css.sheetHeading}>
        <h2 id={titleId} className={css.title}>{title}</h2>
        <button type="button" aria-label="닫기" onClick={dismiss}>
          <X size={21} aria-hidden="true" />
        </button>
      </div>
      <div className={css.scroll} tabIndex={0} role="region" aria-labelledby={titleId}>
        {info ? <LandingInfoBody info={info} /> : failed ? (
          <p role="alert">안내를 불러오지 못했습니다. <a href={link.path + "?" + theme.query}>페이지에서 열기</a></p>
        ) : <p role="status">불러오는 중…</p>}
      </div>
    </dialog>
  );
}
