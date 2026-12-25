"use client";
import { faceArt, particleSource } from "@/lib/klive/art";
import { type Scene, type Layer } from "@/lib/klive/model";
import c from "./Editor.module.css";

// 미리보기 전용 사진. 장면이나 보관함에는 사진 주소와 기준점을 넣지 않는다.
const portrait = "/klive-host.webp";
const tones = [
  [100, 0, 0],
  [120, 0, 0],
  [83, 2, 0],
  [105, 7, 2],
  [88, 6, 0],
  [92, 5, 5],
  [98, 4, 9],
  [99, 3, -5],
  [105, 2, 13],
  [103, 6, 10],
  [112, 3, 20],
  [111, 3, -7],
  [97, 4, -14],
  [108, 1, -12],
  [117, 0, 5],
  [113, 0, -4],
  [94, 9, 0],
  [89, 1, 20],
  [110, -3, 8],
  [122, -3, 16],
  [100, 0, 0],
];
type Look = Partial<
  Pick<
    Scene,
    | "beauty"
    | "beautyStrength"
    | "filter"
    | "protect"
    | "intensity"
    | "face"
    | "blushColor"
    | "lipColor"
  >
>;
export function Host({ look }: { look: Look }) {
  const { beauty: b, face = 0, filter = 0 } = look;
  const power = (look.beautyStrength ?? 100) / 100,
    strength = (look.intensity ?? 80) / 100;
  const [contrast, light, warm] = tones[filter];
  const grade =
    "contrast(" +
    (100 + (contrast - 100) * strength) +
    "%) brightness(" +
    (100 + light * strength) +
    "%) sepia(" +
    Math.max(0, warm * strength) +
    "%) hue-rotate(" +
    Math.max(0, -warm * strength) +
    "deg) grayscale(" +
    (filter === 20 ? strength : 0) +
    ")";
  const beauty =
    "brightness(" +
    (100 + (b?.light ?? 0) * power * 0.35) +
    "%) saturate(" +
    (100 + (b?.vitality ?? 0) * power * 0.5) +
    "%) sepia(" +
    Math.max(0, (b?.tone ?? 0) * power * 0.32) +
    "%)";
  return (
    <div className={c.host} aria-hidden="true">
      <img
        src={portrait}
        alt=""
        draggable={false}
        style={{ filter: look.protect ? undefined : grade }}
      />
      {(b || filter > 0) && (
        <img
          src={portrait}
          alt=""
          draggable={false}
          style={{
            maskImage:
              "radial-gradient(ellipse 15% 11% at 50% 40%,black 70%,transparent)",
            filter: grade + " " + beauty,
          }}
        />
      )}
      {b && (
        <div
          style={{
            background: [41.5, 58.5]
              .map(
                (x) =>
                  "radial-gradient(ellipse 5% 2.3% at " +
                  x +
                  "% " +
                  (41.6 - b.cheekLift * 0.018) +
                  "%," +
                  (look.blushColor ?? "#ff7892") +
                  ",transparent)",
              )
              .join(","),
            opacity: b.blush * power * 0.006,
          }}
        />
      )}
      {b && (
        <div
          style={{
            background:
              "radial-gradient(ellipse 6% 1.6% at 50% 45.7%," +
              (look.lipColor ?? "#eb415d") +
              ",transparent)",
            opacity: b.lip * power * 0.006,
          }}
        />
      )}
      {faceArt[face - 1]?.map(({ src, anchor, width, dx, dy }, i) => {
        // 사진에서 측정한 눈 사이 거리와 얼굴 폭을 각각 기준으로 맞춘다.
        const [x, y] =
          anchor === "eyes"
            ? [49.8, 37.85]
            : anchor === "nose"
              ? [50, 42]
              : anchor === "lip"
                ? [50, 43.5]
                : anchor === "cheek"
                  ? [dx < 0 ? 41.2 : 58.8, 41.35]
                  : [50 + 28 * dx, 29.8];
        return (
          <img
            key={i}
            data-anchor={anchor}
            src={src}
            alt=""
            draggable={false}
            style={{
              left: x + "%",
              top: y + (dy * 28 * 9) / 16 + "%",
              width: (anchor === "eyes" ? 11.6 : 28) * width + "%",
              transform: "translate(-50%,-50%) rotate(-1deg)",
            }}
          />
        );
      })}
    </div>
  );
}
export function Profile({ look }: { look: Look }) {
  return (
    <span className={c.profile}>
      <Host look={look} />
    </span>
  );
}
export function Swatch({ layers, scene }: { layers: Layer[]; scene?: Scene }) {
  const visible = layers.filter((l) => !l.hidden);
  const src =
    visible.find((l) => l.src)?.src ||
    visible.map(particleSource).find(Boolean);
  return (
    <span className={c.swatch}>
      {scene && <Profile look={scene} />}
      {src && <img src={src} alt="" loading="lazy" />}
      {!src && !scene && <Profile look={{}} />}
    </span>
  );
}
