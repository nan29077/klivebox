"use client";

import { useCallback, useEffect, useRef, useState } from "react";

/**
 * AI 비서의 귀(2026-12-24) — 마이크 소리에서 "말소리 구간"만 잘라 WAV 로 넘긴다.
 *  · wake(부르는 말) 모드: 켜 둔 동안 말소리가 날 때마다 한 구간씩 넘긴다(앞 0.5초를 함께 담아 첫 글자가 잘리지 않게).
 *  · button(버튼) 모드: 등록 대화 중이거나 arm()으로 요청한 한 구간만 넘긴다.
 * 소리는 이 기기 메모리에서만 다루고, 넘긴 뒤 바로 버린다.
 */
export type EarMode = "wake" | "button";
export type EarState = "checking" | "silent" | "recovering" | "failed" | "off" | "idle" | "waiting" | "hearing";

const TARGET_RATE = 16_000;
const FRAME = 4096;
const PRE_ROLL_MS = 500;
const END_SILENCE_MS = { wake: 240, button: 850 } as const;
const MAX_MS = { wake: 3800, button: 7_000 } as const;
const MIN_SPEECH_MS = 150;
const ARM_WAIT_MS = 7_000;
const fastPause = { name: 300, options: 310, price: 290, stock: 250, shippingFee: 300, confirm: 250 } as const;
// 짧은 답은 48kHz 기준 3~4프레임. 긴 항목은 호흡과 금액·단위 사이를 기다린다.
const compoundPause = { name: 680, options: 575, price: 500, stock: 420, shippingFee: 580, confirm: 400 } as const;

function toWav(chunks: Float32Array[], rate: number): Blob {
  const total = chunks.reduce((n, c) => n + c.length, 0);
  const all = new Float32Array(total);
  let at = 0;
  for (const c of chunks) {
    all.set(c, at);
    at += c.length;
  }
  const step = rate / TARGET_RATE;
  const outLen = Math.floor(total / step);
  const view = new DataView(new ArrayBuffer(44 + outLen * 2));
  const text = (o: number, s: string) => {
    for (let i = 0; i < s.length; i++) view.setUint8(o + i, s.charCodeAt(i));
  };
  text(0, "RIFF");
  view.setUint32(4, 36 + outLen * 2, true);
  text(8, "WAVE");
  text(12, "fmt ");
  view.setUint32(16, 16, true);
  view.setUint16(20, 1, true);
  view.setUint16(22, 1, true);
  view.setUint32(24, TARGET_RATE, true);
  view.setUint32(28, TARGET_RATE * 2, true);
  view.setUint16(32, 2, true);
  view.setUint16(34, 16, true);
  text(36, "data");
  view.setUint32(40, outLen * 2, true);
  for (let i = 0; i < outLen; i++) {
    // 구간 평균으로 낮은 샘플링으로 바꾼다
    const from = Math.floor(i * step);
    const to = Math.min(total, Math.floor((i + 1) * step) || from + 1);
    let sum = 0;
    for (let j = from; j < to; j++) sum += all[j];
    const v = Math.max(-1, Math.min(1, sum / Math.max(1, to - from)));
    view.setInt16(44 + i * 2, v < 0 ? v * 0x8000 : v * 0x7fff, true);
  }
  return new Blob([view], { type: "audio/wav" });
}

export function useVoiceEars(opts: {
  mode: EarMode;
  enabled: boolean;
  onSegment: (wav: Blob, startedAt: number, buffered?: boolean, silenceMs?: number) => void;
  fast?: boolean;
  field?: keyof typeof fastPause;
  speaking?: { current: boolean };
  onReady?: () => void;
  onSpeechStart?: () => void;
  prompting?: { current: boolean };
  waitingForAnswer?: boolean;
  description?: boolean;
  onRecovered?: (speaking: boolean) => void;
}) {
  const [state, setState] = useState<EarState>("off");
  const [error, setError] = useState<string | null>(null);
  const [level, setLevel] = useState(0);
  const callbacks = useRef(opts);
  const armRef = useRef(0);
  const capturing = useRef(false);
  const resetRef = useRef(() => {});
  const checkRef = useRef(() => {});
  const connectRef = useRef(() => {});
  const reset = useCallback(() => resetRef.current(), []);
  const probe = useCallback(() => checkRef.current(), []);
  const reconnect = useCallback(() => connectRef.current(), []);
  const arm = useCallback(() => {
    armRef.current = Date.now();
  }, []);
  useEffect(() => {
    callbacks.current = opts;
  });

  useEffect(() => {
    setLevel(0);
    setError(null);
    if (!opts.enabled) {
      setState("off");
      return;
    }
    const mode = opts.mode;
    let closed = false;
    let generation = 0;
    let stream: MediaStream | null = null;
    let ctx: AudioContext | null = null;
    let node: ScriptProcessorNode | null = null;
    let retry = 0;
    let recovering = false;
    let verified = false;
    let failed = false;
    let connecting = false;
    let lastFrame = Date.now();
    let lastLevel = 0;
    let lastSignal = 0;
    let changes = 0,
      previous = 0;
    let interruptedAt = 0;
    let silent = 0,
      loud = 0,
      spoke = 0,
      took = 0,
      startedAt = 0,
      noise = 0.008;
    let chunks: Float32Array[] = [];
    const pre: Float32Array[] = [];
    const tail: Float32Array[] = [];
    function clear() {
      tail.length = 0;
      pre.length = 0;
      chunks = [];
      capturing.current = false;
      armRef.current = silent = loud = spoke = took = startedAt = 0;
      changes = previous = 0;
      noise = 0.008;
      setLevel(0);
    }
    function verify() {
      if (!node || failed || closed) return;
      verified = false;
      setState(recovering ? "recovering" : "checking");
    }
    resetRef.current = () => {
      clear();
      verify();
    };
    checkRef.current = verify;
    // 송출 스트림이나 다른 탭의 트랙에는 접근하지 않는다.
    function release() {
      clear();
      if (node) {
        node.onaudioprocess = null;
        node.disconnect();
        node = null;
      }
      stream?.getTracks().forEach((track) => {
        track.onended = track.onmute = track.onunmute = null;
        track.stop();
      });
      stream = null;
      if (ctx) {
        ctx.onstatechange = null;
        void ctx.close().catch(() => {});
        ctx = null;
      }
    }
    function fail(message: string) {
      generation++;
      release();
      failed = true;
      connecting = false;
      setState("failed");
      setError(message);
    }
    function interrupt() {
      if (closed || failed) return;
      interruptedAt ||= Date.now();
      recovering = true;
      clear();
      verify();
    }
    function resume() {
      if (closed || failed || document.hidden || connecting) return;
      if (!ctx || !node) {
        recover();
        return;
      }
      if (ctx.state !== "running") void ctx.resume?.().catch(() => {});
      verify();
    }
    function recover() {
      if (closed || failed || document.hidden) return;
      if (++retry > 2)
        return fail("마이크 입력이 돌아오지 않았어요. 송출에 쓰는 기기라면 다른 기기로 시도하거나 직접 입력해 주세요.");
      recovering = true;
      void connect();
    }

    async function connect() {
      const id = ++generation;
      release();
      failed = false;
      connecting = true;
      verified = false;
      lastFrame = Date.now();
      interruptedAt = 0;
      setError(null);
      setState(recovering ? "recovering" : "checking");
      try {
        const Ctx: typeof AudioContext = window.AudioContext || (window as any).webkitAudioContext;
        // 터치가 필요한 브라우저에서는 권한 요청을 기다리기 전에 컨텍스트를 깨운다.
        ctx = new Ctx();
        if (ctx.state === "suspended") void ctx.resume().catch(() => {});
        const input = await navigator.mediaDevices.getUserMedia({
          audio: { echoCancellation: true, noiseSuppression: true, autoGainControl: true },
        });
        if (closed || generation !== id) {
          input.getTracks().forEach((t) => t.stop());
          return;
        }
        stream = input;
        const track = stream.getAudioTracks?.()[0];
        const context = ctx;
        const rate = context.sampleRate;
        const ms = (FRAME * 1000) / rate;
        // 44.1kHz와 48kHz 모두 짧은 발화의 종료 대기를 250~350ms에 맞춘다.
        const shortWait = (target: number) =>
          Math.max(Math.ceil(250 / ms), Math.min(Math.floor(350 / ms), Math.round(target / ms))) * ms - 0.01;
        const frames = Math.max(2, Math.ceil(PRE_ROLL_MS / ms));
        const source = context.createMediaStreamSource(input);
        node = context.createScriptProcessor(FRAME, 1, 1);
        connecting = false;
        lastSignal = lastFrame = Date.now();
        if (track) {
          track.onmute = interrupt;
          track.onunmute = resume;
          track.onended = () => {
            if (id === generation) {
              interrupt();
              recover();
            }
          };
        }
        context.onstatechange = () => {
          if (closed || id !== generation) return;
          if (context.state !== "running") interrupt();
          else verify();
        };
        node.onaudioprocess = (e) => {
          if (
            closed ||
            generation !== id ||
            document.hidden ||
            track?.muted ||
            track?.readyState === "ended" ||
            (context.state && context.state !== "running")
          )
            return;
          const samples = e.inputBuffer.getChannelData(0);
          if (!samples.length) return;
          const now = Date.now();
          lastFrame = now;
          let sum = 0;
          for (const sample of samples) sum += sample * sample;
          const rms = Math.sqrt(sum / samples.length);
          const speech = rms > Math.max(0.012, noise * 2.4);
          // OS가 마이크를 다른 앱에 할당하면 콜백은 계속 오면서 0만 채워질 수 있다.
          // 조용한 방에서도 다음 발화는 받아야 하므로 이 경우 트랙은 열어 둔다.
          if (sum > 0) lastSignal = now;
          else if (now - lastSignal > 3500 && !capturing.current) {
            verified = false;
            setState("silent");
            return;
          }
          interruptedAt = 0;
          if (!verified) {
            verified = true;
            const restored = recovering;
            retry = 0;
            recovering = false;
            setState(capturing.current ? "hearing" : "idle");
            if (restored) callbacks.current.onRecovered?.(speech);
            if (!callbacks.current.prompting?.current) callbacks.current.onReady?.();
          }
          if (callbacks.current.prompting?.current) {
            if (capturing.current || loud || pre.length) clear();
            // 질문의 끝과 겹친 첫 음절만 보관한다. 안내 단독으로는 녹음을 시작할 수 없다.
            if (callbacks.current.speaking?.current && callbacks.current.field !== "confirm" && speech) {
              tail.push(new Float32Array(samples));
              if (tail.length > Math.ceil(260 / ms)) tail.shift();
            } else tail.length = 0;
            return;
          }
          if (tail.length) {
            if (speech) pre.push(...tail);
            tail.length = 0;
          }
          const answering = callbacks.current.waitingForAnswer;
          if (mode === "button" && !answering && !armRef.current) return;
          if (!answering && !capturing.current && mode === "button" && now - armRef.current > ARM_WAIT_MS) {
            clear();
            setState("idle");
            return;
          }
          const data = new Float32Array(samples);
          if (now - lastLevel > 150) {
            lastLevel = now;
            setLevel(Math.min(1, rms * 12));
          }
          if (!capturing.current) {
            if (!speech) noise = noise * 0.95 + rms * 0.05;
            pre.push(data);
            while (pre.length > frames) pre.shift();
            if (speech && !loud) startedAt = now;
            loud = speech ? loud + 1 : 0;
            if (mode === "button") setState("waiting");
            if (loud >= 2) {
              capturing.current = true;
              callbacks.current.onSpeechStart?.();
              chunks = pre.slice();
              spoke = loud * ms;
              silent = 0;
              took = chunks.length * ms;
              setState("hearing");
            }
            return;
          }
          chunks.push(data);
          took += ms;
          if (rms > 0.02 && (rms > previous * 1.6 || rms < previous * 0.6)) changes++;
          previous = rms;
          if (took > (answering ? 900 : 450)) noise = noise * 0.91 + Math.min(rms, 0.08) * 0.09;
          if (speech) {
            spoke += ms;
            silent = 0;
          } else silent += ms;
          // 긴 상품 설명은 중간 숨을 허용하되 지속적인 배경음은 짧게 끊는다.
          const field = callbacks.current.field ?? "confirm";
          const long =
            (!answering || callbacks.current.description || field === "options" || field === "shippingFee") &&
            spoke > 1100;
          const max = long && changes >= 4 ? 10_000 : answering ? 4000 : MAX_MS[mode];
          const pause =
            answering && callbacks.current.fast
              ? spoke >= (field === "price" || field === "shippingFee" ? 480 : 700)
                ? compoundPause[field]
                : shortWait(fastPause[field])
              : long
                ? 650
                : answering
                  ? 520
                  : END_SILENCE_MS[mode];
          if (silent < pause && took < max) return;
          const wav = spoke >= MIN_SPEECH_MS ? toWav(chunks, rate) : null;
          const at = startedAt;
          const waited = Math.round(silent);
          clear();
          setState("idle");
          if (wav) callbacks.current.onSegment(wav, at, false, waited);
        };
        source.connect(node);
        node.connect(context.destination);
      } catch (err) {
        if (closed || generation !== id) return;
        connecting = false;
        if ((err as Error).name === "NotAllowedError")
          return fail("마이크 권한을 허용한 뒤 다시 연결하거나 직접 입력해 주세요.");
        release();
        interrupt();
        setState("recovering");
      }
    }
    connectRef.current = () => {
      retry = 0;
      recovering = true;
      void connect();
    };
    const visibility = () => {
      if (document.hidden) interrupt();
      else resume();
    };
    const watchdog = window.setInterval(() => {
      if (closed || failed || document.hidden) return;
      const age = Date.now() - lastFrame;
      if (connecting) {
        if (age > 15000) fail("마이크 연결을 확인할 수 없어요. 권한을 확인해 주세요.");
        return;
      }
      if (age > 1300 && !interruptedAt) {
        interrupt();
        resume();
      }
      if (interruptedAt && Date.now() - interruptedAt > 1200) recover();
    }, 350);
    document.addEventListener("visibilitychange", visibility);
    window.addEventListener("pageshow", resume);
    window.addEventListener("pagehide", interrupt);
    void connect();
    return () => {
      closed = true;
      generation++;
      resetRef.current = checkRef.current = connectRef.current = () => {};
      window.clearInterval(watchdog);
      document.removeEventListener("visibilitychange", visibility);
      window.removeEventListener("pageshow", resume);
      window.removeEventListener("pagehide", interrupt);
      release();
    };
  }, [opts.enabled, opts.mode]);
  return { state, error, level, arm, reset, probe, reconnect, capturing };
}
