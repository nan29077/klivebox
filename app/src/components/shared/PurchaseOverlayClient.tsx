"use client";

import { ShoppingBag } from "lucide-react";
import BrandLogo from "@/components/shared/BrandLogo";
import { useCallback, useEffect, useRef, useState } from "react";
import { findPurchaseSticker, getPurchaseSticker } from "@/lib/purchaseOverlayDesign";
import type { OverlayPurchase } from "@/lib/purchaseOverlay";

/**
 * OBS 구매 알림 오버레이 (투명 배경).
 *  - mode="alert": 새 구매가 들어오면 "○○님 구매 감사합니다!" 를 몇 초 띄운다. 몰리면 한 건씩 차례로.
 *  - mode="list" : 이번 방송 구매를 최신순으로 쌓아 보여준다.
 *
 * 게임 오버레이처럼 짧은 주기로 서버에 묻는다(실시간 연결 없음).
 * 처음 불러온 구매는 '이미 지난 구매' 로 보고 알림을 띄우지 않는다 — OBS 를 켜거나
 * 장면을 바꿀 때마다 지난 구매 알림이 한꺼번에 쏟아지면 안 되기 때문이다.
 */

const POLL_MS = 1500;
const ALERT_SHOW_MS = 4500;
const ALERT_GAP_MS = 500;
/** 사라지는 효과 길이 (ALERT_SHOW_MS 안에 포함) */
const ALERT_OUT_MS = 400;
/** 한꺼번에 몰려도 이 이상은 쌓지 않는다 (방송이 알림으로만 채워지지 않게) */
const ALERT_QUEUE_MAX = 20;
const LIST_ROWS = 8;
const GIFT_STICKER = getPurchaseSticker("heart-ribbon-gift").src;

// K LIVE BOX 톤(tailwind volt/obsidian, 라이브 뷰어 다크 UI)과 같은 색
const VOLT = "#1F66D6";
const INK = "#14223E";
const BLUSH = "#FFD2E3";
const SKY = "#92B8FF";
const CREAM = "#EFF5FF";
const PANEL_BG = "rgba(15,26,52,.94)";
const SPARKLE_POINTS = "12,1 15,9 23,12 15,15 12,23 9,15 1,12 9,9";
/** 감사 알림 위로 떠오르는 K LIVE BOX 포인트 장식 */
const SPARKLES = [
  { left: "8%", delay: 0, size: 2.6 },
  { left: "30%", delay: 0.35, size: 1.8 },
  { left: "62%", delay: 0.15, size: 2.2 },
  { left: "86%", delay: 0.5, size: 1.6 },
];

const DEMO: OverlayPurchase[] = [
  { id: "d1", name: "송이팬", product: "블랙 오버핏 티셔츠", at: "" },
  { id: "d2", name: "김*희", product: "데일리 니트 외 1건", at: "" },
  { id: "d3", name: "라이브단골", product: "와이드 데님 팬츠", at: "" },
];

/** 짧은 축하음 — 파일 없이 브라우저에서 바로 만든다 */
function playChime() {
  try {
    const Ctx = window.AudioContext || (window as any).webkitAudioContext;
    if (!Ctx) return;
    const ctx = new Ctx();
    const notes = [880, 1108.73, 1318.51]; // A5 C#6 E6
    notes.forEach((freq, i) => {
      const osc = ctx.createOscillator();
      const gain = ctx.createGain();
      const t = ctx.currentTime + i * 0.12;
      osc.type = "sine";
      osc.frequency.value = freq;
      gain.gain.setValueAtTime(0, t);
      gain.gain.linearRampToValueAtTime(0.25, t + 0.02);
      gain.gain.exponentialRampToValueAtTime(0.001, t + 0.5);
      osc.connect(gain).connect(ctx.destination);
      osc.start(t);
      osc.stop(t + 0.55);
    });
    setTimeout(() => void ctx.close().catch(() => {}), 1200);
  } catch {
    /* 소리를 못 내도 화면 알림은 그대로 */
  }
}

export default function PurchaseOverlayClient({
  mode,
  overlayKey,
  demo = false,
  previewStickerId = "",
}: {
  mode: "alert" | "list";
  overlayKey: string;
  demo?: boolean;
  previewStickerId?: string;
}) {
  const [purchases, setPurchases] = useState<OverlayPurchase[]>(demo ? DEMO : []);
  const [current, setCurrent] = useState<OverlayPurchase | null>(null);
  // 같은 구매가 다시 떠도(예시 모드) 등장 애니메이션이 매번 처음부터 돌도록 쓰는 번호
  const [alertSeq, setAlertSeq] = useState(0);
  const [leaving, setLeaving] = useState(false);
  const [stickerId, setStickerId] = useState("");
  const [invalid, setInvalid] = useState(false);

  const seenRef = useRef<Set<string> | null>(null);
  const queueRef = useRef<OverlayPurchase[]>([]);
  const showingRef = useRef(false);
  const soundRef = useRef(true);

  // OBS 합성용 완전 투명 — globals.css 의 배경·장식 캔버스를 걷어낸다 (게임 오버레이와 같은 처리)
  useEffect(() => {
    const html = document.documentElement;
    const body = document.body;
    for (const el of [html, body]) {
      el.style.setProperty("background", "transparent", "important");
      el.style.setProperty("background-image", "none", "important");
    }
    document.querySelectorAll("body > canvas").forEach((c) => {
      (c as HTMLElement).style.display = "none";
    });
  }, []);

  // 알림 큐를 한 건씩 꺼내 보여준다
  const showNext = useCallback(() => {
    const next = queueRef.current.shift();
    if (!next) {
      showingRef.current = false;
      setCurrent(null);
      return;
    }
    showingRef.current = true;
    setCurrent(next);
    setLeaving(false);
    setAlertSeq((n) => n + 1);
    if (soundRef.current) playChime();
    setTimeout(() => setLeaving(true), ALERT_SHOW_MS - ALERT_OUT_MS);
    setTimeout(() => {
      setCurrent(null);
      setTimeout(showNext, ALERT_GAP_MS);
    }, ALERT_SHOW_MS);
  }, []);

  const enqueue = useCallback(
    (items: OverlayPurchase[]) => {
      queueRef.current.push(...items);
      if (queueRef.current.length > ALERT_QUEUE_MAX) {
        queueRef.current = queueRef.current.slice(-ALERT_QUEUE_MAX);
      }
      if (!showingRef.current) showNext();
    },
    [showNext],
  );

  // 예시 모드 — 실제 구매 대신 예시 알림을 돌려 가며 띄운다
  useEffect(() => {
    if (!demo || mode !== "alert") return;
    let i = 0;
    enqueue([DEMO[i++ % DEMO.length]]);
    const t = setInterval(() => enqueue([DEMO[i++ % DEMO.length]]), ALERT_SHOW_MS + ALERT_GAP_MS + 1500);
    return () => clearInterval(t);
  }, [demo, mode, enqueue]);

  const poll = useCallback(async () => {
    try {
      const res = await fetch(`/api/overlay/purchases?k=${encodeURIComponent(overlayKey)}`, { cache: "no-store" });
      if (res.status === 404) {
        setInvalid(true);
        return;
      }
      if (!res.ok) return;
      const data: { sound: boolean; purchases: OverlayPurchase[]; stickerId?: string } = await res.json();
      setInvalid(false);
      soundRef.current = data.sound !== false;
      setStickerId(getPurchaseSticker(data.stickerId).id);
      const list = Array.isArray(data.purchases) ? data.purchases : [];
      setPurchases(list);

      if (seenRef.current === null) {
        // 처음 불러온 구매는 알림 없이 '본 것' 으로 둔다
        seenRef.current = new Set(list.map((p) => p.id));
        return;
      }
      const seen = seenRef.current;
      const fresh = list.filter((p) => !seen.has(p.id));
      fresh.forEach((p) => seen.add(p.id));
      // 오래된 것부터 차례로 띄운다
      if (fresh.length > 0 && mode === "alert") enqueue([...fresh].reverse());
    } catch {
      /* 일시적인 네트워크 오류 — 다음 주기에 다시 묻는다 */
    }
  }, [overlayKey, mode, enqueue]);

  useEffect(() => {
    if (demo) return;
    void poll();
    const t = setInterval(poll, POLL_MS);
    return () => clearInterval(t);
  }, [demo, poll]);

  const keyframes = (
    <style dangerouslySetInnerHTML={{ __html: `
      @keyframes po-pop { 0% { opacity: 0; transform: translateY(6vw) scale(.9) } 60% { opacity: 1; transform: translateY(-.6vw) scale(1.02) } 100% { opacity: 1; transform: none } }
      @keyframes po-out { 0% { opacity: 1; transform: none } 100% { opacity: 0; transform: translateY(-3vw) scale(.96) } }
      @keyframes po-mark { 0% { opacity: 0; transform: translate(-4vw, 3vw) rotate(-18deg) scale(.6) } 55% { opacity: 1; transform: translate(.4vw, -.6vw) rotate(6deg) scale(1.06) } 100% { opacity: 1; transform: none } }
      @keyframes po-float { 0%, 100% { transform: translateY(0) rotate(-4deg) } 50% { transform: translateY(-1.2vw) rotate(4deg) } }
      @keyframes po-glow { 0%, 100% { box-shadow: 0 0 1.2vw rgba(0,80,200,.35), 0 1.6vw 4vw rgba(0,0,0,.45) } 50% { box-shadow: 0 0 3vw rgba(0,80,200,.7), 0 1.6vw 4vw rgba(0,0,0,.45) } }
      @keyframes po-sparkle { 0% { opacity: 0; transform: translateY(0) scale(.4) rotate(0) } 25% { opacity: 1 } 100% { opacity: 0; transform: translateY(-14vw) scale(1) rotate(80deg) } }
      @keyframes po-row { 0% { opacity: 0; transform: translateX(-4vw) } 100% { opacity: 1; transform: none } }
      @keyframes po-new { 0% { background-color: rgba(0,80,200,.35) } 100% { background-color: rgba(0,80,200,.1) } }
      .po-surface { background-image: url("data:image/svg+xml,%3Csvg xmlns='http://www.w3.org/2000/svg' width='24' height='24'%3E%3Ccircle cx='3' cy='3' r='1.2' fill='%23FFD2D7' fill-opacity='0.06'/%3E%3C/svg%3E"); }
    ` }} />
  );

  // 주소가 틀렸을 때는 방송에 아무것도 나가지 않게 비워 두되, 미리보기에서 알 수 있게 작게 남긴다
  if (invalid) {
    return (
      <div className="p-3 text-[12px] font-bold text-white/80" style={{ textShadow: "0 1px 2px #000" }}>
        오버레이 주소가 올바르지 않습니다. 셀러 화면에서 주소를 다시 복사해 주세요.
      </div>
    );
  }

  const selectedSticker = findPurchaseSticker(demo ? previewStickerId : stickerId);

  if (mode === "alert") {
    const defaultSticker = alertSeq % 2 === 0 ? GIFT_STICKER : getPurchaseSticker("").src;
    const sticker = selectedSticker?.src ?? defaultSticker;
    return (
      <div className="h-[100dvh] w-screen flex items-center justify-center overflow-hidden p-[3vw]">
        {keyframes}
        {current && (
          <div
            key={alertSeq}
            className="relative max-w-full"
            style={{ animation: leaving ? `po-out ${ALERT_OUT_MS}ms ease-in both` : "po-pop .55s cubic-bezier(.2,.9,.3,1.2) both" }}
          >
            {/* 올라가며 사라지는 반짝임 */}
            {SPARKLES.map((h, i) => (
              <svg
                key={i}
                viewBox="0 0 24 24"
                className="absolute top-[10%] pointer-events-none"
                style={{ left: h.left, width: `${h.size}vw`, height: `${h.size}vw`, animation: `po-sparkle 2.4s ease-out ${h.delay}s both` }}
              >
                <polygon points={SPARKLE_POINTS} fill="none" stroke={BLUSH} strokeWidth="1.8" strokeLinejoin="round" />
              </svg>
            ))}

            <div
              className="po-surface relative flex items-center gap-[3vw] rounded-[3.5vw] pl-[3vw] pr-[5vw] py-[2.6vw]"
              style={{ backgroundColor: PANEL_BG, border: `0.35vw solid ${VOLT}`, animation: "po-glow 2s ease-in-out infinite" }}
            >
              <div
                className="flex-none w-[15vw] h-[15vw] rounded-full flex items-center justify-center"
                style={{ background: "linear-gradient(145deg, #FCF0F7 0%, #E8F2FF 75%)", border: `0.35vw solid ${SKY}`, animation: "po-mark .7s ease-out both" }}
              >
                {/* eslint-disable-next-line @next/next/no-img-element */}
                <img src={sticker} alt="" width={320} height={320}
                  className="h-[13vw] w-[13vw] object-contain"
                  style={{ animation: "po-float 2.4s ease-in-out .7s infinite" }} />
              </div>
              <div className="min-w-0 text-left">
                <span
                  className="inline-block rounded-full px-[1.6vw] py-[.5vw] font-display font-bold text-[2vw] leading-none tracking-wide"
                  style={{ background: BLUSH, color: INK }}
                >
                  THANK YOU
                </span>
                <p className="font-display text-white leading-tight break-keep text-[5.6vw] mt-[1vw]">
                  {current.name}
                  <span style={{ color: BLUSH }}>님</span>
                </p>
                {current.product && (
                  <p className="font-semibold text-white/70 leading-snug break-keep text-[2.6vw] mt-[.4vw] line-clamp-2">
                    {current.product}
                  </p>
                )}
                <p className="font-display leading-tight text-[3.8vw] mt-[.8vw]" style={{ color: BLUSH }}>
                  구매 감사합니다!
                </p>
              </div>
            </div>
          </div>
        )}
      </div>
    );
  }

  const rows = purchases.slice(0, LIST_ROWS);
  const newestId = rows[0]?.id;
  return (
    <div className="h-[100dvh] w-screen overflow-hidden p-[3vw]">
      {keyframes}
      <div
        className="po-surface rounded-[5vw] overflow-hidden"
        style={{ backgroundColor: PANEL_BG, border: "0.5vw solid rgba(0,80,200,.55)", boxShadow: "0 3vw 8vw rgba(0,0,0,.45)" }}
      >
        <div className="flex items-center gap-[2.5vw] px-[5vw] py-[4vw] border-b" style={{ borderColor: "rgba(0,80,200,.25)" }}>
          <BrandLogo symbolOnly alt="K 라이브 박스" className="w-[9vw] h-[9vw] flex-none rounded-[2vw] bg-white p-[.8vw]" />
          <p className="flex-1 min-w-0 font-display text-white text-[6.4vw] leading-none truncate">실시간 구매</p>
          <span
            className="flex-none rounded-full px-[3vw] py-[1.4vw] font-display text-[4.6vw] leading-none tabular-nums"
            style={{ background: BLUSH, color: INK }}
          >
            {purchases.length}건
          </span>
        </div>
        {rows.length === 0 ? (
          <div className="flex items-center gap-[3vw] px-[5vw] py-[5vw]">
            <span
              className="flex-none w-[13vw] h-[13vw] rounded-full flex items-center justify-center"
              style={{ background: CREAM, border: `0.5vw solid ${VOLT}` }}
            >
              {/* eslint-disable-next-line @next/next/no-img-element */}
              <img src={GIFT_STICKER} alt="" width={320} height={320}
                className="h-[11vw] w-[11vw] object-contain" />
            </span>
            <p className="text-white/70 font-display text-[4.6vw] leading-snug break-keep">첫 구매를 기다리고 있어요</p>
          </div>
        ) : (
          <ul className="p-[2.5vw] space-y-[1.5vw]">
            {rows.map((p) => {
              const isNew = p.id === newestId;
              return (
                <li
                  key={p.id}
                  className="flex items-center gap-[3vw] rounded-[3vw] px-[3vw] py-[2.4vw]"
                  style={{
                    animation: isNew ? "po-row .4s ease-out both, po-new 2.5s ease-out both" : "po-row .4s ease-out both",
                    backgroundColor: isNew ? "rgba(0,80,200,.1)" : "rgba(255,255,255,.04)",
                  }}
                >
                  <ShoppingBag aria-hidden="true" className="flex-none w-[6vw] h-[6vw]" color={isNew ? BLUSH : SKY} strokeWidth={1.75} />
                  <div className="min-w-0 flex-1">
                    <p className="font-display text-white text-[5vw] leading-tight truncate">
                      {p.name}
                      <span style={{ color: BLUSH }}>님</span>
                    </p>
                    {p.product && <p className="text-white/60 font-semibold text-[3.6vw] leading-snug truncate">{p.product}</p>}
                  </div>
                </li>
              );
            })}
          </ul>
        )}
      </div>
    </div>
  );
}
