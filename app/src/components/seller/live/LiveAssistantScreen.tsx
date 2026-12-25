"use client";

import { useCallback, useEffect, useRef, useState } from "react";
import Link from "next/link";
import { createPortal } from "react-dom";
import { AudioLines, Mic, MicOff, X, Camera, Loader2, Package, Info, Radio, Clock3, Settings2, Store, Check, ArrowUpRight, MousePointerClick, CircleStop, PackageOpen } from "lucide-react";
import IvsPlayer from "@/components/live/IvsPlayer";
import { roomFetch } from "@/lib/live/roomClient";
import { SHOP_TARGET } from "@/lib/live/assistantShared";
import { nameCardDisplaySrc } from "@/lib/live/nameCardShared";
import { useLiveScreenWakeLock } from "@/lib/live/useLiveScreenWakeLock";
import WakeWordField from "@/components/seller/live/WakeWordField";
import ShippingDefaults from "./LiveShippingEditor";
import { describeShipping, type LiveShipping } from "./LiveShippingField";
import { useVoiceEars, type EarMode } from "@/lib/live/useVoiceEars";
import { DEFAULT_WAKE_WORD, isVoiceConfirmation, wantsRestart, type VoiceCommand } from "@/lib/live/voiceCommand";
import { allocate, applyAnswer, applyDefaults, askText, blank, matchesRegistration, missing, registrationError, summary, won, type Pending } from "@/lib/live/voiceRegistration";
import type { OptionGroup } from "@/lib/live/voiceOptions";
import VoiceRegistrationDialog from "./VoiceRegistrationDialog";
import RegistrationNotice, { type Receipt, type RegistrationResult } from "./RegistrationNotice";
import { isNoise } from "@/lib/live/voiceOptions";

type Live = { id: string; title: string; status: string; platform: string | null; playbackUrl?: string | null };
type Item = LiveShipping & { no: number; productId: string; name: string; price: number; stock: number; thumbnail: string | null; featured: boolean; voice: boolean; lastVoice: boolean; editable: boolean };

const MODE_KEY = "klb.assistant.mode";
const isEmpty = (p: Pending) => !p.name && !p.price && !p.optionGroups && p.stock === null && p.shippingFee === null && p.freeShippingThreshold === null;

async function call(url: string, init?: RequestInit) {
  const res = await roomFetch(url, { cache: "no-store", ...init });
  const data = await res.json().catch(() => ({}));
  if (!res.ok) throw Object.assign(new Error(data?.error || "요청을 처리하지 못했어요."), { status: res.status, code: data?.code });
  return data;
}
const post = (url: string, body: unknown) => call(url, { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify(body) });

// 저장 요청은 한 번만 보낸다. 응답 유실 시 동일한 등록 번호로 목록만 다시 읽는다.
async function timedCall(url: string, init: RequestInit, timeout: number) {
  const controller = new AbortController();
  const timer = window.setTimeout(() => controller.abort(), timeout);
  try {
    return await call(url, { ...init, signal: controller.signal });
  } finally {
    window.clearTimeout(timer);
  }
}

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
  const [aiReady, setAiReady] = useState(false);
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
  const [manual, setManual] = useState(false);
  const [paused, setPaused] = useState(false);
  const [mock, setMock] = useState(false);
  const practicing = useRef(false);
  const [fast, setFast] = useState(false);
  const speaking = useRef(false);
  const registrationStart = useRef(0);
  const [totalMs,setTotalMs] = useState<number | null>(null);
  const [confirmedCount,setConfirmedCount] = useState(0);
  const [lastTime,setLastTime] = useState("");
  const timing = useRef<{silence:number; server:number; received:number; screen?:number} | null>(null);
  const [continuous, setContinuous] = useState(false);
  const [sound, setSound] = useState(true);
  const [processing, setProcessing] = useState(false);
  const [sellerId, setSellerId] = useState("");
  const [template, setTemplate] = useState<OptionGroup[]>([]);
  const [previous, setPrevious] = useState<OptionGroup[]>([]);
  const [defaultStock, setDefaultStock] = useState(10);
  const [savedStock, setSavedStock] = useState<number | null>(null);
  const [shippingSaved, setShippingSaved] = useState(false);
  const stockDirty = useRef(false);
  const queue = useRef<{wav: Blob; at:number; silence:number}[]>([]);
  const analyzing = useRef(false);
  const probing = useRef(() => {});
  const capturing = useRef({current:false});
  const [recovery, setRecovery] = useState(0);
  async function saveStock(stock: number | null) {
    setBusy(true);
    try {
      const result = await post("/api/seller/live/assistant/command",{action:"set_stock_default",stock});
      itemRequest.current++;
      stockDirty.current = false;
      setSavedStock(result.savedStock);
      setNote(stock ? "기본 재고를 저장했어요." : "기본 재고 자동 적용을 해제했어요.");
    } catch(e) { setNote((e as Error).message); }
    finally { setBusy(false); }
  }
  const [cycle, setCycle] = useState(0);
  const [readCount, setReadCount] = useState(0);
  const [completed, setCompleted] = useState("");
  const [result, setResult] = useState<RegistrationResult | null>(null);
  const [lastReceipt, setLastReceipt] = useState<Receipt | null>(null);
  const [playbackBlocked, setPlaybackBlocked] = useState(false);
  const announcement = useRef<Receipt | null>(null);
  const echo = useRef({ name: "", until: 0 });
  const stopCue = useRef<(() => void) | null>(null);
  useEffect(() => {
    if (!result) return;
    const duration = result.kind === "error" ? 6000 : result.continuous ? 3000 : 5000;
    const timer = window.setTimeout(() => setResult(current => current === result ? null : current), duration);
    return () => window.clearTimeout(timer);
  }, [result]);
  useEffect(() => { setLastReceipt(null); setResult(null); }, [liveId]);
  const [endedUntil, setEndedUntil] = useState<Date | null>(null);
  const pendingRef = useRef<Pending | null>(null);
  const prompting = useRef(false);
  const reviewed = useRef<{ draft: Pending; after: number } | null>(null);
  const itemsRef = useRef<Item[]>([]);
  const session = useRef<AbortController | null>(null);
  const registering = useRef(false);
  const resetAudio = useRef(() => {});
  const stopSpeech = useRef(() => {});
  const skipSpeech = useRef(false);
  const requestId = useRef("");
  const previousAfterCancel = useRef<string | undefined>(undefined);
  const itemRequest = useRef(0);
  const previewBox = useRef<HTMLDivElement>(null);
  const photoInput = useRef<HTMLInputElement>(null);
  const photoTarget = useRef<Item | null>(null);

  useEffect(() => {
    if (!sellerId) return;
    try {
      const saved = JSON.parse(localStorage.getItem("klb.assistant." + sellerId) || "{}");
      if (!stockDirty.current && saved.stock && !savedStock) setDefaultStock(saved.stock);
      setTemplate(saved.template ?? []);
      setSound(saved.sound !== false);
      setFast(saved.fast === true);
    } catch {}
  }, [sellerId,savedStock]);
  function preferences(patch: Record<string, unknown>) {
    try { localStorage.setItem("klb.assistant." + sellerId, JSON.stringify({ stock: defaultStock, template, sound, fast, ...patch })); }
    catch { setNote("이 기기에 설정을 저장할 수 없어요."); }
  }

  // 녹음 버퍼, 진행 중인 요청, 승인과 안내 음성을 하나의 질문 단위로 교체한다.
  const resetSession = useCallback((start: boolean, continuing = false) => {
    session.current?.abort();
    session.current = start ? new AbortController() : null;
    stopSpeech.current();
    stopCue.current?.();
    announcement.current = null;
    analyzing.current = false;
    if (!continuing) {
      queue.current = [];
      timing.current = null;
      resetAudio.current();
    }
    reviewed.current = null;
    prompting.current = false;
    setAsking(false);
    setProcessing(false);
  }, []);
  useEffect(() => () => resetSession(false), [resetSession]);

  const setPending = useCallback((p: Pending | null, byHand = false, immediate = false, continuing = false) => {
    resetSession(true, continuing);
    immediate ||= continuing && (queue.current.length > 0 || capturing.current.current);
    skipSpeech.current = immediate;
    prompting.current = !!p && !immediate;
    // 다음 질문이 처음 그려지는 순간에도 안내 대기를 입력 가능 상태로 표시하지 않는다.
    setAsking(prompting.current && !byHand);
    pendingRef.current = p;
    setPaused(false);
    setManual(byHand);
    setNote("");
    setReadCount(0);
    setCompleted("");
    setResult(prev => continuing && p && prev?.kind === "success" ? prev : null);
    if (!p) { practicing.current = false; setMock(false); setHeard(""); }
    showPending(p);
  }, [resetSession]);
  const advance = useCallback((p:Pending) => {
    const auto = applyDefaults(p, savedStock, shippingSaved ? shippingDefaults : null);
    setPending(auto,false,false,true);
  }, [savedStock,shippingSaved,shippingDefaults,setPending]);

  const startAsking = useCallback((immediate = false, byHand = false, continuing = false) => {
    if (!continuing) registrationStart.current = performance.now();
    requestId.current = crypto.randomUUID();
    setCycle(n => n + 1);
    setHeard("");
    setPending(blank(), byHand, immediate && !byHand, continuing);
  }, [setPending]);
  const pause = useCallback(() => {
    resetSession(true);
    prompting.current = true;
    setPaused(true);
  }, [resetSession]);
  const voice = listening && !manual;

  // 자동 안내와 직접 다시 듣기가 같은 경로를 쓴다. 다시 듣기는 터치 이벤트 안에서 재생한다.
  const playReceipt = useCallback((receipt: Receipt) => {
    stopCue.current?.();
    const synth = window.speechSynthesis;
    if (!synth || !window.SpeechSynthesisUtterance || document.hidden) {
      setPlaybackBlocked(true);
      return;
    }
    const name = receipt.product.name?.trim() ?? "";
    const message = "상품 등록이 완료되었습니다. " + name + "입니다.";
    let timer = 0;
    let speech: SpeechSynthesisUtterance | undefined;
    const stop = () => {
      if (stopCue.current !== stop) return;
      stopCue.current = null;
      clearTimeout(timer);
      echo.current.until = Date.now() + 1200;
      if (speech) {
        speech.onend = speech.onerror = null;
        synth.cancel();
      }
    };
    const fail = () => { stop(); setPlaybackBlocked(true); };
    stopCue.current = stop;
    setPlaybackBlocked(false);
    try {
      speech = new SpeechSynthesisUtterance(message);
      speech.lang = "ko-KR";
      speech.onend = stop;
      speech.onerror = fail;
      timer = window.setTimeout(fail, Math.max(5000, message.length * 250));
      echo.current = { name, until: Infinity };
      synth.speak(speech);
    } catch { fail(); }
  }, []);

  useEffect(() => {
    if (!pending || !voice || paused || processing || busy) return;
    const timer = window.setTimeout(pause, 120_000);
    return () => window.clearTimeout(timer);
  }, [pending, voice, paused, processing, busy, pause]);

  useEffect(() => {
    if (paused || (!pending && !completed)) return;
    const synth = window.speechSynthesis;
    const review = pending && !registrationError(pending);
    const immediate = skipSpeech.current;
    skipSpeech.current = false;
    const receipt = announcement.current;
    announcement.current = null;
    if (receipt) {
      prompting.current = !!pending && !voice;
      setAsking(false);
      probing.current();
      if (sound && !capturing.current.current) playReceipt(receipt);
      return;
    }
    let timer = 0;
    let paint = 0;
    if (timing.current) timing.current.screen = performance.now();
    let speech: SpeechSynthesisUtterance | null = null;
    let finished = false;
    function stop() {
      if (finished) return;
      finished = true;
      cancelAnimationFrame(paint);
      speaking.current=false;
      clearTimeout(timer);
      if (speech) {
        speech.onend = speech.onerror = null;
        synth?.cancel();
      }
    }
    stopSpeech.current = stop;
    const done = () => {
      if (finished) return;
      stop();
      setAsking(false);
      if (pending !== pendingRef.current) return;
      prompting.current = !!pending && !voice;
      probing.current();
      if (review && pending && voice) reviewed.current = { draft: pending, after: Date.now() };
    };
    const question = pending && voice ? (review ? summary(pending) + " 등록할까요?" : askText(pending)) : pending && readCount ? summary(pending) : "";
    const message = completed.startsWith("모의 등록") ? completed : question;
    if (message && !immediate && (sound || readCount) && synth && window.SpeechSynthesisUtterance && !document.hidden) {
      prompting.current = true;
      setAsking(true);
      try {
        speech = new SpeechSynthesisUtterance(message);
        speech.lang = "ko-KR";
        speech.onend = speech.onerror = done;
        // 질문이 그려지는 프레임을 먼저 보낸다. 종료 이벤트가 없는 브라우저도 복구한다.
        const utterance = speech;
        timer = window.setTimeout(done, Math.max(3000, message.length * 245));
        paint = requestAnimationFrame(()=> {
          paint = requestAnimationFrame(()=>{
            if (finished || document.hidden) return done();
            speaking.current=true;
            try { synth.speak(utterance); } catch { done(); }
          });
        });
      } catch { done(); }
    } else done();
    return stop;
  }, [pending, voice, paused, sound, completed, readCount,recovery, playReceipt]);

  const live = lives.find((l) => l.id === liveId) ?? null;
  const isIvs = live?.platform === "IVS";
  const isLive = live?.status === "LIVE";
  const isShop = liveId === SHOP_TARGET;
  const shopReady = isShop && !isLive;

  const loadItems = useCallback(async (id: string, verify?:string, registration?:string) => {
    const request = ++itemRequest.current;
    const params = new URLSearchParams({liveId: id});
    if (verify) params.set("verify", verify);
    else if (registration) params.set("registration", registration);
    const url = "/api/seller/live/assistant/command?" + params;
    const data = verify || registration ? await timedCall(url, {}, 6000) : await call(url);
    if (request !== itemRequest.current) return;
    setSellerId(data.sellerId || "");
    setWakeWord(data.wakeWord || DEFAULT_WAKE_WORD);
    setAiReady(data.aiReady !== false);
    setCanShop(data.canShop !== false);
    setShopSlug(data.shopSlug || "");
    setShippingDefaults(data.shippingDefaults ?? null);
    setShippingSaved(!!data.shippingSaved);
    setSavedStock(data.savedStock ?? null);
    if (!stockDirty.current && data.savedStock) setDefaultStock(data.savedStock);
    if (id === SHOP_TARGET && data.live?.status === "READY") {
      // 아직 시작하지 않았거나, 다른 기기에서 끝낸 경우 시작 안내로 돌아간다
      if (!practicing.current) {
        resetSession(false);
        setListening(false);
        if (pendingRef.current) setPending(null);
      }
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
    return { ...data.live, verifiedProductId: data.verifiedProductId } as Live & { verifiedProductId?: string };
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
    const refresh = () => { if (!document.hidden && !registering.current) loadItems(liveId).catch((e) => setNote(e.message)); };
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

  // 셀러가 말로 등록을 직접 열었을 때만 한 번 시작한다. 새로고침·공유 주소로는 켜지지 않는다.
  const opening = useRef(true);
  useEffect(() => {
    if (!sellerId || !opening.current || !liveId) return;
    opening.current = false;
    try {
      const time = Number(sessionStorage.getItem("klb.assistant.open"));
      sessionStorage.removeItem("klb.assistant.open");
      if (time && Date.now() - time < 30000 && !shopReady && aiReady && mode === "wake" && !pendingRef.current) {
        resetSession(true);
        setListening(true);
      }
    } catch {}
  }, [sellerId, liveId, shopReady, aiReady, mode, resetSession]);

  const chooseMode = (next: EarMode) => {
    if (mode === next) return;
    resetSession(listening);
    setPending(null);
    setMode(next);
    try { localStorage.setItem(MODE_KEY, next); } catch {}
  };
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

  const register = useCallback(async (p: Pending, token?: string) => {
    if (registering.current || p !== pendingRef.current || document.hidden) return;
    const product = token ? p : { ...p, editing: undefined };
    if (registrationError(product)) return;
    registering.current = true;
    resetSession(true);
    const signal = session.current!.signal;
    prompting.current = true;
    setBusy(true);
    setHeard("");
    setNote("");
    setResult(null);
    try {
      const draft = { liveId, ...product, requestId: requestId.current };
      let message = "모의 등록을 마쳤어요. 상품은 저장하지 않았어요.";
      let confirmed: Receipt | null = null;
      if (!mock) {
        const approval = token || (await post("/api/seller/live/assistant/command", { action: "confirm_draft", draft })).approval;
        if (signal.aborted) return;
        const thumbnail = isIvs && isLive ? await captureScene() : null;
        if (signal.aborted || p !== pendingRef.current) return;
        let id: string | undefined;
        try {
          const data = await timedCall("/api/seller/live/quick-product", {
            method: "POST", headers: { "Content-Type": "application/json" },
            body: JSON.stringify({ ...draft, basePrice: p.price, approval, ...(thumbnail ? { thumbnail } : {}) }),
          }, 15000);
          id = data.product?.id;
        } catch (error) {
          const failure = error as { status?: number; code?: string };
          if (failure.status && failure.status < 500 && failure.code !== "VOICE_ALREADY_REGISTERED") throw error;
        }
        let saved: Item | undefined;
        for (const delay of [0, 450, 1000]) {
          if (delay) await new Promise(resolve => window.setTimeout(resolve, delay));
          if (signal.aborted) return;
          const refreshed = await loadItems(liveId, id, draft.requestId).catch(() => null);
          if (signal.aborted) return;
          const actual = id || refreshed?.verifiedProductId;
          saved = refreshed && actual ? itemsRef.current.find(item => item.productId === actual) : undefined;
          if (saved && matchesRegistration(p, saved)) break;
        }
        if (!saved || !saved.no || !matchesRegistration(p, saved)) {
          setPending(id ? null : { ...p }, !id);
          const warning = "방송 목록에서 상품을 확인하지 못했어요. 다시 등록하기 전에 상품명·가격·옵션·재고·배송 조건을 확인해 주세요.";
          setNote(warning);
          setResult({ kind: "error", title: "등록 결과를 확인해 주세요", message: warning });
          return;
        }
        setConfirmedCount(n=>n+1);
        setTotalMs(Math.round(performance.now()-registrationStart.current));
        const no = saved.no;
        message = saved.name + " " + no + "번으로 등록했어요." + (isShop ? " 셀러샵에 바로 보여요." : "");
        confirmed = { kind: "success", product, no, continuous };
      }
      if (p.optionGroups?.length) setPrevious(p.optionGroups);
      if (continuous) startAsking(true, manual);
      else setPending(null);
      prompting.current = !(continuous && voice);
      if (confirmed) {
        announcement.current = confirmed;
        setLastReceipt(confirmed);
        setPlaybackBlocked(false);
      }
      setCompleted(message);
      setResult(confirmed);
    } catch (e) {
      if (signal.aborted) return;
      setPending({ ...p }, true);
      const warning = (e as Error).message + " 등록된 상품 목록을 확인해 주세요.";
      setNote(warning);
      setResult({ kind: "error", title: "상품 등록 중 오류가 발생했어요", message: warning });
      await loadItems(liveId).catch(() => {});
    } finally { registering.current = false; setBusy(false); }
  }, [liveId, isIvs, isLive, isShop, captureScene, loadItems, setPending, startAsking, continuous, voice, manual, mock, resetSession]);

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

  const handle = useCallback(async (cmd: VoiceCommand, seen: Item[], signal: AbortSignal, said: string) => {
    if (registering.current || signal.aborted) return;
    let p = pendingRef.current;
    if (p && !mock && isEmpty(p) && !["confirm", "retry", "fill", "register", "unknown"].includes(cmd.kind)) {
      setPending(null);
      p = null;
    }
    if (p) {
      if (/^일시\s*정지|^잠깐\s*멈춰/.test(said)) { pause(); return; }
      if (/^기본\s*재고(?:로|요)?$/.test(said)) {
        advance(allocate({...p,editing:undefined}, defaultStock));
        return;
      }
      if (cmd.kind === "confirm") {
        advance({...p});
        setNote(registrationError(p) || "요약을 확인하고 다시 한 번 등록을 요청해 주세요.");
        return;
      }
      if (/^(?:아니(?:야|요|오|에요)?|아뇨|틀렸어요?)[.! ]*$/.test(said)) {
        advance({...p,editing:missing(p)[0] ?? p.last ?? "shippingFee"});
        return;
      }
      if (cmd.kind === "retry" || /^처음부터\s*다시/.test(said)) {
        if (wantsRestart(said) || said.startsWith("처음부터")) startAsking();
        else if (/취소|하지\s*마|하지\s*말|안\s*할/.test(said)) { setPending(null); setNote("등록하지 않았어요."); }
        else advance({...p});
        return;
      }
      const next = applyAnswer(p, said, cmd, shippingDefaults, wakeWord);
      if (next) advance(next);
      else {
        advance({ ...p });
        setNote("답변을 해석하지 못했어요. " + askText(p));
      }
      return;
    }
    if (mock) return;
    const at = (no: number) => seen.find((i) => i.no === no);
    // 다른 기기에서 순서를 바꿨다면 같은 번호의 다른 상품을 고치지 않는다.
    const edit = (no: number, payload: Record<string, unknown>, message: string) => {
      const target = at(no);
      if (!target) { setNote(`${no}번 상품이 없어요.`); return; }
      return command(cmd.kind, { no, productId: target.productId, ...payload }, message);
    };
    switch (cmd.kind) {
      case "register": case "fill": {
        requestId.current = crypto.randomUUID();
        advance(applyAnswer(blank(),said,cmd,shippingDefaults,wakeWord) ?? blank());
        return;
      }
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
      case "set_threshold": return edit(cmd.no, { freeShippingThreshold: cmd.freeShippingThreshold }, `${cmd.no}번 무료배송 기준을 ${won(cmd.freeShippingThreshold)}으로 바꿨어요.`);
      case "set_shipping": {
        const threshold = cmd.freeShippingThreshold ?? (cmd.shippingFee ? at(cmd.no)?.freeShippingThreshold : null);
        return edit(cmd.no, { shippingFee: cmd.shippingFee, freeShippingThreshold: cmd.freeShippingThreshold ?? undefined },
          `${cmd.no}번 배송 조건을 변경했어요. ${describeShipping({shippingFee:cmd.shippingFee, freeShippingThreshold:threshold ?? null})}`);
      }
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
      default: setNote("잘 못 알아들었어요. 다시 말해 주세요.");
    }
  }, [command, loadItems, captureScene, liveId, isIvs, isLive, isShop, setPending, startAsking, shippingDefaults, pause, mock, defaultStock,advance,wakeWord]);

  const onSegment = useCallback(async (wav: Blob, startedAt: number, buffered = false, silence=0) => {
    const active = session.current;
    if (!active || active.signal.aborted || registering.current || prompting.current || document.hidden) return;
    if (analyzing.current) {
      if (queue.current.length < 6) queue.current.push({wav,at:startedAt,silence});
      else setNote("분석할 답변이 많아요. 현재 질문을 다시 확인해 주세요.");
      return;
    }
    analyzing.current = true;
    const { signal } = active;
    const seen = itemsRef.current;
    const draft = pendingRef.current;
    const review = reviewed.current;
    const afterQuestion = !buffered && review && review.draft === draft && startedAt >= review.after;
    setProcessing(true);
    const timer = window.setTimeout(() => {
      if (active !== session.current) return;
      if (draft) setPending({...draft});
      else resetSession(true);
      setNote("음성 인식 시간이 초과됐어요. 다시 말하거나 직접 입력해 주세요.");
    }, 25000);
    const clearDeadline = () => clearTimeout(timer);
    signal.addEventListener("abort", clearDeadline, { once: true });
    try {
      const form = new FormData();
      form.append("audio", wav, "voice.wav");
      form.append("mode", mode);
      form.append("awake", draft ? "1" : "0");
      const field = draft ? missing(draft)[0] : undefined;
      if (field) form.append("asking", field);
      if (startedAt <= echo.current.until && echo.current.name) form.append("completionName", echo.current.name);
      if (afterQuestion && !mock) form.append("draft", JSON.stringify({ liveId, ...draft, requestId: requestId.current }));
      const sent = performance.now();
      const speechStart = sent - Math.max(0, Date.now() - startedAt);
      const data = await call("/api/seller/live/assistant/hear", { method: "POST", body: form, signal });
      clearTimeout(timer);
      if (signal.aborted || pendingRef.current !== draft) return;
      const received=performance.now();
      if (!draft) registrationStart.current = speechStart;
      timing.current={silence,server:Math.round(received-sent),received};
      if (document.hidden) {
        resetSession(true);
        if (draft) setNote("화면을 떠나기 전의 답변을 다시 말해 주세요.");
        return;
      }
      if (data.cue || (data.text && isNoise(data.text))) {
        setHeard("");
        return;
      }
      if (!data.heard) {
        if (draft) {
          setHeard("");
          if (!data.text) advance({...draft});
          setNote("질문에 맞는 답변만 다시 말해 주세요.");
        }
        return;
      }
      setHeard(data.text || "");
      setNote("");
      if (!data.text) {
        if (draft) advance({ ...draft });
        else startAsking(false,false,true);
        return;
      }
      if (afterQuestion && draft && reviewed.current === review && data.command.kind === "confirm"
        && isVoiceConfirmation(data.text) && (mock || data.approval)) {
        await register(draft, data.approval);
        return;
      }
      if (!draft && data.woke && data.command.kind === "unknown") {
        requestId.current = crypto.randomUUID();
        advance(applyAnswer(blank(), data.text, data.command, shippingDefaults, wakeWord) ?? blank());
        return;
      }
      await handle(data.command, seen, signal, data.text);
    } catch (e) {
      if (!signal.aborted) {
        if (draft) advance({...draft});
        setNote((e as Error).message);
      }
    } finally {
      signal.removeEventListener("abort", clearDeadline);
      clearDeadline();
      if (active === session.current) { analyzing.current = false; setProcessing(false); }
    }
  }, [mode, handle, register, liveId, startAsking, mock, resetSession,setPending,advance,shippingDefaults,wakeWord]);

  const ears = useVoiceEars({
    mode, enabled: listening && Boolean(liveId) && (!shopReady || mock) && !endedUntil, onSegment,
    fast, speaking, field: pending ? missing(pending)[0] ?? "confirm" : undefined,
    onSpeechStart: () => stopCue.current?.(),
    onReady: () => {
      const t=timing.current;
      if (!t?.screen) return;
      setLastTime("무음 "+t.silence+" · 서버 "+t.server+" · 화면 전환 "+Math.round(t.screen-t.received)+" · 다음 답변 준비 "+Math.round(performance.now()-t.screen)+" ms");
      timing.current=null;
    },
    prompting, waitingForAnswer: !!pending, description: !pending?.name,
    onRecovered: (speaking) => {
      if (pendingRef.current && !manual && !paused && !busy && !analyzing.current && !queue.current.length) {
        reviewed.current = null;
        skipSpeech.current = speaking;
        if (!speaking) {
          prompting.current = true;
          setAsking(true);
        }
        setRecovery(n=>n+1);
      }
    },
  });
  useEffect(() => {
    resetAudio.current = ears.reset;
    probing.current = ears.probe;
    capturing.current = ears.capturing;
  }, [ears.reset,ears.probe,ears.capturing]);
  useEffect(() => {
    if (!voice || paused || processing || asking || busy || prompting.current || analyzing.current) return;
    const waiting = queue.current.shift();
    if (waiting) void onSegment(waiting.wav,waiting.at,true,waiting.silence);
  }, [onSegment,pending,processing,voice,paused,asking,busy]);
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

  const reconnectable = !!ears.error || ears.state==="silent";
  const micStatus = ears.error ? "마이크 연결 실패" : ears.state === "silent" ? "입력 신호가 없어요. 말하거나 마이크를 다시 연결해 주세요." : ears.state === "recovering" ? "마이크 복구 중…" :
    ears.state === "checking" || (listening && ears.state === "off") ? "마이크 입력 확인 중…" : "";
  const earText = ears.error || micStatus || (asking ? "음성 안내 중…" : processing ? "호출 확인 중…" : ears.state === "hearing" ? "듣고 있어요…" : ears.state === "waiting" ? "말씀하세요" : listening
    ? (mode === "wake" ? `"${wakeWord}"라고 불러 주세요` : "[말하기]를 누르고 말해 주세요") : "듣기가 꺼져 있어요");
  const discard = () => {
    if (busy) return;
    setPending(null);
    setNote("등록하지 않았어요.");
  };
  const resume = (repeat: boolean) => {
    if (!pending) return;
    if (paused && manual) { setPaused(false); return; }
    if (!aiReady) { setNote("음성 인식을 사용할 수 없어요. 직접 입력해 주세요."); return; }
    setListening(true);
    setPending({ ...pending }, false, !repeat && !!missing(pending).length);
  };

  const dismiss = () => setResult(null);
  const recent = lastReceipt && !busy && (
    <div className="flex items-center justify-between gap-2 rounded-xl bg-blue-50 px-3 text-sm font-bold text-brand-900">
      <button type="button" className="min-h-11 min-w-0 flex-1 truncate text-left" onClick={() => setResult({...lastReceipt})}>
        최근 등록 보기 · {lastReceipt.no}번 {lastReceipt.product.name}
      </button>
      <button type="button" className="min-h-11 shrink-0 text-brand-700" disabled={asking} onClick={() => playReceipt(lastReceipt)}>다시 듣기</button>
    </div>
  );
  const notice = result && (
    <RegistrationNotice result={result} dismiss={dismiss} blocked={playbackBlocked}
      replay={() => { if (result.kind === "success" && !asking) playReceipt(result); }}
      next={() => {
        dismiss();
        stopCue.current?.();
        if (!pendingRef.current) startAsking(true, !listening || !!ears.error);
      }} />
  );
  return createPortal(
    <div className="fixed inset-0 z-[60] overflow-y-auto overscroll-contain bg-[#f4f7fc] text-gray-900 [overflow-wrap:anywhere]">
      {!pending && notice}
      <header className="border-b border-gray-200 bg-white pt-[env(safe-area-inset-top)]">
        <div className="mx-auto flex max-w-2xl items-center gap-2.5 px-4 py-2 sm:px-6 sm:py-3 lg:max-w-6xl">
          <span className="grid h-9 w-9 shrink-0 place-items-center rounded-xl bg-brand-600 text-white"><AudioLines size={22} /></span>
          <h1 className="flex flex-1 flex-wrap items-baseline gap-x-2 text-xl font-extrabold tracking-tight">AI 비서 <span className="font-sans text-xs font-medium tracking-normal text-gray-600 sm:text-sm">음성으로 상품 등록</span></h1>
          <button type="button" onClick={onClose} aria-label="닫기" className="grid h-11 w-11 shrink-0 place-items-center rounded-full text-gray-600 hover:bg-gray-100"><X size={23} /></button>
        </div>
      </header>
      {!pending && recent && <div className="sticky top-0 z-20 mx-auto max-w-2xl px-3 py-1">{recent}</div>}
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
              {sellerId && !aiReady && <p className="mt-2 text-[12px] leading-relaxed text-red-600">음성 인식에 쓸 AI 키가 아직 등록되지 않았어요. K 라이브 박스 고객센터로 문의해 주세요.</p>}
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
            <div className="space-y-3 rounded-2xl border bg-white p-4 text-sm">
              <div className="grid grid-cols-2 gap-2">
                {!shopReady && <button disabled={busy} className="min-h-12 rounded-xl bg-brand-700 font-bold text-white" onClick={() => startAsking(true,true)}>직접 입력으로 등록</button>}
                <button disabled={busy} className="min-h-12 rounded-xl border border-brand-200 font-bold text-brand-700" onClick={() => {
                  practicing.current = true; setMock(true); startAsking(true, !listening);
                }}>모의 등록</button>
              </div>
              <div className="flex flex-wrap items-center gap-3">
                <label><input type="checkbox" checked={fast} onChange={e=>{setFast(e.target.checked);preferences({fast:e.target.checked});}}/> 방송용 빠른 등록</label>
                <label><input type="checkbox" checked={continuous} onChange={e => setContinuous(e.target.checked)}/> 연속 등록</label>
                <label><input type="checkbox" checked={sound} onChange={e => { setSound(e.target.checked); preferences({ sound: e.target.checked }); }}/> 음성 안내</label>
                <div data-testid="voice-timing" className="w-full text-xs text-gray-600">
                  {fast && <p>짧은 답변을 빠르게 처리해요.</p>}
                  {continuous && <p>등록 완료 팝업이 떠 있어도 다음 상품명을 바로 말씀하셔도 돼요.</p>}
                  {lastTime && <p>{lastTime}</p>}
                  {totalMs!=null && <p>저장 확인 {confirmedCount}건 · 최근 등록 {(totalMs/1000).toFixed(2)}초</p>}
                </div>
                <label>기본 재고 <input className="w-20 rounded-lg border p-2" type="number" min={1} max={99999} value={defaultStock || ""} onChange={e => {
                  const n = Number(e.target.value);
                  if (Number.isInteger(n) && n >= 0 && n <= 99999) { setDefaultStock(n); stockDirty.current = true; }
                }} onBlur={() => { if (!defaultStock) { setDefaultStock(10); } }}/>개</label>
                <button className="min-h-10 font-semibold text-brand-700" disabled={busy || !defaultStock} onClick={()=>saveStock(defaultStock)}>기본 재고 저장</button>
                {!!savedStock && <button className="min-h-10 underline" disabled={busy} onClick={()=>saveStock(null)}>재고 자동 적용 해제</button>}
                <p className="w-full text-xs text-gray-600">{savedStock ? "단일 상품 재고 " + savedStock + "개 자동 적용" : "재고는 상품마다 질문"} · {shippingSaved ? "저장한 배송 조건 자동 적용" : "배송비는 상품마다 질문"}</p>
              </div>
              {completed && <p role="status" className="font-bold text-emerald-700">{completed}</p>}
            </div>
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
                  {mode === "wake" ? `“${wakeWord}”라고 부르면 ` : "듣기 시작 후 [말하기]를 누르면 "}상품명, 옵션, 가격, 재고 수량, 배송비를 차례로 물어볼게요.
                </p>}
              </div>
              <button type="button" disabled={busy || (!aiReady && !listening)} onClick={() => { resetSession(!listening); setPending(null); setListening(!listening); }} aria-pressed={listening}
                className={`flex min-h-14 w-full items-center justify-center gap-2 rounded-2xl text-lg font-extrabold transition-colors disabled:opacity-50 sm:min-h-16 sm:text-xl ${listening ? "border border-brand-200 bg-white text-brand-700 hover:bg-brand-50" : "bg-brand-600 text-white hover:bg-brand-700"}`}>
                {listening ? <><MicOff size={21} /> 듣기 멈춤</> : <><Mic size={21} /> 듣기 시작</>}
              </button>
              {reconnectable && <button onClick={ears.reconnect} className="min-h-12 w-full font-bold text-brand-700">마이크 다시 연결</button>}
              {listening && mode === "button" && (
                <button type="button" onClick={() => startAsking(true)} disabled={!(ears.state === "idle" || ears.state==="silent") || busy || Boolean(pending)}
                  className="mt-2 flex min-h-[64px] w-full items-center justify-center gap-2 rounded-xl bg-brand-600 text-[18px] font-bold text-white disabled:opacity-60">
                  <Mic size={24} /> 말하기
                </button>
              )}
              {!pending && <div className="mt-4 space-y-1.5 break-keep text-sm leading-relaxed" aria-live="polite">
                {heard && <p className="text-gray-600">들은 말 · {heard}</p>}
                {note ? <p className="text-base font-bold text-brand-900 sm:text-lg">{note}</p> :
                  <p className="flex items-start gap-2 text-gray-600"><Info size={16} className="mt-1 shrink-0 text-brand-600" /><span>묻는 말에 하나씩 대답하면 돼요. 마지막에 “등록할까요?”라고 물으면 <strong className="text-brand-700">“등록해 줘”</strong>라고 답해 주세요.</span></p>}
              </div>}
            </section>}

            {pending && <VoiceRegistrationDialog key={cycle} p={pending} voice={voice} paused={paused} busy={busy} mock={mock}
              notice={notice} recent={recent}
              reconnect={reconnectable && voice ? ears.reconnect : undefined}
              sound={sound} heard={heard} error={note || (voice && ears.error) || ""}
              status={busy ? "저장 중 · 방송 상품 목록 확인" : paused ? "일시정지" : asking && !voice ? "상품 정보 읽는 중" : !voice ? "직접 입력 중" : micStatus ? micStatus : processing ? "답변을 확인하고 있어요" :
                asking ? "음성 안내 중" : ears.state === "hearing" ? "답변을 듣고 있어요…" : "준비 완료 · 답변을 기다리고 있어요"}
              toggleSound={() => { setSound(!sound); preferences({sound: !sound}); }}
              defaults={shippingDefaults} defaultStock={defaultStock} previous={previous} template={template}
              saveTemplate={groups => { setTemplate(groups); preferences({ template: groups }); setNote("옵션 템플릿을 이 기기에 저장했어요."); }}
              change={(next, hand) => setPending({ ...next, editing:undefined }, hand || manual)}
              manual={() => { if (!manual) setPending({ ...pending }, true); }}
              resume={resume} pause={pause} restart={() => startAsking(true, !listening || !!ears.error)} cancel={discard}
              read={() => {
                if (!window.speechSynthesis) setNote("이 브라우저는 음성 출력을 지원하지 않아요.");
                else setReadCount(n => n + 1);
              }}
              confirm={() => void register(pending)} />}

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
                <ShippingDefaults value={shippingDefaults} onSaved={next => { setShippingDefaults(next); setShippingSaved(true); }} />
              </div>
              <WakeWordField value={wakeWord} onSaved={word => { itemRequest.current++; resetSession(listening); setWakeWord(word); }} onTest={() => { resetSession(false); setListening(false); }} />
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
