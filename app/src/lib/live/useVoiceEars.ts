"use client";

import { useCallback, useEffect, useRef, useState } from "react";

/**
 * AI 비서의 귀(2026-12-24) — 마이크 소리에서 "말소리 구간"만 잘라 WAV 로 넘긴다.
 *  · wake(부르는 말) 모드: 켜 둔 동안 말소리가 날 때마다 한 구간씩 넘긴다(앞 0.5초를 함께 담아 첫 글자가 잘리지 않게).
 *  · button(버튼) 모드: arm() 을 부른 뒤의 한 구간만 넘긴다. 그 밖에는 듣지 않는다.
 * 소리는 이 기기 메모리에서만 다루고, 넘긴 뒤 바로 버린다.
 */
export type EarMode = "wake" | "button";
export type EarState = "off" | "idle" | "waiting" | "hearing";

const TARGET_RATE = 16_000;
const FRAME = 4096;
const PRE_ROLL_MS = 500;
const END_SILENCE_MS = { wake: 240, button: 850 } as const;
const MAX_MS = { wake: 3800, button: 7_000 } as const;
const MIN_SPEECH_MS = 150;
const ARM_WAIT_MS = 7_000;

function toWav(chunks: Float32Array[], rate: number): Blob {
  const total = chunks.reduce((n, c) => n + c.length, 0);
  const all = new Float32Array(total);
  let at = 0;
  for (const c of chunks) { all.set(c, at); at += c.length; }
  const step = rate / TARGET_RATE;
  const outLen = Math.floor(total / step);
  const view = new DataView(new ArrayBuffer(44 + outLen * 2));
  const text = (o: number, s: string) => { for (let i = 0; i < s.length; i++) view.setUint8(o + i, s.charCodeAt(i)); };
  text(0, "RIFF"); view.setUint32(4, 36 + outLen * 2, true); text(8, "WAVE"); text(12, "fmt ");
  view.setUint32(16, 16, true); view.setUint16(20, 1, true); view.setUint16(22, 1, true);
  view.setUint32(24, TARGET_RATE, true); view.setUint32(28, TARGET_RATE * 2, true); view.setUint16(32, 2, true); view.setUint16(34, 16, true);
  text(36, "data"); view.setUint32(40, outLen * 2, true);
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
  onSegment: (wav: Blob, startedAt: number) => void;
  prompting?: { current: boolean };
  waitingForAnswer?: boolean;
}) {
  const [state, setState] = useState<EarState>("off");
  const [error, setError] = useState<string | null>(null);
  const [level, setLevel] = useState(0);
  const onSegmentRef = useRef(opts.onSegment);
  const replyRef = useRef(opts.waitingForAnswer);
  const clearRef = useRef(() => {});
  const reset = useCallback(() => clearRef.current(), []);
  const armRef = useRef(0);
  useEffect(() => { onSegmentRef.current = opts.onSegment; }, [opts.onSegment]);
  useEffect(() => { replyRef.current = opts.waitingForAnswer; }, [opts.waitingForAnswer]);

  /** 버튼 모드: 지금부터 한 번 듣는다 */
  const arm = useCallback(() => { armRef.current = Date.now(); }, []);

  useEffect(() => {
    const mode = opts.mode;
    const prompting = opts.prompting;
    armRef.current = 0;
    setLevel(0);
    setError(null);
    if (!opts.enabled) { setState("off"); return; }
    let closed = false;
    let stream: MediaStream | null = null;
    let ctx: AudioContext | null = null;
    let node: ScriptProcessorNode | null = null;
    const pre: Float32Array[] = [];
    let chunks: Float32Array[] = [];
    let capturing = false;
    let spoke = 0;
    let silent = 0;
    let took = 0;
    let loud = 0;
    let noise = 0.008;
    let lastLevelAt = 0;
    let startedAt = 0;

    // 같은 마이크를 계속 열어 두고 이전 질문의 오디오만 즉시 폐기한다.
    clearRef.current = () => {
      capturing = false; chunks = []; pre.length = 0; armRef.current = 0;
      loud = spoke = silent = took = startedAt = 0;
      noise = 0.008;
      setLevel(0);
      if (node) setState("idle");
      void ctx?.resume?.().catch(() => {});
    };

    const finish = (rate: number) => {
      const out = chunks;
      capturing = false; chunks = []; pre.length = 0; loud = 0; armRef.current = 0;
      setState("idle");
      setLevel(0);
      // 짧은 호출명과 확인 단계의 "네", "응"도 받는다.
      if (out.length && spoke >= MIN_SPEECH_MS) {
        onSegmentRef.current(toWav(out, rate), startedAt);
      }
    };

    const release = () => {
      if (node) { node.onaudioprocess = null; node.disconnect(); node = null; }
      stream?.getTracks().forEach((t) => t.stop());
      stream = null;
      ctx?.close().catch(() => {});
      ctx = null;
    };

    (async () => {
      try {
        stream = await navigator.mediaDevices.getUserMedia({ audio: { echoCancellation: true, noiseSuppression: true, autoGainControl: true } });
        if (closed) { stream.getTracks().forEach((t) => t.stop()); return; }
        const Ctx: typeof AudioContext = window.AudioContext || (window as any).webkitAudioContext;
        ctx = new Ctx();
        const rate = ctx.sampleRate;
        const frameMs = (FRAME / rate) * 1000;
        const preFrames = Math.max(2, Math.ceil(PRE_ROLL_MS / frameMs));
        const source = ctx.createMediaStreamSource(stream);
        node = ctx.createScriptProcessor(FRAME, 1, 1);
        node.onaudioprocess = (e) => {
          // 비서가 질문하는 동안에는 재생음과 직전 발화를 다음 녹음에 섞지 않는다.
          if (prompting?.current || document.hidden) {
            if (capturing || armRef.current) { setState("idle"); setLevel(0); }
            capturing = false; chunks = []; pre.length = 0; loud = 0; armRef.current = 0;
            return;
          }
          // 버튼을 누르기 전 방송 소리와 지난 녹음은 다음 요청에 포함하지 않는다.
          if (closed || (mode === "button" && !replyRef.current && !armRef.current)) return;
          const now = Date.now();
          if (!capturing && !replyRef.current && mode === "button" && now - armRef.current > ARM_WAIT_MS) {
            finish(rate);
            return;
          }
          const data = new Float32Array(e.inputBuffer.getChannelData(0));
          let sum = 0;
          for (let i = 0; i < data.length; i++) sum += data[i] * data[i];
          const rms = Math.sqrt(sum / data.length);
          const threshold = Math.max(0.012, noise * 2.4);
          // 일정한 배경음은 발화 중에도 추적하되 짧은 첫 음절에 둔감해지지 않게 한다.
          if (capturing && took > (replyRef.current ? 900 : 450)) noise = noise * 0.91 + Math.min(rms, 0.08) * 0.09;
          const speech = rms > threshold;
          if (now - lastLevelAt > 150) { lastLevelAt = now; setLevel(Math.min(1, rms * 12)); }

          if (!capturing) {
            if (!speech) noise = noise * 0.95 + rms * 0.05;
            pre.push(data);
            while (pre.length > preFrames) pre.shift();
            if (speech && loud === 0) startedAt = now;
            loud = speech ? loud + 1 : 0;
            if (mode === "button") setState("waiting");
            if (loud >= 2) {
              capturing = true; chunks = pre.slice(); spoke = loud * frameMs; silent = 0; took = chunks.length * frameMs;
              setState("hearing");
            }
            return;
          }
          chunks.push(data);
          took += frameMs;
          if (speech) { spoke += frameMs; silent = 0; } else silent += frameMs;
          if (silent >= (replyRef.current ? 520 : END_SILENCE_MS[mode]) || took >= (replyRef.current ? 4000 : MAX_MS[mode])) finish(rate);
        };
        source.connect(node);
        node.connect(ctx.destination);
        if (ctx.state === "suspended") void ctx.resume().catch(() => {});
        stream.getAudioTracks?.().forEach(track => {
          track.onended = () => {
            if (closed) return;
            release();
            setState("off");
            setError("마이크 연결이 끊겼어요. 직접 입력하거나 마이크를 다시 연결해 주세요.");
          };
        });
        setError(null);
        setState("idle");
      } catch (e) {
        release();
        if (closed) return;
        const name = (e as Error)?.name;
        setError(name === "NotAllowedError" ? "마이크가 허용되지 않았어요. 브라우저 설정에서 마이크를 허용해 주세요." : "마이크를 켜지 못했어요. 다른 앱이 마이크를 쓰고 있는지 확인해 주세요.");
        setState("off");
      }
    })();

    // 다른 앱에 다녀오면 브라우저가 소리 처리를 멈춘다 — 돌아오면 다시 깨운다
    const wake = () => { if (document.visibilityState === "visible") ctx?.resume().catch(() => {}); };
    document.addEventListener("visibilitychange", wake);
    return () => {
      closed = true;
      clearRef.current = () => {};
      document.removeEventListener("visibilitychange", wake);
      release();
      setState("off");
    };
  }, [opts.enabled, opts.mode, opts.prompting]);

  return { state, error, level, arm, reset };
}
