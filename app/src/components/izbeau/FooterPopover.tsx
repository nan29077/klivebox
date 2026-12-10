"use client";
import { useEffect, useRef, useState, type MouseEvent } from "react";
import { X } from "lucide-react";
import type { SiteConfig } from "@/lib/izbeau/config";
import type { FooterSettings } from "@/lib/settings";
export default function FooterPopover({
  business,
  config,
}: {
  business: FooterSettings;
  config: SiteConfig["footer"];
}) {
  const [popup, setPopup] = useState<{ title: string; src?: string } | null>(
    null,
  );
  const dialog = useRef<HTMLDialogElement>(null);
  useEffect(() => {
    if (!popup) {
      dialog.current?.close();
      return;
    }
    dialog.current?.showModal();
    const previous = document.body.style.overflow;
    document.body.style.overflow = "hidden";
    window.dispatchEvent(new CustomEvent("izbeau-menu", { detail: true }));
    return () => {
      document.body.style.overflow = previous;
      window.dispatchEvent(new CustomEvent("izbeau-menu", { detail: false }));
    };
  }, [popup]);
  const openLink = (
    event: MouseEvent<HTMLAnchorElement>,
    href: string,
    title: string,
  ) => {
    if (
      event.button !== 0 ||
      event.metaKey ||
      event.ctrlKey ||
      event.shiftKey ||
      event.altKey
    )
      return;
    const url = new URL(href, location.origin);
    const match = url.pathname.match(/^\/support\/(terms|privacy|shipping)$/);
    if (url.origin !== location.origin || !match) return;
    event.preventDefault();
    event.stopPropagation();
    setPopup({ title, src: `/service-info/${match[1]}${url.hash}` });
  };
  return (
    <footer className="iz-footer">
      <div className="iz-footer-brand">
        <span className="iz-footer-copy">© K LIVE BOX</span>
        <button
          type="button"
          className="iz-footer-biz"
          onClick={() => setPopup({ title: "사업자정보" })}
        >
          사업자정보
        </button>
      </div>
      <nav aria-label="약관 및 공지">
        {config.links.map((link, index) => (
          <a
            key={index}
            href={link.href}
            data-info-popup={/^\/support\/(terms|privacy|shipping)$/.test(new URL(link.href,"http://127.0.0.1:3099").pathname) ? "true" : undefined}
            onClick={(event) => openLink(event, link.href, link.label)}
          >
            {link.label}
          </a>
        ))}
        <button
          type="button"
          onClick={() =>
            setPopup({ title: "공지사항", src: "/service-info/notices" })
          }
        >
          공지사항
        </button>
      </nav>
      <dialog
        ref={dialog}
        className="iz-info-dialog"
        aria-labelledby="iz-info-title"
        onClose={() => setPopup(null)}
        onClick={(event) => {
          if (event.target !== event.currentTarget) return;
          const r = event.currentTarget.getBoundingClientRect();
          if (
            event.clientX < r.left ||
            event.clientX > r.right ||
            event.clientY < r.top ||
            event.clientY > r.bottom
          )
            setPopup(null);
        }}
      >
        <header>
          <h2 id="iz-info-title">{popup?.title}</h2>
          <button
            type="button"
            aria-label="팝업 닫기"
            onClick={() => setPopup(null)}
          >
            <X size={20} />
          </button>
        </header>
        {popup?.src ? (
          <iframe key={popup.src} src={popup.src} title={popup.title} />
        ) : (
          <div className="iz-info-business">
            <strong>{business.companyName}</strong>
            <dl>
              <dt>대표</dt>
              <dd>{business.ceoName}</dd>
              <dt>사업자등록번호</dt>
              <dd>{business.bizNum}</dd>
              <dt>통신판매업신고</dt>
              <dd>{business.mailOrderNum}</dd>
              <dt>주소</dt>
              <dd>{business.address}</dd>
              <dt>고객 문의</dt>
              <dd>{business.phone}</dd>
            </dl>
            <p>{config.notice}</p>
          </div>
        )}
      </dialog>
    </footer>
  );
}
