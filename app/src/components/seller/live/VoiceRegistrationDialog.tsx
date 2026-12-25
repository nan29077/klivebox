"use client";

import { useEffect, useRef, useState } from "react";
import { Check, Mic, Pause, Play, Volume2, VolumeX } from "lucide-react";
import {
  allocate,
  askText,
  changePrice,
  changeVariant,
  groupText,
  labels,
  missing,
  registrationError,
  steps,
  withGroups,
  won,
  type Pending,
  type Step,
} from "@/lib/live/voiceRegistration";
import { mergeFill, priceWarning } from "@/lib/live/voiceCommand";
import { readGroups, type OptionGroup } from "@/lib/live/voiceOptions";
import { describeShipping, type LiveShipping } from "./LiveShippingField";

const button =
  "min-h-11 rounded-xl border border-gray-200 bg-white px-2 text-sm font-bold text-gray-800 hover:bg-brand-50 disabled:opacity-50";
const primary = "min-h-12 rounded-xl bg-brand-700 px-4 font-bold text-white disabled:opacity-50";
const input =
  "min-h-11 w-full min-w-0 rounded-lg border border-gray-300 bg-white px-2 text-base text-gray-950 focus:border-brand-600";
const number = (s: string) => (/^\d[\d,]*$/.test(s) ? Number(s.replace(/,/g, "")) : null);
const numeric = { inputMode: "numeric", type: "text", maxLength: 12, className: input } as const;
const examples = {
  name: "꽃무늬 원피스",
  options: "색상 빨강 파랑, 사이즈 S M L",
  price: "2만 3천 원",
  stock: "10개",
  shippingFee: "3천 원, 5만 원 이상 무료배송",
};

type Props = {
  notice?: React.ReactNode;
  p: Pending;
  voice: boolean;
  paused: boolean;
  busy: boolean;
  sound: boolean;
  mock: boolean;
  status: string;
  heard: string;
  error: string;
  defaults: LiveShipping | null;
  defaultStock: number;
  previous: OptionGroup[];
  template: OptionGroup[];
  saveTemplate: (groups: OptionGroup[]) => void;
  toggleSound: () => void;
  change: (p: Pending, manual?: boolean) => void;
  manual: () => void;
  resume: (repeat: boolean) => void;
  pause: () => void;
  restart: () => void;
  cancel: () => void;
  read: () => void;
  reconnect?: () => void;
  confirm: () => void;
};

export default function VoiceRegistrationDialog(props: Props) {
  const { p, voice, busy, paused, mock, change } = props;
  const dialog = useRef<HTMLDialogElement>(null);
  const [options, editOptions] = useState<string | null>(null);
  const [warning, warn] = useState("");
  const [failures, setFailures] = useState<string[]>([]);
  const [editing, edit] = useState<Step | null>(null);
  const left = missing(p);
  const step = left[0] as Step | undefined;
  const active = editing ?? step;
  const valid = registrationError(p);
  const message = warning || props.error || (!step && valid);
  useEffect(() => {
    if (!message || message.includes("저장했어요")) return;
    setFailures((list) => [...list.slice(-9), (step ? labels[step] : "확인") + " · " + message]);
  }, [message, step]);
  const ready = !step && !valid && options === null;
  useEffect(() => {
    if (dialog.current && !dialog.current.open) dialog.current.showModal();
  }, []);
  useEffect(() => {
    if (!voice) return;
    edit(null);
    const el = dialog.current;
    if (!el) return;
    if (document.activeElement instanceof HTMLElement && el.contains(document.activeElement))
      document.activeElement.blur();
    el.scrollTop = 0;
    el.querySelector<HTMLElement>("#voice-question")?.focus({ preventScroll: true });
  }, [voice, step]);
  const focus = (key: Step) => {
    props.manual();
    edit(key);
    requestAnimationFrame(() => dialog.current?.querySelector<HTMLInputElement>('[name="' + key + '"]')?.focus());
  };
  function selectGroups(groups: OptionGroup[]) {
    try {
      change(withGroups(p, groups));
      editOptions(null);
      warn("");
    } catch (e) {
      warn((e as Error).message);
    }
  }
  function applyGroups() {
    try {
      selectGroups(readGroups(options ?? ""));
    } catch (e) {
      warn((e as Error).message);
    }
  }
  const fee = (value: number) => change({ ...p, ...mergeFill(p, { kind: "fill", shippingFee: value }) });
  const update = (patch: Partial<Pending>) => change({ ...p, ...patch }, true);
  const groups = p.optionGroups;
  const stock = p.unallocated ?? p.stock;
  const field = (key: Step) =>
    "min-w-0 rounded-xl border-2 p-2 text-sm font-bold " +
    (active === key ? "border-brand-500 bg-brand-50 text-brand-900" : "border-transparent bg-gray-50 text-gray-700");
  const title = (key: Step) => (
    <span className="mb-1 flex items-center gap-1">
      {!left.includes(key) && <Check size={15} className="text-emerald-700" aria-label="입력 완료" />}
      {labels[key]}
    </span>
  );
  return (
    <dialog
      ref={dialog}
      onCancel={(e) => {
        e.preventDefault();
        props.cancel();
      }}
      aria-labelledby="voice-question"
      className="fixed inset-0 z-[70] !m-auto max-h-[95dvh] scroll-pb-44 w-[calc(100%-1rem)] max-w-[560px] overflow-y-auto overscroll-contain rounded-3xl bg-white p-0 text-gray-900 shadow-2xl backdrop:bg-brand-950/60"
    >
      <div className="rounded-t-3xl bg-brand-700 px-4 py-3 text-white">
        <div className="flex items-center justify-between text-sm font-bold">
          <span>{mock ? "모의 등록 · 미저장" : "방송 상품 등록"}</span>
          {voice && !paused && (
            <button disabled={busy} className="min-h-10" onClick={props.pause}>
              <Pause size={15} className="inline" /> 일시정지
            </button>
          )}
          <button
            onClick={props.toggleSound}
            disabled={busy}
            className="flex min-h-10 items-center gap-1"
            aria-pressed={props.sound}
          >
            {props.sound ? <Volume2 size={17} /> : <VolumeX size={17} />} 음성 {props.sound ? "켜짐" : "꺼짐"}
          </button>
        </div>
        <ol data-testid="voice-steps" aria-label="묻는 순서" className="grid grid-cols-6 gap-1 text-center text-xs">
          {[...steps, "confirm" as const].map((key) => {
            const now = (step ?? "confirm") === key;
            return (
              <li
                key={key}
                aria-current={now ? "step" : undefined}
                className={
                  "border-t-2 pt-1 " + (now ? "border-white font-extrabold" : "border-brand-400 text-brand-100")
                }
              >
                {key === "confirm" ? "확인" : labels[key]}
              </li>
            );
          })}
        </ol>
        <h2 id="voice-question" tabIndex={-1} className="outline-none mt-3 break-keep text-xl font-extrabold">
          {paused
            ? "입력값을 보관하고 있어요"
            : voice
              ? askText(p)
              : step
                ? labels[step] + " 입력"
                : "상품 정보를 확인해 주세요"}
        </h2>
        {voice && step && (
          <p className="mt-1 text-sm text-brand-100">
            예){" "}
            {step === "stock" && p.variants.length > 1
              ? "각각 10개 또는 전체 60개"
              : step === "shippingFee" && p.freeShippingThreshold
                ? "3천 원"
                : examples[step]}
          </p>
        )}
      </div>
      <div className="space-y-1 px-4 pt-3 text-sm">
        <div role="status" className="flex items-center gap-2 font-bold text-brand-800">
          {voice && !paused && !busy && !props.reconnect && <Mic size={17} className="motion-safe:animate-pulse" />}
          {props.status}
        </div>
        {props.reconnect && (
          <button className={primary + " w-full"} onClick={props.reconnect}>
            마이크 다시 연결
          </button>
        )}
        {voice && ready && <p className="text-brand-800">“등록해 줘” 또는 “이대로 등록”이라고 말해 주세요.</p>}
        {props.heard && <p className="break-words text-gray-600">들은 말 · {props.heard}</p>}
        {message &&
          (message.includes("저장했어요") ? (
            <p role="status">{message}</p>
          ) : (
            <p role="alert" className="font-semibold text-red-700">
              {step ? labels[step] : "확인"} 단계 · {message}
            </p>
          ))}
        {!!failures.length && (
          <details className="text-xs text-gray-600">
            <summary className="cursor-pointer">단계별 오류 기록 ({failures.length})</summary>
            <ol>
              {failures.map((cause, i) => (
                <li key={i}>
                  {i + 1}. {cause}
                </li>
              ))}
            </ol>
          </details>
        )}
      </div>
      <fieldset disabled={busy || paused} className="min-w-0 space-y-2 p-3" onChangeCapture={() => warn("")}>
        {voice && step === "shippingFee" && (
          <button
            className="flex min-h-11 w-full flex-wrap items-center justify-between gap-1 rounded-xl bg-gray-50 px-3 text-left text-sm font-bold"
            onClick={() => focus("name")}
          >
            <span>
              {p.name} · {p.variants.length ? p.variants.length + "개 조합" : "단일 상품"}
            </span>
            <span>
              {won(p.price)} · {p.stock}개
            </span>
          </button>
        )}
        <div className={voice && step === "shippingFee" ? "hidden" : "space-y-2"}>
          <label className={"block " + field("name")}>
            {title("name")}
            <input
              name="name"
              maxLength={190}
              placeholder="상품명"
              className={input}
              value={p.name ?? ""}
              onFocus={() => {
                props.manual();
                edit("name");
              }}
              onChange={(e) => update({ name: e.target.value || null })}
            />
          </label>
          <div className={field("options")}>
            <div className="flex items-center justify-between">
              {title("options")}
              <span>{groups === null ? "선택 전" : groups.length ? p.variants.length + "개 조합" : "단일 상품"}</span>
            </div>
            {active === "options" || !voice || options !== null ? (
              <>
                <textarea
                  name="options"
                  aria-label="옵션"
                  className={input}
                  rows={2}
                  placeholder={"색상: 빨강, 파랑\n사이즈: S, M, L"}
                  value={options ?? groupText(groups ?? [])}
                  onFocus={() => {
                    props.manual();
                    edit("options");
                  }}
                  onChange={(e) => editOptions(e.target.value)}
                />
                <div className="mt-1 flex flex-wrap gap-1">
                  <button className={button} onClick={() => selectGroups([])}>
                    없음
                  </button>
                  {options !== null && (
                    <button className={primary} onClick={applyGroups}>
                      옵션 적용
                    </button>
                  )}
                  {!!props.previous.length && (
                    <button className={button} onClick={() => selectGroups(props.previous)}>
                      이전 옵션 복사
                    </button>
                  )}
                  {!!props.template.length && (
                    <button className={button} onClick={() => selectGroups(props.template)}>
                      템플릿 불러오기
                    </button>
                  )}
                  {!!groups?.length && options === null && (
                    <button className={button} onClick={() => props.saveTemplate(groups)}>
                      템플릿 저장
                    </button>
                  )}
                </div>
              </>
            ) : (
              <button
                className="w-full whitespace-pre-line text-left"
                onClick={() => {
                  props.manual();
                  edit("options");
                }}
              >
                {groupText(groups ?? []) || "옵션 직접 입력"}
              </button>
            )}
          </div>
          <div className="grid grid-cols-2 gap-2">
            <label className={field("price")}>
              {title("price")}
              <input
                {...numeric}
                name="price"
                placeholder="판매가(원)"
                value={p.price ?? ""}
                onFocus={() => {
                  props.manual();
                  edit("price");
                }}
                onChange={(e) => change(changePrice(p, number(e.target.value)), true)}
              />
              {p.price != null && <span className="text-xs">{won(p.price)}</span>}
            </label>
            <div className={field("stock")}>
              {title("stock")}
              <input
                {...numeric}
                name="stock"
                aria-label="재고 수량"
                placeholder="수량(개)"
                value={stock ?? ""}
                onFocus={() => {
                  props.manual();
                  edit("stock");
                }}
                onChange={(e) => {
                  try {
                    const n = number(e.target.value);
                    if (n === null) update({ stock: null, unallocated: undefined });
                    else change(allocate(p, n), true);
                  } catch (e) {
                    warn((e as Error).message);
                  }
                }}
              />
              {p.stock != null && <span className="text-xs">총 {p.stock}개</span>}
              {step === "stock" && (
                <button
                  className="ml-1 min-h-9 text-xs underline"
                  onClick={() => change(allocate(p, props.defaultStock))}
                >
                  기본 {props.defaultStock}개
                </button>
              )}
            </div>
          </div>
          {priceWarning(p.price) && <p className="text-sm text-amber-800">{priceWarning(p.price)}</p>}
          {p.unallocated !== undefined && (
            <div className="grid grid-cols-2 gap-1">
              <button className={button} onClick={() => change(allocate(p, p.unallocated!, "total"))}>
                전체 {stock}개
              </button>
              <button
                className={button}
                disabled={p.unallocated * p.variants.length > 10000000}
                onClick={() => change(allocate(p, p.unallocated!, "each"))}
              >
                각각 {stock}개
              </button>
              <p className="col-span-2 text-xs text-gray-600">
                전체 수량은 균등 배분하고 남은 수량은 위에서부터 한 개씩 더해요.
              </p>
            </div>
          )}
          {!!p.variants.length && (
            <details open={ready || undefined} className="rounded-xl border p-2 text-sm">
              <summary className="cursor-pointer font-bold">조합별 가격 · 재고 ({p.variants.length})</summary>
              <p className="mt-1 text-xs text-gray-600">
                추가금을 입력하면 판매가에 더해요. 가격을 직접 바꾸면 해당 가격으로 고정해요.
              </p>
              <div className="mt-2 max-h-52 space-y-1 overflow-auto">
                {p.variants.map((v, i) => (
                  <div className="grid grid-cols-[1fr_1fr_0.7fr_auto] items-end gap-1" key={v.name}>
                    <span className="col-span-4 break-all font-bold">{v.name}</span>
                    <label className="text-xs">
                      추가금
                      <input
                        {...numeric}
                        aria-label={v.name + " 추가금"}
                        value={v.extra ?? ""}
                        placeholder="없음"
                        onFocus={props.manual}
                        onChange={(e) => {
                          const extra = number(e.target.value) ?? 0;
                          change(changeVariant(p, i, { extra, price: (p.price ?? 0) + extra }), true);
                        }}
                      />
                    </label>
                    {(["price", "stock"] as const).map((k) => (
                      <label key={k} className="text-xs">
                        {labels[k]}
                        <input
                          {...numeric}
                          aria-label={v.name + " " + labels[k]}
                          value={v[k] || (k === "stock" ? 0 : "")}
                          onFocus={props.manual}
                          onChange={(e) => change(changeVariant(p, i, { [k]: number(e.target.value) ?? 0 }), true)}
                        />
                      </label>
                    ))}
                    <button
                      className={button}
                      onClick={() => change(changeVariant(p, i, { stock: 0 }), true)}
                      aria-pressed={v.stock === 0}
                    >
                      품절
                    </button>
                  </div>
                ))}
              </div>
            </details>
          )}
        </div>
        <div className={field("shippingFee")} data-testid="voice-shipping">
          {title("shippingFee")}
          <div className="grid grid-cols-2 gap-2">
            <label>
              {p.freeShippingThreshold ? "기준 미만 배송비" : "배송비(원)"}
              <input
                {...numeric}
                name="shippingFee"
                placeholder="배송비(원)"
                value={p.shippingFee ?? ""}
                onFocus={() => {
                  props.manual();
                  edit("shippingFee");
                }}
                onChange={(e) => update({ shippingFee: number(e.target.value) })}
              />
            </label>
            <label>
              무료배송 기준
              <input
                {...numeric}
                name="freeShippingThreshold"
                placeholder="기준 없음"
                value={p.freeShippingThreshold ?? ""}
                onFocus={() => {
                  props.manual();
                  edit("shippingFee");
                }}
                onChange={(e) =>
                  update({
                    freeShippingThreshold: number(e.target.value),
                    ...(e.target.value && p.shippingFee === 0 ? { shippingFee: null } : {}),
                  })
                }
              />
            </label>
          </div>
          <p className="mt-1 text-brand-800">
            {p.shippingFee === 0 ? "무료배송" : won(p.shippingFee)}{" "}
            {p.freeShippingThreshold != null && " · " + won(p.freeShippingThreshold) + " 이상 무료배송"}
          </p>
          {(active === "shippingFee" || step === "shippingFee" || !voice) && (
            <>
              <div className="mt-2 grid grid-cols-3 gap-1">
                {[2500, 3000, 3500, 4000, 5000].map((n) => (
                  <button className={button} key={n} onClick={() => fee(n)}>
                    {won(n)}
                  </button>
                ))}
                <button className={button} onClick={() => focus("shippingFee")}>
                  직접 입력
                </button>
                <button className={button} onClick={() => fee(0)}>
                  무료배송
                </button>
                <button
                  className={button + " col-span-2"}
                  disabled={!props.defaults}
                  onClick={() => {
                    if (!props.defaults) return;
                    if (p.freeShippingThreshold && props.defaults.shippingFee > 0) fee(props.defaults.shippingFee);
                    else change({ ...p, ...props.defaults });
                  }}
                >
                  기본 배송비
                </button>
              </div>
              {props.defaults && (
                <p className="mt-1 text-xs text-gray-600">기본값 · {describeShipping(props.defaults)}</p>
              )}
            </>
          )}
        </div>
      </fieldset>
      <fieldset disabled={busy} className="sticky bottom-0 grid grid-cols-2 gap-1.5 border-t bg-white p-3">
        {ready && !paused && (
          <button className={primary + " col-span-2"} onClick={props.confirm}>
            {mock ? "모의 등록 완료" : "확인하고 등록"}
          </button>
        )}
        {!paused && (
          <button
            className={button}
            onClick={() =>
              step === "shippingFee"
                ? dialog.current?.querySelector<HTMLInputElement>('[name="freeShippingThreshold"]')?.focus()
                : focus(step ?? "name")
            }
          >
            {step === "shippingFee" ? "기준 직접 입력" : "직접 입력"}
          </button>
        )}
        {!paused && (
          <button
            className={button}
            disabled={options !== null}
            onClick={() => (ready && !voice ? props.read() : props.resume(true))}
          >
            {ready && !voice ? "상품 정보 읽어주기" : "이 항목 다시 듣기"}
          </button>
        )}
        {(paused || !voice) && (
          <button className={button + " col-span-2"} disabled={options !== null} onClick={() => props.resume(false)}>
            <Play size={15} className="inline" /> {paused ? "이어서 등록" : "음성으로 전환"}
          </button>
        )}
        <button className={button} onClick={props.restart}>
          처음부터 다시
        </button>
        <button className={button} onClick={props.cancel}>
          취소
        </button>
      </fieldset>
      {props.notice}
    </dialog>
  );
}
