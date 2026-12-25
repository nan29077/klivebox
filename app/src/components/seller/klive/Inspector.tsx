"use client";
import { useState } from "react";
import {
  backdrops,
  beautyKeys,
  beautyLabels,
  beautyNames,
  beautyPreset,
  colors,
  faceNames,
  fonts,
  layerSchema,
  motions,
  triggers,
  type Scene,
  type Layer,
  type Library,
} from "@/lib/klive/model";
import { Profile } from "./Host";
import { particleSource } from "@/lib/klive/art";
import { CHAT_EFFECTS, effectStickerSrc } from "@/lib/live/chatEffects";
import { LetterStyles } from "./LetterStyles";
import { selectSource } from "@/lib/klive/playback";
import c from "./Editor.module.css";
type Props = {
  layer?: Layer;
  scene: Scene;
  lib: Library;
  change: (s: Partial<Scene>) => void;
  patch: (s: Partial<Layer>) => void;
  uploading: boolean;
  upload: (f: File) => void;
};
export function Inspector({
  layer: l,
  scene: s,
  lib,
  change,
  patch,
  upload,
  uploading,
}: Props) {
  const [tab, set] = useState("요소");
  const [trigger, choose] = useState(triggers[0]),
    [value, num] = useState(10),
    [msg, say] = useState("감사합니다!"),
    [art, effect] = useState("clap");
  const range = (
    label: string,
    v: number,
    fn: (n: number) => void,
    min = 0,
    max = 100,
  ) => (
    <label key={label} className={c.line}>
      {label} {v}
      <input
        type="range"
        min={min}
        max={max}
        value={v}
        onChange={(e) => fn(+e.target.value)}
      />
    </label>
  );
  function field(k: keyof Layer, label: string, list?: string[]) {
    if (!l) return null;
    const v = l[k] ?? (k === "accent" ? l.color2 : l.line);
    const commit = (val: unknown) => {
      const test = layerSchema.safeParse({ ...l, [k]: val });
      if (!test.success) return;
      const next: Partial<Layer> = { [k]: val };
      if (l.ratio && k === "w")
        next.h = Math.min(200, Math.max(1, (l.h * Number(val)) / l.w));
      if (l.ratio && k === "h")
        next.w = Math.min(200, Math.max(1, (l.w * Number(val)) / l.h));
      patch(next);
    };
    return (
      <label className={c.line} key={k}>
        {label}
        {list ? (
          <select
            value={String(v)}
            onChange={(e) =>
              commit(typeof v === "number" ? +e.target.value : e.target.value)
            }
          >
            {list.map((name, i) => (
              <option value={typeof v === "number" ? i : name} key={name}>
                {name}
              </option>
            ))}
          </select>
        ) : typeof v === "boolean" ? (
          <input
            type="checkbox"
            checked={v}
            onChange={(e) => commit(e.target.checked)}
          />
        ) : typeof v === "number" ? (
          <input
            type="number"
            step="any"
            key={l.id + k + v}
            defaultValue={Number(v.toFixed(2))}
            onKeyDown={(e) => {
              if (e.key === "Enter") e.currentTarget.blur();
            }}
            onBlur={(e) => {
              commit(Number(e.target.value));
              e.target.value = String(v);
            }}
          />
        ) : (
          <input
            type={
              [
                "bg",
                "bg2",
                "line",
                "color",
                "color2",
                "accent",
                "shade",
                "depthColor",
              ].includes(k)
                ? "color"
                : "text"
            }
            value={String(v)}
            onChange={(e) => commit(e.target.value)}
          />
        )}
      </label>
    );
  }
  return (
    <div className={c.side}>
      <div className={c.inspectorTabs}>
        {["요소", "뷰티", "얼굴·색감", "구매·자동"].map((t) => (
          <button key={t} aria-pressed={tab === t} onClick={() => set(t)}>
            {t === "얼굴·색감"
              ? "얼굴 장식"
              : t === "구매·자동"
                ? "판매 알림"
                : t === "요소"
                  ? "자막·이미지"
                  : t}
          </button>
        ))}
      </div>
      {tab === "요소" &&
        (!l ? (
          <p>편집할 요소를 추가하거나 레이어를 선택하세요.</p>
        ) : (
          <>
            <h3>선택 요소 {l.locked ? " · 잠금" : ""}</h3>
            {l.kind !== "image" && l.kind !== "shape" && (
              <>
                {particleSource(l) && (
                  <div className={c.alertArt}>
                    <img src={particleSource(l)} alt="" />
                    직접 입력하면 그림 대신 문구가 표시됩니다.
                  </div>
                )}
                <textarea
                  aria-label="문구"
                  maxLength={500}
                  value={particleSource(l) ? "" : l.text}
                  onChange={(e) => patch({ text: e.target.value })}
                />
                <p>
                  {l.kind === "timer"
                    ? "초 단위 시간을 입력하세요."
                    : "문구는 | 로 구분하면 자동으로 순환합니다."}
                </p>
              </>
            )}
            {l.kind === "banner" && field("label", "고정 제목")}
            <details open={l.kind !== "image"}>
              <summary>위치 · 크기</summary>
              {field("x", "가로 위치 %")}
              {field("y", "세로 위치 %")}
              {field("w", "너비 %")}
              {field("h", "높이 %")}
              {field("ratio", "비율 유지")}
              {field("angle", "회전 각도")}
              {field("opacity", "불투명도")}
              <div className={c.row}>
                {["왼쪽", "가운데", "오른쪽", "상단", "중앙", "하단"].map(
                  (a, i) => (
                    <button
                      key={a}
                      onClick={() =>
                        patch(
                          i < 3
                            ? { x: [l.w / 2, 50, 100 - l.w / 2][i] }
                            : { y: [l.h / 2, 50, 100 - l.h / 2][i - 3] },
                        )
                      }
                    >
                      {a}
                    </button>
                  ),
                )}
              </div>
            </details>
            {l.kind !== "image" && l.kind !== "shape" && (
              <>
                <details>
                  <summary>고급 문자 효과</summary>
                  <LetterStyles patch={patch} />
                  <p>시안을 누르면 현재 문구에 스타일과 동작을 적용합니다.</p>
                  {field("wrap", "자동 줄바꿈")}
                  {field("fit", "크기에 맞춤")}
                  {field("textAlpha", "글자 불투명도")}
                  {field("depth", "입체 깊이 (0~16)")}
                  {field("depthColor", "입체 옆면")}
                  {field("gradient", "그라데이션")}
                  {field("gradientAngle", "색상 각도 °")}
                  {field("highlight", "강조 단어")}
                  {field("accent", "단어 색상")}
                  {field("shine", "네온")}
                  {field("neon", "빛 번짐 (1~45)")}
                </details>
                <details>
                  <summary>글자 · 윤곽 · 그림자</summary>
                  {field("font", "글꼴", fonts)}
                  {field("size", "글자 크기")}
                  {field("bold", "굵게")}
                  {field("italic", "기울기")}
                  {field("underline", "밑줄")}
                  {field("strike", "취소선")}
                  {field("vertical", "세로쓰기")}
                  {field("color", "글자색")}
                  {field("color2", "강조색")}
                  {field("spacing", "글자 간격")}
                  {field("leading", "줄 간격")}
                  {field("align", "가로 정렬", ["left", "center", "right"])}
                  {field("valign", "세로 정렬", ["top", "middle", "bottom"])}
                  {field("outline", "외곽선")}
                  {field("outline2", "이중선")}
                  {field("line", "윤곽색")}
                  {field("shadow", "그림자")}
                  {field("dx", "좌우 그림자")}
                  {field("dy", "상하 그림자")}
                  {field("shade", "그림자 색")}
                  {field("shadeAlpha", "그림자 농도")}
                </details>
              </>
            )}
            <details>
              <summary>배경 · 테두리</summary>
              {field("style", "형태", backdrops)}
              {field("bg", "배경색")}
              {field("bg2", "보조색")}
              {field("alpha", "불투명도")}
              {field("radius", "모서리")}
              {field("border", "굵기")}
              {field("line", "테두리색")}
              {field("pad", "여백")}
            </details>
            <details open={l.kind === "image"}>
              <summary>이미지 · 로고</summary>
              <label className={c.file}>
                {uploading ? "이미지 준비 중…" : "이미지 등록·교체"}
                <input
                  type="file"
                  disabled={uploading || l.locked}
                  accept="image/png,image/jpeg,image/webp,image/gif"
                  onChange={(e) => {
                    if (e.target.files?.[0]) upload(e.target.files[0]);
                    e.target.value = "";
                  }}
                />
              </label>
              <p>
                JPG · PNG · GIF · WebP 6MB 이하
                <br />
                움직이는 이미지는 최대 90장까지 지원합니다. 위치와 크기는
                유지됩니다.
              </p>
              {l.clips.length > 0 && (
                <div className={c.reel}>
                  <h4>움직이는 이미지</h4>
                  <p>
                    {l.clips.find((a) => a.src === l.src)?.delays.length ?? 0}장
                    · 0회는 계속 반복합니다.
                  </p>
                  {field("playback", "재생 방식", [
                    "정방향",
                    "역방향",
                    "왕복",
                    "정지",
                  ])}
                  {l.playback === "정지" ? (
                    range(
                      "정지 프레임",
                      Math.min(
                        l.still,
                        l.clips.find((a) => a.src === l.src)?.delays.length ??
                          90,
                      ),
                      (still) => patch({ still }),
                      1,
                      l.clips.find((a) => a.src === l.src)?.delays.length ?? 90,
                    )
                  ) : (
                    <>
                      {field("playRate", "배속 (0.1~4)")}
                      {field("loops", "반복 횟수")}
                    </>
                  )}
                </div>
              )}
              <div className={c.row}>
                {lib.images.map((src) => (
                  <button
                    key={src}
                    aria-pressed={l.src === src}
                    onClick={() =>
                      patch({ ...selectSource(l, src, lib.clips), still: 1 })
                    }
                  >
                    <img className={c.thumb} alt="이미지 선택" src={src} />
                    {lib.clips.some((a) => a.src === src) && "▶"}
                  </button>
                ))}
              </div>
              <div className={c.row}>
                <button
                  disabled={
                    !l.src || l.slides.includes(l.src) || l.slides.length >= 12
                  }
                  onClick={() =>
                    patch({ slides: [...new Set([...l.slides, l.src])] })
                  }
                >
                  슬라이드 추가 {l.slides.length}
                </button>
                <button
                  onClick={() => patch(selectSource(l, l.src, lib.clips, []))}
                >
                  비우기
                </button>
              </div>
              {l.slides.length > 0 && (
                <>
                  {field("slideTime", "교체 간격 (초)")}
                  <div className={c.row}>
                    {l.slides.map((s, i) => (
                      <button
                        key={i}
                        aria-label={i + 1 + "번 슬라이드 삭제"}
                        onClick={() =>
                          patch(
                            selectSource(
                              l,
                              l.src,
                              lib.clips,
                              l.slides.filter((_, n) => i !== n),
                            ),
                          )
                        }
                      >
                        <img className={c.thumb} alt="" src={s} /> ×
                      </button>
                    ))}
                  </div>
                </>
              )}
              {field("contain", "사진 전체 보기")}
              {field("crop", "확대 자르기")}
              {range("가로 초점", l.focusX, (focusX) => patch({ focusX }))}
              {range("세로 초점", l.focusY, (focusY) => patch({ focusY }))}
              {field("flip", "좌우 반전")}
              {field("brightness", "밝기")}
              {field("contrast", "대비")}
              {field("saturation", "채도")}
            </details>
            <details open={l.kind === "effect"}>
              <summary>움직임 · 시간</summary>
              {field("motion", "동작", motions)}
              {field("speed", "속도")}
              {field("distance", "이동 거리")}
              {field("count", "입자 수")}
              {field("delay", "시작 지연(초)")}
              {field("duration", "유지(초)")}
              {field("repeat", "반복 횟수")}
              {field("gap", "반복 간격")}
              {field("enter", "등장", ["없음", "페이드", "확대", "왼쪽"])}
              {field("exit", "퇴장", ["없음", "페이드", "축소", "오른쪽"])}
              <p>유지 시간과 반복 횟수는 0이면 제한이 없어요.</p>
            </details>
          </>
        ))}
      {tab === "뷰티" && (
        <>
          <h3>원터치 피부 보정</h3>
          <div className={c.profiles}>
            {beautyNames.map((name, i) => (
              <button
                key={name}
                aria-pressed={beautyKeys.every(
                  (k) => beautyPreset(i)[k] === s.beauty[k],
                )}
                onClick={() =>
                  change({ beauty: beautyPreset(i), beautyStrength: 100 })
                }
              >
                <Profile look={{ beauty: beautyPreset(i) }} />
                {name}
              </button>
            ))}
          </div>
          <div className={c.reel}>
            {range("전체 강도", s.beautyStrength, (beautyStrength) =>
              change({ beautyStrength }),
            )}
          </div>
          {Object.entries({
            "피부 · 조명": [
              "smooth",
              "blemish",
              "light",
              "tone",
              "glow",
              "vitality",
            ],
            "눈 · 얼굴 윤곽": [
              "eye",
              "iris",
              "shadow",
              "width",
              "jaw",
              "contour",
              "nose",
            ],
            "볼 · 입술": ["blush", "cheekLift", "lip", "lipGloss"],
          }).map(([name, keys]) => (
            <details key={name} open={name === "피부 · 조명"}>
              <summary>{name}</summary>
              {beautyKeys.map((k, i) =>
                keys.includes(k)
                  ? range(
                      beautyLabels[i],
                      s.beauty[k],
                      (v) => change({ beauty: { ...s.beauty, [k]: v } }),
                      k === "tone" || k === "cheekLift" ? -100 : 0,
                    )
                  : null,
              )}
              {name === "볼 · 입술" &&
                (["blushColor", "lipColor"] as const).map((k) => (
                  <label className={c.line} key={k}>
                    {k === "blushColor" ? "볼 색상" : "입술 색상"}
                    <input
                      type="color"
                      value={s[k]}
                      onChange={(e) => change({ [k]: e.target.value })}
                    />
                  </label>
                ))}
            </details>
          ))}
          <p>실제 카메라 보정 결과는 연결된 휴대폰에서 확인하세요.</p>
        </>
      )}
      {tab === "얼굴·색감" && (
        <>
          <h3>색감과 얼굴 장식</h3>
          <label className={c.check}>
            <input
              type="checkbox"
              checked={s.protect}
              onChange={(e) => change({ protect: e.target.checked })}
            />
            상품 원색 보호
          </label>
          {range("필터 강도", s.intensity, (v) => change({ intensity: v }))}
          <select
            value={s.filter}
            onChange={(e) => change({ filter: +e.target.value })}
          >
            {colors.map((a, i) => (
              <option key={i} value={i}>
                {a}
              </option>
            ))}
          </select>
          <p>
            표정 효과는 예시로 표시되고 방송에서는 웃음과 윙크에 반응합니다.
          </p>
          <div className={c.profiles}>
            {faceNames.map((a, i) => (
              <button
                aria-pressed={s.face === i}
                key={i}
                onClick={() => change({ face: i })}
              >
                <Profile look={{ face: i }} />
                {a}
              </button>
            ))}
          </div>
        </>
      )}
      {tab === "구매·자동" && (
        <>
          <h3>구매 알림 위치</h3>
          <select
            value={s.purchase}
            onChange={(e) =>
              change({ purchase: e.target.value as Scene["purchase"] })
            }
          >
            <option value="web">웹 설정 유지</option>
            <option value="app">앱 영상에 합성</option>
            <option value="external">외부 소스만</option>
          </select>
          <p>
            영상에 합성한 구매 정보는 녹화본에도 남습니다. 같은 OBS 소스는 꺼
            주세요.
          </p>
          <label className={c.check}>
            <input
              type="checkbox"
              checked={s.sound}
              onChange={(e) => change({ sound: e.target.checked })}
            />
            휴대폰 알림음
          </label>
          {range("세로 위치", s.alertY, (v) => change({ alertY: v }))}
          {range(
            "표시 시간(초)",
            s.seconds,
            (v) => change({ seconds: v }),
            2,
            15,
          )}
          {(["saleAt", "endAt"] as const).map((k) => (
            <label key={k}>
              {k === "endAt" ? "마감 시간" : "타임세일 시작"}
              <input
                type="datetime-local"
                value={
                  s[k]
                    ? new Date(s[k] - new Date().getTimezoneOffset() * 60000)
                        .toISOString()
                        .slice(0, 16)
                    : ""
                }
                onChange={(e) =>
                  change({ [k]: Date.parse(e.target.value) || 0 })
                }
              />
            </label>
          ))}
          <h4>자동 실행 조건</h4>
          <select value={trigger} onChange={(e) => choose(e.target.value)}>
            {triggers.map((a) => (
              <option key={a}>{a}</option>
            ))}
          </select>
          <label className={c.line}>
            기준값
            <input
              type="number"
              min={0}
              value={value}
              onChange={(e) => num(Math.max(0, +e.target.value))}
            />
          </label>
          <p>
            주문은 건, 매출은 원, 재고는 개, 마감은 남은 초 기준입니다. 매출과
            목표는 결제 확인 건만 사용합니다.
          </p>
          <div className={c.alertArt}>
            <img alt="" src={effectStickerSrc(art)} />
            <select
              aria-label="알림 스티커"
              value={art}
              onChange={(e) => effect(e.target.value)}
            >
              {CHAT_EFFECTS.map((e) => (
                <option value={e.id} key={e.id}>
                  {e.label}
                </option>
              ))}
            </select>
          </div>
          <input
            aria-label="자동 문구"
            value={msg}
            maxLength={100}
            onChange={(e) => say(e.target.value)}
          />
          <button
            disabled={!msg.trim() || s.rules.length >= 20}
            onClick={() =>
              change({
                rules: [...s.rules, { trigger, value, text: msg, art }],
              })
            }
          >
            조건 추가
          </button>
          {s.rules.map((r, i) => (
            <div className={c.rule} key={i}>
              {CHAT_EFFECTS.some((e) => e.id === r.art) && (
                <img className={c.mini} alt="" src={effectStickerSrc(r.art)} />
              )}{" "}
              {r.trigger} · {r.value} · {r.text}{" "}
              <button
                onClick={() =>
                  change({ rules: s.rules.filter((_, j) => j !== i) })
                }
              >
                삭제
              </button>
            </div>
          ))}
        </>
      )}
    </div>
  );
}
