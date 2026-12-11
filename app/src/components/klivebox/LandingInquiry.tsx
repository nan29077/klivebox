"use client";

import { ArrowLeft, Bot, ChevronRight, Clock3, MessageCircle, MessagesSquare, Search, X } from "lucide-react";
import { useEffect, useId, useRef, useState } from "react";
import ContactInquiry, { InquiryLookup } from "./ContactInquiry";
import css from "./landing-inquiry.module.css";

type View = "menu" | "faq" | "contact" | "lookup";
type Faq = { id: string; question: string; answer: string; isActive: boolean; sortOrder: number };
type Settings = { operatingHours: string; lunchBreak: string; faqs: Faq[] };

const titles = { menu: "문의하기", faq: "챗봇 FAQ", contact: "1:1 채팅 상담", lookup: "문의 상태 및 답변 조회" };

export default function LandingInquiry({ className }: { className?: string }) {
  const [view, setView] = useState<View | null>(null);
  const [settings, setSettings] = useState<Settings | null>(null);
  const [faqEnabled, setFaqEnabled] = useState<boolean | null>(null);
  const [query, setQuery] = useState("");
  const [selected, setSelected] = useState<Faq | null>(null);
  const root = useRef<HTMLDivElement>(null);
  const heading = useRef<HTMLHeadingElement>(null);
  const panelBody = useRef<HTMLDivElement>(null);
  const trigger = useRef<HTMLButtonElement>(null);
  const chatSession = useRef("");
  const panelId = useId();
  const open = view !== null;

  useEffect(() => {
    if (!open) return;
    const controller = new AbortController();
    const opts = { cache: "no-store" as const, signal: controller.signal };
    fetch("/api/admin/contact-settings", opts).then((res) => {
      if (!res.ok) throw new Error();
      return res.json();
    }).then((data: Settings) => setSettings(data)).catch(() => {});
    fetch("/api/public/chatbot-status", opts).then((res) => res.json())
      .then((data) => setFaqEnabled(data.enabled === true))
      .catch(() => {});
    const onOutside = (event: PointerEvent) => {
      if (event.target instanceof Node && !root.current?.contains(event.target)) setView(null);
    };
    document.addEventListener("pointerdown", onOutside);
    return () => {
      controller.abort();
      document.removeEventListener("pointerdown", onOutside);
    };
  }, [open]);

  useEffect(() => {
    if (!view) return;
    if (panelBody.current) panelBody.current.scrollTop = 0;
    heading.current?.focus({ preventScroll: true });
  }, [view]);

  function close() {
    setView(null);
    trigger.current?.focus({ preventScroll: true });
  }

  function chooseFaq(faq: Faq) {
    setSelected(faq);
    if (!chatSession.current) chatSession.current = globalThis.crypto?.randomUUID?.() ?? `faq-${Date.now().toString(36)}-${Math.random().toString(36).slice(2)}`;
    void fetch("/api/public/faq-chat-log", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({
        sessionId: chatSession.current, pagePath: window.location.pathname,
        messages: [
          { role: "USER", source: "FAQ_CLICK", text: faq.question },
          { role: "BOT", source: "FAQ_CLICK", text: faq.answer, matched: true },
        ],
      }),
      keepalive: true,
    }).catch(() => {});
  }

  const words = query.trim().toLowerCase().split(/\s+/).filter(Boolean);
  const faqs = (settings?.faqs ?? []).filter((faq) => faq.isActive && words.every((word) =>
    `${faq.question} ${faq.answer}`.toLowerCase().includes(word),
  )).sort((a, b) => a.sortOrder - b.sortOrder);

  return <div ref={root} className={`${css.entry} ${className ?? ""}`} data-landing-inquiry onKeyDown={(event) => {
    event.stopPropagation();
    if (event.key === "Escape" && view) close();
  }}>
    <button ref={trigger} type="button" className={css.trigger} aria-expanded={open} aria-haspopup="dialog" aria-controls={open ? panelId : undefined} onClick={() => {
      if (open) close();
      else {
        setFaqEnabled(null);
        setQuery("");
        setSelected(null);
        chatSession.current = "";
        setView("menu");
      }
    }}>
      <MessagesSquare size={16} aria-hidden="true"/> 문의하기
    </button>
    <section id={panelId} className={css.panel} data-view={view} hidden={!open} role="dialog" aria-labelledby={`${panelId}-heading`}>
      <header className={css.header}>
        {view && view !== "menu" && <button type="button" className={css.iconButton} aria-label="문의 메뉴로 돌아가기" onClick={() => setView("menu")}><ArrowLeft size={17}/></button>}
        <h2 id={`${panelId}-heading`} ref={heading} tabIndex={-1}>{titles[view ?? "menu"]}</h2>
        <button type="button" className={css.iconButton} aria-label="문의 창 닫기" onClick={close}><X size={17}/></button>
      </header>
      <div className={css.body} ref={panelBody}>
        {view === "menu" && <>
          {faqEnabled && <button type="button" className={css.choice} onClick={() => setView("faq")}>
            <span className={css.faqIcon}><Bot size={17}/></span><span><strong>챗봇 FAQ</strong><small>자주 묻는 질문</small></span><ChevronRight size={14}/>
          </button>}
          <button type="button" className={css.choice} onClick={() => setView("contact")}>
            <span className={css.contactIcon}><MessageCircle size={17}/></span><span><strong>1:1 채팅 상담</strong><small>운영팀에 문의 남기기</small></span><ChevronRight size={14}/>
          </button>
          <button type="button" className={css.lookup} onClick={() => setView("lookup")}>문의 상태 및 답변 조회 <ChevronRight size={14}/></button>
        </>}
        {view === "faq" && <div className={css.faq}>
          <label className={css.search}><Search size={16} aria-hidden="true"/><input type="search" value={query} onChange={(event) => setQuery(event.target.value)} placeholder="질문 검색" aria-label="자주 묻는 질문 검색"/></label>
          {selected && <div className={css.answer} role="status"><strong>{selected.question}</strong><p>{selected.answer}</p></div>}
          {faqs.length > 0 ? <ul>{faqs.map((faq) => <li key={faq.id}>
            <button type="button" aria-pressed={selected?.id === faq.id} onClick={() => chooseFaq(faq)}>{faq.question}<ChevronRight size={14} aria-hidden="true"/></button>
          </li>)}</ul> : <p>{settings ? "표시할 질문이 없습니다. 1:1 상담에 문의를 남겨 주세요." : "지금은 FAQ를 불러올 수 없습니다."}</p>}
          <button type="button" className={css.lookup} onClick={() => setView("contact")}>1:1 상담에 문의 남기기 <ChevronRight size={14}/></button>
        </div>}
        <div hidden={view !== "contact"}><ContactInquiry compact/></div>
        <div hidden={view !== "lookup"}><InquiryLookup standalone/></div>
      </div>
      {settings?.operatingHours && <footer className={css.hours}>
        <Clock3 size={14} aria-hidden="true"/><span>{settings.operatingHours}{settings.lunchBreak && <> <span className={css.lunch}>{settings.lunchBreak}</span></>}</span>
      </footer>}
    </section>
  </div>;
}
