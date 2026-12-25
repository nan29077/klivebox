"use client";

import { useCallback, useEffect, useRef, useState } from "react";
import Link from "next/link";
import { createPortal } from "react-dom";
import { AudioLines, Mic, MicOff, X, Camera, Loader2, Package, RotateCcw, Volume2, Info, Radio, Clock3, Settings2, Store, Check, ArrowUpRight, Truck, MousePointerClick, CircleStop, PackageOpen } from "lucide-react";
import IvsPlayer from "@/components/live/IvsPlayer";
import { roomFetch } from "@/lib/live/roomClient";
import { SHOP_TARGET } from "@/lib/live/assistantShared";
import { nameCardDisplaySrc } from "@/lib/live/nameCardShared";
import { useLiveScreenWakeLock } from "@/lib/live/useLiveScreenWakeLock";
import WakeWordField from "@/components/seller/live/WakeWordField";
import ShippingDefaults, { LiveShippingEditor } from "./LiveShippingEditor";
import { describeShipping, type LiveShipping } from "./LiveShippingField";
import { useVoiceEars, type EarMode } from "@/lib/live/useVoiceEars";
import { DEFAULT_WAKE_WORD, VOICE_FIELDS, WAKE_AWAKE_MS, emptyDraft, resolveAnswer, isVoiceConfirmation, mergeFill, missingFields, priceWarning, wantsRestart, type VoiceCommand, type VoiceDraft as Pending, type VoiceField } from "@/lib/live/voiceCommand";

/**
 * AI 비서 — 말로 등록 화면 (2026-12-24)
 * 방송을 찍는 기기가 아닌 다른 기기에서 켜 두고, 말로 상품을 등록·수정한다.
 * 라이브 셀러는 /seller/live/assistant, 파트너·에이전시는 채널 방송실의 AI 비서 메뉴 위에 전체 화면으로 연다.
 *  · 듣기: lib/live/useVoiceEars → api/seller/live/assistant/hear (소리 → 글 → 명령)
 *  · 등록: api/seller/live/quick-product · 수정: api/seller/live/assistant/command
 *  · 부르거나 [말하기]를 누르면 상품명 → 가격 → 재고 수량 → 배송비를 하나씩 묻는다. 한 번에 말한 내용은 건너뛰고 빠진 것만 묻는다(2026-12-25).
 *  · 등록은 내용을 보여 주고 "등록할까요?"라고 물은 뒤, 따로 한 대답이 "응, 등록해 줘"일 때만 한다.
 *  · 자체 송출 방송은 이 화면에서 우리 방송을 소리 없이 틀어 그 장면을 상품 사진으로 쓴다(실패하면 상품명·가격 카드).
 *  · YouTube만 방송(SHOP_TARGET)은 방송 기록 없이 셀러샵 "현재 라이브 중 상품"에 올린다.
 */
type Live = { id: string; title: string; status: string; platform: string | null; playbackUrl?: string | null };
type Item = LiveShipping & { no: number; productId: string; name: string; price: number; stock: number; thumbnail: string | null; featured: boolean; voice: boolean; lastVoice: boolean; editable: boolean };

const MODE_KEY = "klb.assistant.mode";
const won = (n: number | null) => (n ? `${n.toLocaleString("ko-KR")}원` : "—");
const stayAwakeUntil = () => Date.now() + WAKE_AWAKE_MS;

const ASK: Record<VoiceField, { label: string; question: string; examples: string[] }> = {
  name: { label: "상품명", question: "상품명을 말해 주세요.", examples: ["꽃무늬 원피스"] },
  price: { label: "가격", question: "가격을 말해 주세요.", examples: ["2만 9천 원"] },
  stock: { label: "재고", question: "재고 수량을 말해 주세요.", examples: ["10개"] },
  shippingFee: { label: "배송비", question: "배송비를 말해 주세요.", examples: ["3천 원", "무료배송", "기본 배송비"] },
};
const CONFIRM = "등록할까요?";
function askText(p: Pending) {
  const field = missingFields(p)[0];
  return field ? ASK[field].question : CONFIRM;
}
/** 확인 질문은 대답하는 말까지 읽어 준다. 스피커 소리가 다시 들어와도 승인으로 읽히지 않게 “말해 주세요”로 끝낸다. */
const speakText = (p: Pending) => missingFields(p).length ? askText(p) : `${CONFIRM} 맞으면, 응 등록해 줘, 라고 말해 주세요.`;
const isEmpty = (p: Pending) => !p.name && !p.price && p.stock === null && p.shippingFee === null && p.freeShippingThreshold === null;

async function call(url: string, init?: RequestInit) {
  const res = await roomFetch(url, { cache: "no-store", ...init });
  const data = await res.json().catch(() => ({}));
  if (!res.ok) throw new Error(data?.error || "요청을 처리하지 못했어요.");
  return data;
}
const post = (url: string, body: unknown) => call(url, { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify(body) });

/** 가운데를 정사각형으로 잘라 JPEG 로. 그림을 읽을 수 없거나 거의 한 가지 색(검은 화면)이면 null */
async function squareJpeg(src: CanvasImageSource, w: number, h: number): Promise<Blob | null> {
  if (!w || !h) return null;
  const side = Math.min(w, h);
  const canvas = document.createElement("canvas");
  canvas.width = canvas.height = Math.min(1000, side);
  const g = canvas.getContext("2d");
  if (!g) return null;
  try {
    g.drawImage(src, (w - side) / 2, (h - side) / 2, side, side, 0, 0, canvas.width, canvas.height);
    const px = g.getImageData(0, 0, canvas.width, canvas.height).data;
    let min = 255, max = 0;
    for (let i = 0; i < px.length; i += 4 * 97) { const v = (px[i] + px[i + 1] + px[i + 2]) / 3; if (v < min) min = v; if (v > max) max = v; }
    if (max - min < 12) return null;
  } catch { return null; }
  return new Promise((resolve) => canvas.toBlob((b) => resolve(b), "image/jpeg", 0.9));
}

async function uploadPhoto(blob: Blob): Promise<string> {
  const form = new FormData();
  form.append("files", new File([blob], "voice-product.jpg", { type: "image/jpeg" }));
  const data = await call("/api/upload", { method: "POST", body: form });
  const url = Array.isArray(data?.urls) ? data.urls[0] : null;
  if (typeof url !== "string" || !url) throw new Error("사진을 올리지 못했어요.");
  return url;
}

const SHOP_LIVE: Live = { id: SHOP_TARGET, title: "YouTube만 방송 (셀러샵에서 판매)", status: "READY", platform: "SHOP" };

export default function LiveAssistantScreen({ onClose, onManage }: { onClose: () => void; onManage?: () => void }) {
  const [lives, setLives] = useState<Live[]>([]);
  const [liveId, setLiveId] = useState("");
  const [items, setItems] = useState<Item[]>([]);
  const [wakeWord, setWakeWord] = useState(DEFAULT_WAKE_WORD);
  const [aiReady, setAiReady] = useState(true);
  const [mode, setMode] = useState<EarMode>("wake");
  const [listening, setListening] = useState(false);
  const [pending, showPending] = useState<Pending | null>(null);
  const [asking, setAsking] = useState(false);
  const [heard, setHeard] = useState("");
  const [note, setNote] = useState("");
  const [busy, setBusy] = useState(false);
  const [loaded, setLoaded] = useState(false);
  const [loadError, setLoadError] = useState("");
  const [askEnd, setAskEnd] = useState(false);
  const [canShop, setCanShop] = useState(true);
  const [shopSlug, setShopSlug] = useState("");
  const [shippingDefaults, setShippingDefaults] = useState<LiveShipping | null>(null);
  const [editingShipping, setEditingShipping] = useState(false);
  const [endedUntil, setEndedUntil] = useState<Date | null>(null);

  const pendingRef = useRef<Pending | null>(null);
  const reviewDialog = useRef<HTMLDialogElement>(null);
  const prompting = useRef(false);
  const reviewed = useRef<{ draft: Pending; after: number } | null>(null);
  const itemsRef = useRef<Item[]>([]);
  const awakeUntil = useRef(0);
  const reasked = useRef(false);
  const arm = useRef(() => {});
  const queue = useRef<Promise<void>>(Promise.resolve());
  const session = useRef<AbortController | null>(null);
  const registering = useRef(false);
  const previousAfterCancel = useRef<string | undefined>(undefined);
  const itemRequest = useRef(0);
  const previewBox = useRef<HTMLDivElement>(null);
  const photoInput = useRef<HTMLInputElement>(null);
  const photoTarget = useRef<Item | null>(null);
  const setPending = useCallback((p: Pending | null) => {
    setEditingShipping(false);
    reviewed.current = null;
    prompting.current = Boolean(p);
    pendingRef.current = p;
    setNote("");
    showPending(p);
  }, []);

  // 내용을 실제로 표시한 뒤 질문한다. 답변은 이 질문이 끝난 후 시작한 별도 발화만 인정한다.
  useEffect(() => {
    if (!pending || !listening || editingShipping) return;
    const dialog = reviewDialog.current;
    if (dialog && !dialog.open) {
      if (dialog.showModal) dialog.showModal();
      else dialog.setAttribute("open", "");
      dialog.querySelector<HTMLElement>("#voice-question")?.focus({ preventScroll: true });
    }
    const synth = window.speechSynthesis;
    let speech: SpeechSynthesisUtterance | null = null;
    let timer = 0;
    const done = () => {
      window.clearTimeout(timer);
      if (speech) speech.onend = speech.onerror = null;
      speech = null;
      if (pendingRef.current !== pending) return;
      prompting.current = false;
      setAsking(false);
      if (!missingFields(pending).length) reviewed.current = { draft: pending, after: Date.now() };
      awakeUntil.current = stayAwakeUntil();
      // 버튼 방식도 질문마다 다시 누르지 않고 이어서 대답할 수 있다.
      if (mode === "button" && !document.hidden) arm.current();
    };
    const ask = () => {
      if (document.hidden || !synth || !window.SpeechSynthesisUtterance || synth.speaking) return done();
      try {
        // 화면에 상품 정보를 표시하고 기기 음성으로 질문만 읽는다.
        speech = new SpeechSynthesisUtterance(speakText(pending));
        speech.lang = "ko-KR";
        speech.onend = speech.onerror = done;
        timer = window.setTimeout(() => { done(); synth.cancel(); }, missingFields(pending).length ? 4500 : 9000);
        synth.speak(speech);
      } catch { done(); }
    };
    setAsking(true);
    const frame = window.requestAnimationFrame(ask);
    return () => {
      window.cancelAnimationFrame(frame);
      window.clearTimeout(timer);
      if (speech) {
        speech.onend = speech.onerror = null;
        synth?.cancel();
      }
      reviewed.current = null;
      if (!pendingRef.current) prompting.current = false;
    };
  }, [pending, listening, editingShipping, mode]);

  // 듣기를 끄거나 방송·방식을 바꾼 뒤 늦게 도착한 응답은 명령으로 실행하지 않는다.
  const resetSession = useCallback((start: boolean) => {
    session.current?.abort();
    session.current = start ? new AbortController() : null;
    queue.current = Promise.resolve();
    awakeUntil.current = 0;
  }, []);
  useEffect(() => () => resetSession(false), [resetSession]);

  const live = lives.find((l) => l.id === liveId) ?? null;
  const isIvs = live?.platform === "IVS";
  const isLive = live?.status === "LIVE";
  const isShop = liveId === SHOP_TARGET;
  const shopReady = isShop && !isLive;

  const loadItems = useCallback(async (id: string) => {
    const request = ++itemRequest.current;
    const data = await call(`/api/seller/live/assistant/command?liveId=${encodeURIComponent(id)}`);
    if (request !== itemRequest.current) return;
    setWakeWord(data.wakeWord || DEFAULT_WAKE_WORD);
    setAiReady(data.aiReady !== false);
    setCanShop(data.canShop !== false);
    setShopSlug(data.shopSlug || "");
    setShippingDefaults(data.shippingDefaults ?? null);
    if (id === SHOP_TARGET && data.live?.status === "READY") {
      // 아직 시작하지 않았거나, 다른 기기에서 끝낸 경우 시작 안내로 돌아간다
      resetSession(false);
      setListening(false);
      if (pendingRef.current) setPending(null);
    } else if (!data.live || !["LIVE", "SCHEDULED"].includes(data.live.status)) {
      resetSession(false);
      setListening(false);
      setPending(null);
      setLoadError("방송이 종료되었거나 목록이 바뀌었어요.");
      return;
    }
    // 셀러 방송 목록에는 재생 주소가 없다. 본인 방송의 현재 상태와 재생 주소를 함께 갱신한다.
    setLives((list) => list.map((l) => l.id === id ? { ...l, ...data.live } : l));
    itemsRef.current = data.products || [];
    setItems(itemsRef.current);
    return data.live as Live;
  }, [resetSession, setPending]);

  const loadLives = useCallback(async (prefer?: string) => {
    const data = await call("/api/live");
    const running: Live[] = (data.lives || []).filter((l: Live) => l.status === "LIVE" || l.status === "SCHEDULED");
    // 우리 방송이 진행 중이면 그 방송에 올린다. YouTube만 방송은 진행 중인 방송이 없을 때만 고를 수 있다.
    const list = running.some((l) => l.status === "LIVE") ? running : [...running, SHOP_LIVE];
    setLoadError("");
    setLives(list);
    setLiveId((cur) => {
      const want = prefer || cur;
      return list.some((l) => l.id === want) ? want : (running.find((l) => l.status === "LIVE") ?? SHOP_LIVE).id;
    });
  }, []);

  useEffect(() => {
    try { if (localStorage.getItem(MODE_KEY) === "button") setMode("button"); } catch {}
    loadLives().catch((e) => setLoadError(e.message)).finally(() => setLoaded(true));
  }, [loadLives]);
  useEffect(() => {
    if (!liveId || endedUntil || loadError) return;
    const refresh = () => { if (!document.hidden) loadItems(liveId).catch((e) => setNote(e.message)); };
    refresh();
    document.addEventListener("visibilitychange", refresh);
    // 다른 기기에서 예정 방송을 시작하거나 자체 송출을 일시정지할 수 있다.
    const timer = !isLive || isIvs || isShop ? window.setInterval(refresh, 20_000) : undefined;
    return () => {
      itemRequest.current++;
      document.removeEventListener("visibilitychange", refresh);
      window.clearInterval(timer);
    };
  }, [liveId, loadItems, isLive, isIvs, isShop, endedUntil, loadError]);

  const chooseMode = (next: EarMode) => {
    if (mode === next) return;
    resetSession(listening);
    setPending(null);
    setMode(next);
    try { localStorage.setItem(MODE_KEY, next); } catch {}
  };
  const stayAwake = () => { awakeUntil.current = stayAwakeUntil(); };

  /** 자체 송출 방송 장면을 사진으로(이 화면이 소리 없이 틀어 둔 우리 방송에서). 못 찍으면 null */
  const captureScene = useCallback(async (): Promise<string | null> => {
    const video = previewBox.current?.querySelector("video");
    if (!video || video.readyState < 2 || video.paused) return null;
    const blob = await squareJpeg(video, video.videoWidth, video.videoHeight);
    if (!blob) return null;
    // 일시정지·종료 직후에는 이전 영상의 마지막 프레임이 남아 있어도 업로드하지 않는다.
    const current = await loadItems(liveId).catch(() => null);
    if (!current?.playbackUrl || current.playbackUrl !== live?.playbackUrl) return null;
    return uploadPhoto(blob).catch(() => null);
  }, [loadItems, liveId, live?.playbackUrl]);

  const register = useCallback(async (p: Pending, approval: string, signal: AbortSignal) => {
    if (registering.current || signal.aborted || p !== pendingRef.current || reviewed.current?.draft !== p
      || !approval || !liveId || missingFields(p).length || document.hidden) return;
    reviewed.current = null;
    registering.current = true;
    setBusy(true);
    try {
      const thumbnail = isIvs && isLive ? await captureScene() : null;
      if (p !== pendingRef.current || signal.aborted) return;
      const data = await post("/api/seller/live/quick-product", {
        name: p.name, basePrice: p.price, stock: p.stock, shippingFee: p.shippingFee,
        freeShippingThreshold: p.freeShippingThreshold, liveId, approval, ...(thumbnail ? { thumbnail } : {}),
      });
      setPending(null);
      // 등록이 끝난 뒤의 방송 멘트로 다음 상품이 시작되지 않게, 다음 상품은 다시 불러야 한다.
      awakeUntil.current = 0;
      const refreshed = await loadItems(liveId).catch(() => null);
      const no = refreshed && itemsRef.current.find((item) => item.productId === data.product?.id)?.no;
      setNote(`${data?.product?.name ?? p.name} — ${no ? `${no}번으로 ` : ""}등록했어요.${isShop ? " 셀러샵에 바로 보여요." : ""}${isIvs && isLive && !thumbnail ? " (방송 장면을 찍지 못해 상품명 카드로 넣었어요.)" : ""}${refreshed ? "" : " 목록을 다시 불러와 주세요."}`);
    } catch (e) {
      // 응답이 끊겨도 같은 내용을 자동으로 다시 등록하지 않는다.
      setPending(null);
      setNote(`${(e as Error).message} 등록된 상품 목록을 먼저 확인해 주세요.`);
      await loadItems(liveId).catch(() => {});
    } finally { registering.current = false; setBusy(false); }
  }, [liveId, isIvs, isLive, isShop, captureScene, loadItems, setPending]);

  const command = useCallback(async (action: string, payload: Record<string, unknown>, doneText: string) => {
    setBusy(true);
    try {
      const data = await post("/api/seller/live/assistant/command", { liveId, action, ...payload });
      itemRequest.current++;
      itemsRef.current = data.products || [];
      // 취소 직후 같은 말을 반복해도 이전에 등록했던 상품까지 연달아 내리지 않는다.
      if (action === "cancel_last") previousAfterCancel.current = itemsRef.current.find((item) => item.lastVoice)?.productId;
      setItems(itemsRef.current);
      setNote(doneText);
    } catch (e) {
      setNote((e as Error).message);
      await loadItems(liveId).catch(() => {});
    } finally { setBusy(false); }
  }, [liveId, loadItems]);

  /** 상품명부터 차례로 묻기 시작한다 */
  const startAsking = useCallback(() => { reasked.current = false; setPending(emptyDraft()); }, [setPending]);

  const handle = useCallback(async (cmd: VoiceCommand, seen: Item[], signal: AbortSignal, said: string) => {
    if (registering.current || signal.aborted) return;
    let p = pendingRef.current;
    // 부르고 나서 “3번 품절”이라고 하면 새 상품이 아니라 이미 올린 상품을 고친다.
    if (p && isEmpty(p) && !["confirm", "retry", "fill", "register", "unknown"].includes(cmd.kind)) { setPending(null); p = null; }
    if (p) {
      if (cmd.kind === "confirm") { setNote(missingFields(p).length ? askText(p) : "등록하려면 다시 한 번 “응, 등록해 줘”라고 말해 주세요."); return; }
      if (cmd.kind === "retry") {
        if (wantsRestart(said)) { startAsking(); setNote("처음부터 다시 물어볼게요."); return; }
        setPending(null); awakeUntil.current = 0; setNote("등록하지 않았어요."); return;
      }
      if (cmd.kind === "fill" || cmd.kind === "register") { reasked.current = false; setPending(mergeFill(p, cmd)); return; }
      // 화면을 보지 않아도 알 수 있게 같은 질문을 한 번만 다시 읽는다. 방송 멘트에 계속 되묻지는 않는다.
      if (missingFields(p).length && !reasked.current) { reasked.current = true; setPending({ ...p }); }
      setNote("잘 못 알아들었어요. 다시 말해 주세요.");
      return;
    }
    const at = (no: number) => seen.find((i) => i.no === no);
    // 다른 기기에서 순서를 바꿨다면 같은 번호의 다른 상품을 고치지 않는다.
    const edit = (no: number, payload: Record<string, unknown>, message: string) => {
      const target = at(no);
      if (!target) { setNote(`${no}번 상품이 없어요.`); return; }
      return command(cmd.kind, { no, productId: target.productId, ...payload }, message);
    };
    switch (cmd.kind) {
      case "register": case "fill": reasked.current = false; setPending(mergeFill(emptyDraft(), cmd)); return;
      case "confirm": case "retry": setNote("지금은 확인할 내용이 없어요."); return;
      case "cancel_last": {
        const target = seen.find((i) => i.lastVoice);
        if (!target || target.productId === previousAfterCancel.current) {
          setNote("방금 등록한 상품이 없어요. 이전 상품은 방송 상품 목록에서 내려 주세요.");
          return;
        }
        return command("cancel_last", { productId: target.productId }, "방금 등록한 상품을 내렸어요.");
      }
      case "set_price": return edit(cmd.no, { price: cmd.price }, `${cmd.no}번 가격을 ${won(cmd.price)}으로 바꿨어요.`);
      case "set_shipping": return edit(cmd.no, { shippingFee: cmd.shippingFee, freeShippingThreshold: cmd.freeShippingThreshold }, `${cmd.no}번 배송 조건을 변경했어요. ${describeShipping(cmd)}`);
      case "set_stock": return edit(cmd.no, { stock: cmd.stock }, `${cmd.no}번 재고를 ${cmd.stock}개로 맞췄어요.`);
      case "add_stock": return edit(cmd.no, { amount: cmd.amount }, `${cmd.no}번 재고를 ${cmd.amount}개 더했어요.`);
      case "sold_out": return edit(cmd.no, {}, `${cmd.no}번을 품절로 바꿨어요.`);
      case "rename": return edit(cmd.no, { name: cmd.name }, `${cmd.no}번 이름을 "${cmd.name}"(으)로 바꿨어요.`);
      case "feature": {
        const target = at(cmd.no);
        if (!target) { setNote(`${cmd.no}번 상품이 없어요.`); return; }
        if (isShop) { setNote("YouTube만 방송은 셀러샵에 올린 상품이 모두 함께 보여요. 소개 상품은 따로 고르지 않아도 돼요."); return; }
        if (!isLive) { setNote("방송을 시작한 뒤에 상품을 소개할 수 있어요."); return; }
        try { await post("/api/live", { action: "switch_product", liveId, productId: target.productId }); await loadItems(liveId); setNote(`${cmd.no}번 상품을 소개 중이에요.`); }
        catch (e) { setNote((e as Error).message); }
        return;
      }
      case "recapture": {
        const target = cmd.no ? at(cmd.no) : seen.find((i) => i.lastVoice);
        if (!target) { setNote("다시 찍을 상품이 없어요."); return; }
        if (!target.editable) { setNote("이 상품은 상품 관리에서 사진을 바꿔 주세요."); return; }
        if (!(isIvs && isLive)) { setNote("방송 장면 찍기는 자체 송출 방송 중에만 할 수 있어요. 아래 [사진 넣기]를 써 주세요."); return; }
        const url = await captureScene();
        if (signal.aborted) return;
        if (!url) { setNote("방송 장면을 찍지 못했어요. 아래 [사진 넣기]를 써 주세요."); return; }
        return command("set_photo", { no: target.no, productId: target.productId, url }, `${target.no}번 사진을 방송 장면으로 바꿨어요.`);
      }
      default: if (mode === "button" || Date.now() < awakeUntil.current) setNote("잘 못 알아들었어요. 다시 말해 주세요.");
    }
  }, [command, loadItems, captureScene, liveId, isIvs, isLive, isShop, mode, setPending, startAsking]);

  const onSegment = useCallback((wav: Blob, startedAt: number) => {
    const signal = session.current?.signal;
    if (!signal || signal.aborted || registering.current || prompting.current || document.hidden) return;
    const seen = itemsRef.current;
    const draft = pendingRef.current;
    const review = reviewed.current;
    const afterQuestion = review && review.draft === draft && startedAt >= review.after;
    queue.current = queue.current.then(async () => {
      if (signal.aborted || pendingRef.current !== draft || document.hidden) return;
      const form = new FormData();
      form.append("audio", wav, "voice.wav");
      form.append("mode", mode);
      form.append("awake", Date.now() < awakeUntil.current ? "1" : "0");
      const field = draft ? missingFields(draft)[0] : undefined;
      if (field) form.append("asking", field);
      if (afterQuestion) form.append("draft", JSON.stringify({ liveId, ...draft }));
      try {
        const data = await call("/api/seller/live/assistant/hear", { method: "POST", body: form, signal });
        if (signal.aborted || !data.heard || pendingRef.current !== draft || document.hidden) return;
        if (data.woke) stayAwake();
        setHeard(data.text || "");
        const p = pendingRef.current;
        // 부르기만 하면 상품명부터 묻는다. 묻는 중에 다시 부르면 지금 질문을 한 번 더 읽는다.
        if (!data.text) { if (p) setPending({ ...p }); else startAsking(); return; }
        if (afterQuestion && p && reviewed.current === review && data.command.kind === "confirm"
          && isVoiceConfirmation(data.text) && typeof data.approval === "string" && data.approval) {
          await register(p, data.approval, signal);
          return;
        }
        const cmd = p ? resolveAnswer(field, data.text, data.command, shippingDefaults) : data.command;
        await handle(cmd, seen, signal, data.text);
      } catch (e) { if (!signal.aborted) setNote((e as Error).message); }
    });
  }, [mode, handle, register, liveId, setPending, startAsking, shippingDefaults]);

  const ears = useVoiceEars({
    mode, enabled: listening && Boolean(liveId) && !shopReady && !endedUntil, onSegment,
    prompting, waitingForAnswer: !!pending,
  });
  useEffect(() => { arm.current = ears.arm; }, [ears.arm]);
  useLiveScreenWakeLock(listening);

  const startShop = async () => {
    setBusy(true);
    try {
      const data = await post("/api/seller/live/assistant/command", { action: "start_shop" });
      await loadItems(SHOP_TARGET);
      setNote(data.already ? "이미 시작한 방송이에요. [듣기 시작]을 눌러 주세요." : "시작했어요. 팬에게 종 알림을 보냈어요. [듣기 시작]을 눌러 주세요.");
    } catch (e) { setNote((e as Error).message); } finally { setBusy(false); }
  };

  const endLive = async () => {
    setBusy(true);
    try {
      const data = isShop ? await post("/api/seller/live/assistant/command", { action: "end_shop" })
        : await post("/api/live", { action: "end", liveId });
      resetSession(false);
      setListening(false); setPending(null); setAskEnd(false);
      setEndedUntil(new Date(new Date(data.endedAt ?? data.live?.endedAt ?? Date.now()).getTime() + 24 * 60 * 60_000));
    } catch (e) { setNote((e as Error).message); setAskEnd(false); } finally { setBusy(false); }
  };

  const onPhotoPicked = async (file: File | undefined) => {
    const target = photoTarget.current;
    if (!file || !target) return;
    setBusy(true);
    try {
      const bitmap = await createImageBitmap(file);
      const blob = await squareJpeg(bitmap, bitmap.width, bitmap.height).finally(() => bitmap.close());
      if (!blob) throw new Error("사진을 읽지 못했어요. 다른 사진으로 해 주세요.");
      const url = await uploadPhoto(blob);
      await command("set_photo", { no: target.no, productId: target.productId, url }, `${target.no}번 사진을 바꿨어요.`);
    } catch (e) { setNote((e as Error).message); } finally { setBusy(false); if (photoInput.current) photoInput.current.value = ""; }
  };

  const earText = ears.error ?? (ears.state === "hearing" ? "듣고 있어요…" : ears.state === "waiting" ? "말씀하세요" : listening
    ? (mode === "wake" ? `"${wakeWord}"라고 불러 주세요` : "[말하기]를 누르고 말해 주세요") : "듣기가 꺼져 있어요");
  const warn = pending ? priceWarning(pending.price) : null;
  const asked = pending ? missingFields(pending)[0] : undefined;
  const ready = Boolean(pending) && !asked;
  const discard = () => {
    if (busy) return;
    setPending(null);
    awakeUntil.current = 0;
    setNote("등록하지 않았어요.");
  };

  return createPortal(
    <div className="fixed inset-0 z-[60] overflow-y-auto overscroll-contain bg-[#f4f7fc] text-gray-900 [overflow-wrap:anywhere]">
      <header className="border-b border-gray-200 bg-white pt-[env(safe-area-inset-top)]">
        <div className="mx-auto flex max-w-2xl items-center gap-2.5 px-4 py-2 sm:px-6 sm:py-3 lg:max-w-6xl">
          <span className="grid h-9 w-9 shrink-0 place-items-center rounded-xl bg-brand-600 text-white"><AudioLines size={22} /></span>
          <h1 className="flex flex-1 flex-wrap items-baseline gap-x-2 text-xl font-extrabold tracking-tight">AI 비서 <span className="font-sans text-xs font-medium tracking-normal text-gray-600 sm:text-sm">음성으로 상품 등록</span></h1>
          <button type="button" onClick={onClose} aria-label="닫기" className="grid h-11 w-11 shrink-0 place-items-center rounded-full text-gray-600 hover:bg-gray-100"><X size={23} /></button>
        </div>
      </header>
      <div className="mx-auto max-w-2xl px-3 pb-[calc(2rem+env(safe-area-inset-bottom))] pt-3 sm:px-6 sm:pt-6 lg:max-w-6xl lg:pt-8">

        {endedUntil ? (
          <div className="mx-auto mt-[8vh] max-w-lg break-keep rounded-3xl border border-brand-100 bg-white px-5 py-8 text-center shadow-sm sm:p-10">
            <span className="mx-auto grid h-14 w-14 place-items-center rounded-full bg-brand-600 text-white ring-8 ring-brand-50"><Check size={30} strokeWidth={3} aria-hidden="true" /></span>
            <p className="mt-6 text-2xl font-extrabold tracking-tight sm:text-3xl">방송이 종료됐어요.</p>
            <p className="mt-5 rounded-2xl bg-brand-50 px-3 py-4 text-sm text-brand-900 sm:text-base">상품은 <strong className="text-lg font-extrabold text-brand-700 sm:text-xl">{endedUntil.getMonth() + 1}월 {endedUntil.getDate()}일 {endedUntil.getHours()}시{endedUntil.getMinutes() ? ` ${endedUntil.getMinutes()}분` : ""}</strong>까지 구매할 수 있어요.</p>
            <p className="mx-auto mt-4 max-w-xs text-sm leading-relaxed text-gray-600">계속 팔고 싶은 상품은 [방송 상품 관리]에서 정식 상품으로 바꿔 주세요.</p>
            <button type="button" onClick={onManage ?? onClose} className="mt-6 inline-flex min-h-[52px] w-full items-center justify-center gap-2 rounded-xl bg-brand-600 px-5 font-bold text-white hover:bg-brand-700"><Package size={18} aria-hidden="true" /> 방송 상품 관리 열기</button>
          </div>
        ) : !loaded ? (
          <p className="flex items-center justify-center gap-2 py-10 text-sm text-gray-600"><Loader2 size={18} className="animate-spin text-brand-600" aria-hidden="true" /> 불러오는 중…</p>
        ) : loadError ? (
          <div className="rounded-2xl border border-brand-200 bg-white p-5 text-center">
            <p className="text-[14px] text-gray-700">{loadError}</p>
            <button type="button" onClick={() => loadLives().catch((e) => setLoadError(e.message))} className="mt-3 rounded-xl bg-brand-600 px-5 py-3 font-bold text-white">방송 목록 다시 불러오기</button>
          </div>
        ) : (
          <div className="grid gap-3 sm:gap-4 lg:grid-cols-[minmax(0,1.25fr)_minmax(0,1fr)] lg:items-start lg:gap-6">
            <div className="min-w-0 space-y-3 sm:space-y-4">
            <div className="rounded-2xl border border-gray-200 bg-white p-4 sm:p-5">
              <label className="flex items-center gap-2 text-sm font-bold" htmlFor="assistant-live">
                <Radio size={18} className={isLive ? "text-red-500" : "text-brand-600"} /> 상품을 등록할 방송
              </label>
              <select id="assistant-live" value={liveId} disabled={busy} onChange={(e) => {
                resetSession(false);
                setListening(false);
                setPending(null);
                setNote("");
                setHeard("");
                itemsRef.current = [];
                setItems([]);
                setLiveId(e.target.value);
              }} className="mt-2.5 min-h-12 w-full min-w-0 truncate rounded-xl border border-gray-200 bg-gray-50 px-2 text-base font-semibold focus:border-brand-500 focus:outline-brand-500">
                {lives.filter((l) => canShop || l.id !== SHOP_TARGET || l.id === liveId).map((l) => <option key={l.id} value={l.id}>{l.status === "LIVE" ? "방송 중 · " : l.status === "SCHEDULED" ? "예정 · " : ""}{l.title || "제목 없는 방송"}</option>)}
              </select>
              {!isLive && !isShop && <p className="mt-2 text-[12px] leading-relaxed text-amber-700">아직 시작 전인 방송이에요. 상품은 등록되지만, 라이브 커머스에서 방송을 시작해야 판매돼요.</p>}
              {!aiReady && <p className="mt-2 text-[12px] leading-relaxed text-red-600">음성 인식에 쓸 AI 키가 아직 등록되지 않았어요. K 라이브 박스 고객센터로 문의해 주세요.</p>}
            </div>

            {shopReady && (canShop ? (
              <section className="break-keep rounded-3xl border border-brand-100 bg-white px-5 py-6 text-center shadow-sm sm:p-8" data-testid="shop-live-start">
                <div className="mx-auto mb-4 grid h-14 w-14 place-items-center rounded-2xl bg-brand-50 text-brand-600 sm:h-16 sm:w-16"><Store size={30} aria-hidden="true" /></div>
                <p className="text-xl font-extrabold tracking-tight sm:text-2xl">YouTube로만 방송하고 있나요?</p>
                <p className="mx-auto mt-2 max-w-sm text-sm leading-relaxed text-gray-600">시작하면 말로 등록한 상품이 셀러샵의 <strong className="text-brand-700">&ldquo;현재 라이브 중 상품&rdquo;</strong>에 바로 올라가요. 팬에게는 앱 안 종 알림만 보내고, 알림톡은 보내지 않아요.</p>
                <button type="button" disabled={busy} onClick={startShop} className="mt-5 flex min-h-14 w-full items-center justify-center gap-2 rounded-2xl bg-brand-600 px-5 text-base font-bold text-white hover:bg-brand-700 disabled:opacity-60"><Radio size={20} /> YouTube만 방송 중</button>
                <p className="mx-auto mt-3 max-w-sm text-[13px] leading-relaxed text-gray-600">K 라이브 박스 시청 화면에도 방송을 보여 주려면 라이브 커머스에서 [새 라이브]를 먼저 만들어 주세요.</p>
                {note && <p role="alert" className="mt-2 text-[13px] font-semibold text-red-600">{note}</p>}
              </section>
            ) : (
              <p className="rounded-2xl border border-gray-200 bg-white p-5 text-[13px] leading-relaxed text-gray-700">이 방송실에는 진행 중이거나 예정된 방송이 없어요. [새 라이브]를 만든 뒤 다시 열어 주세요. YouTube로만 하는 방송은 채널 샵을 쓰는 방송실 1에서 시작할 수 있어요.</p>
            ))}
            {!shopReady && <section aria-label="음성 입력" className="rounded-3xl border border-brand-100 bg-white p-4 shadow-sm sm:p-6">
              <div className="grid grid-cols-2 gap-1 rounded-xl bg-gray-100 p-1" role="group" aria-label="듣는 방식">
                {([["wake", "부르는 말로"], ["button", "버튼으로"]] as const).map(([key, title]) => (
                  <button key={key} type="button" aria-pressed={mode === key} disabled={busy} onClick={() => chooseMode(key)}
                    className={`flex min-h-11 items-center justify-center gap-1.5 rounded-lg text-sm font-bold transition-colors sm:text-base ${mode === key ? "bg-white text-brand-700 shadow-sm" : "text-gray-600 hover:text-gray-900"}`}>
                    {key === "wake" ? <AudioLines size={18} /> : <MousePointerClick size={18} />}{title}
                  </button>
                ))}
              </div>
              <div className={`my-3 flex min-h-44 flex-col items-center justify-center rounded-2xl px-3 py-5 text-center transition-colors sm:my-4 sm:min-h-60 sm:px-6 ${ears.error ? "bg-red-50 text-red-700" : listening ? "bg-brand-700 text-white" : "bg-brand-50 text-brand-950"}`}>
                <div className="mb-4 flex h-14 items-center justify-center gap-4 sm:mb-6" aria-hidden="true">
                  {[0, 1].map((side) => (
                    <div key={side} className={`flex items-center gap-1 ${side ? "order-last flex-row-reverse" : ""}`}>
                      {[1, 3, 6, 2, 5, 9, 6, 3, 5].map((h, i) => (
                        <span key={i} className={`w-1 rounded-full transition-[height] motion-reduce:transition-none sm:w-1.5 ${ears.error ? "bg-red-200" : listening ? "bg-brand-200" : "bg-brand-300"}`}
                          style={{ height: 4 + h * (listening && !ears.error ? 1.4 + 4 * ears.level : 2.6) }} />
                      ))}
                    </div>
                  ))}
                  <span className={`grid h-14 w-14 place-items-center rounded-full bg-white ring-8 sm:h-16 sm:w-16 ${ears.error ? "ring-red-100" : listening ? "text-brand-700 ring-white/15" : "text-brand-600 ring-brand-100"}`}>
                    {listening && !ears.error ? <Mic size={30} /> : <MicOff size={28} />}
                  </span>
                </div>
                <p role="status" className={`break-keep font-extrabold leading-snug tracking-tight [text-wrap:balance] ${ears.error ? "text-lg sm:text-2xl" : "text-[24px] sm:text-[34px]"}`}>{earText}</p>
                {!listening && <p className="mt-1.5 break-keep text-sm leading-relaxed text-gray-600 [text-wrap:balance]">
                  {mode === "wake" ? `“${wakeWord}”라고 부르면 ` : "듣기 시작 후 [말하기]를 누르면 "}상품명, 가격, 재고 수량, 배송비를 차례로 물어볼게요.
                </p>}
              </div>
              <button type="button" disabled={busy || (!aiReady && !listening)} onClick={() => { resetSession(!listening); setPending(null); setListening(!listening); }} aria-pressed={listening}
                className={`flex min-h-14 w-full items-center justify-center gap-2 rounded-2xl text-lg font-extrabold transition-colors disabled:opacity-50 sm:min-h-16 sm:text-xl ${listening ? "border border-brand-200 bg-white text-brand-700 hover:bg-brand-50" : "bg-brand-600 text-white hover:bg-brand-700"}`}>
                {listening ? <><MicOff size={21} /> 듣기 멈춤</> : <><Mic size={21} /> 듣기 시작</>}
              </button>
              {listening && mode === "button" && (
                <button type="button" onClick={startAsking} disabled={ears.state !== "idle" || busy || Boolean(pending)}
                  className="mt-2 flex min-h-[64px] w-full items-center justify-center gap-2 rounded-xl bg-brand-600 text-[18px] font-bold text-white disabled:opacity-60">
                  <Mic size={24} /> 말하기
                </button>
              )}
              {!pending && <div className="mt-4 space-y-1.5 break-keep text-sm leading-relaxed" aria-live="polite">
                {heard && <p className="text-gray-600">들은 말 · {heard}</p>}
                {note ? <p className="text-base font-bold text-brand-900 sm:text-lg">{note}</p> :
                  <p className="flex items-start gap-2 text-gray-600"><Info size={16} className="mt-1 shrink-0 text-brand-600" /><span>묻는 말에 하나씩 대답하면 돼요. 마지막에 “등록할까요?”라고 물으면 <strong className="text-brand-700">“응, 등록해 줘”</strong>라고 답해 주세요.</span></p>}
              </div>}
            </section>}

            {pending && (
              <dialog ref={reviewDialog} onCancel={e => { e.preventDefault(); if (editingShipping) setPending({ ...pending }); else discard(); }} aria-labelledby="voice-question"
                className="fixed inset-0 z-[70] !m-auto max-h-[94dvh] w-[calc(100%-1.5rem)] max-w-[540px] overflow-y-auto overscroll-contain rounded-3xl bg-white p-0 text-gray-900 shadow-2xl backdrop:bg-brand-950/60 backdrop:backdrop-blur-sm">
                <div className="bg-brand-700 px-4 pb-4 pt-5 text-white sm:px-6 sm:pb-6 sm:pt-7">
                  <div className="flex items-center gap-1.5 text-sm font-bold text-brand-100">
                    <Package size={17} /> {ready ? "상품 등록 전 확인" : "상품 등록"}
                  </div>
                  <ol aria-label="묻는 순서" data-testid="voice-steps" className="mt-3 grid grid-cols-5 gap-1.5">
                    {[...VOICE_FIELDS.map((f) => ({ key: f as string, label: ASK[f].label, done: !missingFields(pending).includes(f), now: asked === f })),
                      { key: "confirm", label: "확인", done: false, now: ready }].map((step) => (
                      <li key={step.key} aria-current={step.now ? "step" : undefined} className={`border-t-4 pt-1 text-center text-xs font-bold sm:text-sm ${step.now ? "border-white text-white" : step.done ? "border-brand-300 text-brand-100" : "border-brand-500 text-brand-200"}`}>
                        {step.done && <Check size={12} strokeWidth={3} className="mr-0.5 inline" aria-label="완료" />}{step.label}
                      </li>
                    ))}
                  </ol>
                  <h2 id="voice-question" tabIndex={-1} aria-live="polite" className="mt-4 break-keep text-[27px] font-extrabold leading-tight tracking-tight text-white outline-none sm:text-4xl">{busy ? "상품을 등록하고 있어요" : editingShipping ? "배송 조건 변경" : askText(pending)}</h2>
                  <div className="mt-4 rounded-2xl bg-white p-4 text-gray-900 sm:mt-5 sm:p-5">
                    <p className="text-[13px] font-semibold text-gray-600 sm:text-sm">상품명</p>
                    <p className="mt-1 break-keep text-[25px] font-extrabold leading-tight tracking-tight [overflow-wrap:anywhere] sm:text-[32px]">{pending.name || <span className="text-gray-400">입력 전</span>}</p>
                    <dl className="mt-4 flex flex-wrap items-baseline justify-between gap-x-4 gap-y-2 border-t border-dashed border-gray-200 pt-3">
                      <div className="min-w-0">
                        <dt className="text-[13px] font-semibold text-gray-600 sm:text-sm">판매가</dt>
                        <dd className="mt-0.5 text-[clamp(24px,8vw,40px)] font-extrabold leading-tight tracking-tight text-brand-700">{won(pending.price)}</dd>
                      </div>
                      <div>
                        <dt className="text-[13px] font-semibold text-gray-600 sm:text-sm">재고</dt>
                        <dd className="mt-0.5 text-2xl font-extrabold tracking-tight sm:text-[32px]">{pending.stock != null ? `${pending.stock.toLocaleString("ko-KR")}개` : "—"}</dd>
                      </div>
                    </dl>
                    {!editingShipping && <div className={`mt-3 flex items-center gap-2 rounded-xl pl-3 pr-2 ${pending.shippingFee == null ? "bg-amber-50 text-amber-900" : "bg-brand-50 text-brand-950"}`}>
                      <div className="min-w-0 flex-1 py-2" data-testid="voice-shipping">
                        <span className="flex items-center gap-1.5 text-[13px] font-bold sm:text-sm"><Truck size={16} aria-hidden="true" /> 배송비</span>
                        <strong className="mt-0.5 block break-keep text-lg font-extrabold leading-snug sm:text-[22px]">{pending.shippingFee == null ? "입력 전" : pending.shippingFee === 0 ? "무료배송" : won(pending.shippingFee)}</strong>
                        {pending.freeShippingThreshold != null && <p className="break-keep text-sm font-bold text-brand-700 sm:text-base">{won(pending.freeShippingThreshold)} 이상 무료배송</p>}
                      </div>
                      <button type="button" disabled={busy} onClick={() => {
                        // 편집 중에는 기존 질문의 대답도 무효로 한다. 취소하거나 적용하면 새로 묻는다.
                        setPending({ ...pending });
                        setEditingShipping(true);
                      }} className="min-h-11 shrink-0 rounded-xl px-2 text-sm font-bold text-brand-700 underline underline-offset-4" aria-label="배송비 변경">변경</button>
                    </div>}
                    {warn && <p className="mt-2 text-[13px] font-bold text-red-600">{warn}</p>}
                  </div>
                </div>
                {editingShipping ? (
                  <div className="p-4 sm:p-6">
                    <LiveShippingEditor label="이 상품의 배송 조건"
                      value={pending}
                      action="적용하고 다시 확인" onApply={next => setPending({ ...pending, ...next })} onCancel={() => setPending({ ...pending })} />
                  </div>
                ) : (
                <div className="space-y-3 p-4 text-center sm:space-y-4 sm:p-6">
                  <p role="status" className="flex items-center justify-center gap-2 text-lg font-extrabold text-brand-700 sm:text-2xl">
                    {busy ? <><Loader2 size={18} className="animate-spin" />등록 중</> : asking ? <><Volume2 size={18} />질문 중이에요</> :
                      <><Mic size={17} />{ears.state === "hearing" ? "듣고 있어요…" : mode === "button" && ears.state === "idle" ? "대답하기를 눌러 주세요" : "답변을 기다리고 있어요"}</>}
                  </p>
                  {!busy && <p className="break-keep text-[15px] leading-relaxed text-gray-600 sm:text-lg">
                    {ready ? <><strong className="text-lg font-extrabold text-gray-900 sm:text-xl">“응, 등록해 줘”</strong>라고 말해 주세요.<br />틀리면 <strong className="text-gray-900">“다시”</strong>, 그만두려면 <strong className="text-gray-900">“취소”</strong>라고 하면 돼요.</> :
                      asked && <>예: <strong className="text-gray-900">{ASK[asked].examples.map((x) => `“${x}”`).join(", ")}</strong>
                        {asked === "shippingFee" && shippingDefaults && <span className="block text-[13px] sm:text-sm">기본 배송비: {describeShipping(shippingDefaults)}</span>}</>}
                    {mode === "wake" && <span className="mt-1.5 block text-[13px] text-gray-600">20초가 지나면 “{wakeWord}”로 다시 불러 주세요.</span>}
                  </p>}
                  {(note || ears.error) && <p role="alert" className="break-keep text-[13px] text-red-600">{ears.error || note}</p>}
                  {mode === "button" && <button type="button" disabled={busy || asking || ears.state !== "idle"} onClick={() => { ears.arm(); stayAwake(); }}
                    className="flex min-h-14 w-full items-center justify-center gap-1.5 rounded-xl bg-brand-600 text-lg font-bold text-white disabled:opacity-60"><Mic size={20} />대답하기</button>}
                  <div className="flex gap-2">
                    <button type="button" disabled={busy} onClick={discard} className="flex min-h-12 flex-1 items-center justify-center gap-1.5 rounded-xl border border-gray-200 text-sm font-bold text-gray-700 disabled:opacity-50">
                      <X size={16} /> 그만하기
                    </button>
                    {!isEmpty(pending) && <button type="button" disabled={busy} onClick={startAsking} className="flex min-h-12 flex-1 items-center justify-center gap-1.5 rounded-xl border border-gray-200 text-sm font-bold text-gray-700 disabled:opacity-50">
                      <RotateCcw size={16} /> 처음부터 다시
                    </button>}
                  </div>
                </div>
                )}
              </dialog>
            )}

            {isIvs && isLive && live?.playbackUrl && (
              <div className="rounded-2xl border border-gray-200 bg-white p-3">
                <p className="text-[12px] font-bold text-gray-500">방송 장면(소리 없음) — 등록할 때 이 장면이 상품 사진으로 들어가요</p>
                <div ref={previewBox} className="mx-auto mt-2 aspect-[9/16] w-40 overflow-hidden rounded-xl bg-brand-700">
                  <IvsPlayer src={live.playbackUrl} muted className="h-full w-full" />
                </div>
              </div>
            )}

            </div>
            <div className="min-w-0 space-y-3 sm:space-y-4">
            {isShop && isLive && shopSlug && (
              <Link href={`/shop/${shopSlug}`} target="_blank" className="flex min-h-12 items-center justify-center gap-2 rounded-xl border border-brand-100 bg-white text-sm font-bold text-brand-700 hover:bg-brand-50"><Store size={17} /> 셀러샵에서 확인하기 <ArrowUpRight size={15} aria-hidden="true" /></Link>
            )}
            {!shopReady && <div className="rounded-2xl border border-gray-200 bg-white p-4 sm:p-5">
              <p className="flex items-center gap-2 text-base font-extrabold"><Package size={19} className="text-brand-600" /> 이 방송의 상품 <span className="rounded-full bg-brand-50 px-2.5 text-[13px] leading-6 text-brand-700">{items.length}개</span></p>
              {items.length === 0 && <p className="mt-3 flex flex-col items-center gap-2 rounded-xl bg-gray-50 px-3 py-5 text-center text-sm text-gray-600"><PackageOpen size={26} className="text-brand-500" aria-hidden="true" /> 아직 상품이 없어요. 말로 등록해 보세요.</p>}
              <ul className="mt-2 divide-y divide-gray-100 lg:max-h-[40vh] lg:overflow-y-auto">
                {items.map((it) => (
                  <li key={it.productId} className="flex items-center gap-2.5 py-3 last:pb-1 sm:gap-3">
                    {/* eslint-disable-next-line @next/next/no-img-element */}
                    <img src={nameCardDisplaySrc(it.thumbnail || "/no-image.png")} alt="" className="h-16 w-16 flex-none rounded-xl bg-gray-100 object-cover sm:h-20 sm:w-20" />
                    <div className="min-w-0 flex-1">
                      <p className="break-keep text-base font-bold leading-snug sm:text-lg"><span className="text-brand-700">{it.no}번</span> · {it.name}</p>
                      <strong className="block text-xl font-extrabold leading-snug tracking-tight sm:text-2xl">{won(it.price)}</strong>
                      <p className="mt-0.5 break-keep text-xs text-gray-600 sm:text-sm">{it.stock > 0 ? `재고 ${it.stock}개` : "품절"}{it.featured && <b className="text-brand-700"> · 소개 중</b>}{it.voice ? " · 말로 등록" : ""}</p>
                      {it.editable && <p className="mt-0.5 break-keep text-[13px] font-semibold text-gray-700">{it.shippingFee > 0 ? "배송비 " : ""}{describeShipping(it)}</p>}
                    </div>
                    {it.editable && (
                      <button type="button" disabled={busy} onClick={() => { photoTarget.current = it; photoInput.current?.click(); }} className="flex min-h-11 flex-none flex-col items-center justify-center gap-1 rounded-xl border border-gray-200 px-2 py-2 text-xs font-bold text-gray-700 hover:bg-gray-50 sm:flex-row sm:px-3">
                        <Camera size={16} /> 사진 넣기
                      </button>
                    )}
                  </li>
                ))}
              </ul>
              <input ref={photoInput} type="file" accept="image/*" className="hidden" onChange={(e) => onPhotoPicked(e.target.files?.[0])} />
            </div>}

            <div className="rounded-2xl border border-gray-200 bg-white p-4 sm:p-5">
              <div className="mb-5 border-b border-gray-100 pb-5">
                <ShippingDefaults value={shippingDefaults} onSaved={setShippingDefaults} />
              </div>
              <WakeWordField value={wakeWord} onSaved={setWakeWord} />
            </div>

            {onManage && <button type="button" onClick={onManage} className="flex min-h-[48px] w-full items-center justify-center gap-1.5 rounded-xl border border-gray-200 bg-white text-[14px] font-bold text-gray-700"><Settings2 size={16} /> 방송 상품 관리</button>}

            <aside className="flex gap-2.5 rounded-2xl border border-brand-100 bg-brand-50 p-4 text-[13px] leading-relaxed text-brand-900 sm:p-5 sm:text-sm">
              <Clock3 size={18} className="mt-0.5 shrink-0 text-brand-600" />
              <div className="space-y-1.5 break-keep">
                <p><b className="text-brand-950">방송이 끝나면 꼭 [방송 종료]를 눌러 주세요.</b> 누르지 않으면 상품이 내려가지 않아요.</p>
                <p>방송이 끝나도 상품은 24시간 동안 더 보여요. 방송을 놓친 분도 24시간 동안 구매할 수 있어요.</p>
              </div>
            </aside>
            {isLive && (
              <button type="button" disabled={busy} onClick={() => { resetSession(false); setListening(false); setAskEnd(true); }} className="flex min-h-[52px] w-full items-center justify-center gap-2 rounded-xl border border-red-200 bg-white text-base font-bold text-red-600 hover:bg-red-50"><CircleStop size={19} aria-hidden="true" />방송 종료</button>
            )}
            </div>
          </div>
        )}
      </div>

      {askEnd && (
        <div className="fixed inset-0 z-[70] flex items-center justify-center bg-brand-950/60 p-4 backdrop-blur-sm" role="dialog" aria-modal="true" aria-label="방송 종료 확인">
          <div className="max-h-[94dvh] w-full max-w-md overflow-y-auto break-keep rounded-3xl bg-white p-5 text-center shadow-2xl sm:p-8">
            <span className="mx-auto mb-4 grid h-14 w-14 place-items-center rounded-full bg-red-50 text-red-600"><CircleStop size={28} aria-hidden="true" /></span>
            <p className="text-[23px] font-extrabold tracking-tight sm:text-3xl">방송을 종료할까요?</p>
            <p className="mx-auto mt-2 max-w-xs text-[15px] leading-relaxed text-gray-700 sm:text-base">지금부터 <strong className="text-brand-700">24시간 동안은 구매</strong>할 수 있고, 그 뒤에는 상품이 자동으로 내려가요.</p>
            {isIvs && <p className="mt-1 text-[12px] text-gray-500">프리즘·OBS 에서도 송출을 꺼 주세요.</p>}
            <div className="mt-6 grid grid-cols-2 gap-2">
              <button type="button" disabled={busy} onClick={() => setAskEnd(false)} className="min-h-[52px] rounded-xl border border-gray-200 bg-white text-base font-bold text-gray-700 hover:bg-gray-50">계속 방송</button>
              <button type="button" disabled={busy} onClick={endLive} className="min-h-[52px] rounded-xl bg-red-600 text-base font-bold text-white hover:bg-red-700">방송 종료</button>
            </div>
          </div>
        </div>
      )}
    </div>,
    document.body,
  );
}
