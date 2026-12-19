import { drawPhoto, prints, printSticker, dieCuts } from "./stickerPrints";
import type { PhotoBox, Placement } from "./stickerLayout";
// 512 좌표계. 색·프레임·장식을 한곳에서 정하고, 썸네일과 저장 이미지를 같은 함수로 그린다.
export const palettes = [
  ["로즈 핑크", "#ff91b2", "#de427c", "#ffe9f1"],
  ["샴페인 골드", "#ffcf68", "#c78324", "#fff8cd"],
  ["스카이", "#74cafa", "#287ed5", "#e0f8ff"],
  ["라벤더", "#bc9aff", "#7451cc", "#f7eaff"],
  ["밀크 화이트", "#ffffff", "#c7d4ea", "#f5f9ff"],
  ["브랜드 블루", "#568cf9", "#154ec3", "#cdeaff"],
];
export const templates = [
  ["classic", "클래식 화이트", 4],
  ["love", "러블리 하트", 0],
  ["stars", "샤이닝 스타", 1],
  ["ribbon", "새틴 리본", 0],
  ["flower", "블라썸 플라워", 0],
  ["crown", "로열 크라운", 1],
  ["heart", "하트 프레임", 0],
  ["cloud", "밀크 클라우드", 2],
  ["pearl", "쥬얼 펄", 4],
  ["butterfly", "버터플라이", 3],
  ...prints,
] as const;
export type Crop = Placement & { template: number; color: number; isolate?: boolean };
export type Portrait = { face?: PhotoBox; subject?: HTMLCanvasElement };
export function groupOf(i: number) {
  return i < 10 ? "클래식" : dieCuts.has(templates[i][0]) ? "칼선 스티커" : "사진 액자";
}
export const defaultCrop: Crop = {
  template: templates.findIndex(([id]) => id === "cut"),
  color: 5,
  x: 0,
  y: 0,
  zoom: 1,
  fit: "face",
  isolate: true,
};
export function surface(size = 512) {
  const c = document.createElement("canvas");
  c.width = c.height = size;
  return c;
}
export function hasCutout(image: HTMLImageElement) {
  const ctx = surface(48).getContext("2d")!;
  ctx.drawImage(image, 0, 0, 48, 48);
  const bytes = ctx.getImageData(0, 0, 48, 48).data;
  let clear = 0;
  for (let i = 3; i < bytes.length; i += 4) if (bytes[i] < 40) clear++;
  return clear > 105;
}
type Paint = string | CanvasGradient;
const tau = 2 * Math.PI;
const heart = "M0 -25 C-36 -81 -95 -9 0 54 C95 -9 36 -81 0 -25Z";
const shine = "M0 -53 Q5 -6 42 0 Q6 4 0 53 Q-5 5 -42 0 Q-5 -6 0 -53Z";
const wing = "M-3 1 C-71 -82 -74 6 -33 7 C-65 34 -11 60 -3 1Z";
export function paintSticker(
  canvas: HTMLCanvasElement,
  image: HTMLImageElement,
  crop: Crop,
  cutout = false,
  portrait: Portrait = {},
) {
  const [style] = templates[crop.template],
    [, base, deep, light] = palettes[crop.color];
  const sheet = surface(),
    c = sheet.getContext("2d")!;
  const circle = (x: number, y: number, r: number) => {
    const p = new Path2D();
    p.arc(x, y, r, 0, tau);
    return p;
  };
  function fill(p: Path2D, paint: Paint, stroke?: Paint, width = 2) {
    c.fillStyle = paint;
    c.fill(p);
    if (stroke) {
      c.strokeStyle = stroke;
      c.lineWidth = width;
      c.lineJoin = "round";
      c.stroke(p);
    }
  }
  function fade(x: number, y: number, x2: number, y2: number, ...colors: string[]) {
    const g = c.createLinearGradient(x, y, x2, y2);
    colors.forEach((v, i) => g.addColorStop(i / (colors.length - 1), v));
    return g;
  }
  function at(x: number, y: number, scale: number, turn: number, fn: () => void) {
    c.save();
    c.translate(x, y);
    c.rotate(turn);
    c.scale(scale, scale);
    fn();
    c.restore();
  }
  function pearl(x: number, y: number, r: number, color = light) {
    const g = c.createRadialGradient(x - r * 0.34, y - r * 0.44, 0, x, y, r);
    g.addColorStop(0, "#fff");
    g.addColorStop(0.37, color);
    g.addColorStop(0.83, deep);
    g.addColorStop(1, "#fff");
    fill(circle(x, y, r), g, "#ffffffd0", 1.3);
  }
  function star(x: number, y: number, s: number, angle = 0) {
    at(x, y, s, angle, () => {
      fill(new Path2D(shine), fade(-16, -40, 18, 46, "#fff9be", base, deep), "#fff", 5);
      fill(new Path2D("M0 -35 L0 0 L-23 0 Q-2 -3 0 -35"), "#ffffffba");
    });
  }
  function charm(x: number, y: number, s: number, a: number) {
    at(x, y, s, a, () => {
      fill(new Path2D(heart), fade(-20, -42, 12, 51, light, base, deep), "#fff", 5);
      fill(new Path2D("M-39 -15Q-35 -42 -13 -31Q-29 -28 -34 -14Z"), "#fff9fa");
    });
  }
  const subject = crop.isolate !== false && dieCuts.has(style) ? portrait.subject : undefined;
  if (crop.template >= 10) {
    printSticker(c, style, palettes[crop.color], subject ?? image, cutout || !!subject, crop, portrait.face);
    finishSticker(canvas, sheet);
    return;
  }
  const cy = style === "crown" || style === "ribbon" ? 281 : cutout ? 277 : 256;
  const r = style === "classic" ? 211 : style === "pearl" ? 182 : style === "flower" || style === "cloud" ? 179 : 191;
  const rim = fade(100, 45, 406, 469, light, base, light, base, deep);
  let frame = circle(256, cy, r);
  if (style === "heart") {
    frame = new Path2D();
    frame.addPath(new Path2D(heart), new DOMMatrix().translate(256, 239).scale(4.29, 4.12));
  }
  if (style === "flower" || style === "cloud") {
    const n = style === "flower" ? 16 : 12;
    for (let i = 0; i < n; i++) {
      const a = (i * tau) / n;
      fill(circle(256 + Math.cos(a) * 170, cy + Math.sin(a) * 170, style === "flower" ? 48 : 54), rim);
    }
    fill(circle(256, cy, 193), light);
  }
  fill(frame, light, rim, style === "classic" ? 13 : 26);
  if (crop.fit && crop.fit !== "cover") {
    const radius = style === "classic" ? r - 8 : r - 32;
    const width = radius * 1.35;
    const height = style === "ribbon" ? 214 : width;
    const safe =
      style === "heart"
        ? { x: 151, y: 151, w: 210, h: 185 }
        : { x: 256 - width / 2, y: (style === "ribbon" ? 302 : cy) - height / 2, w: width, h: height };
    drawPhoto(
      c,
      image,
      frame,
      safe,
      crop,
      (2 * r + (style === "heart" ? 60 : 0)) / Math.min(image.naturalWidth, image.naturalHeight),
      portrait.face,
      cutout,
    );
    c.strokeStyle = "white";
    c.lineWidth = 5;
    c.stroke(frame);
  } else {
    c.save();
    c.clip(frame);
    const k = ((2 * r + (style === "heart" ? 60 : 0)) * crop.zoom) / Math.min(image.naturalWidth, image.naturalHeight);
    const w = image.naturalWidth * k,
      h = image.naturalHeight * k;
    const draw = () => c.drawImage(image, 256 - w / 2 + crop.x, cy - h / 2 + crop.y - (cutout ? 38 : 0), w, h);
    c.imageSmoothingQuality = "high";
    draw();
    c.restore();
    c.strokeStyle = "white";
    c.lineWidth = 5;
    c.stroke(frame);
    if (cutout) {
      c.save();
      c.beginPath();
      c.rect(38, 33, 436, cy - 35);
      c.clip();
      draw();
      c.restore();
    }
  }
  if (style === "love") {
    charm(85, 135, 0.89, -0.34);
    charm(415, 371, 1, 0.27);
    charm(438, 100, 0.53, 0.26);
    charm(65, 337, 0.48, -0.42);
    star(365, 436, 0.39);
  }
  if (style === "stars") {
    star(410, 130, 1.26, 0.14);
    star(100, 368, 1.08, -0.13);
    star(58, 303, 0.49);
    star(149, 426, 0.46);
    star(345, 65, 0.44);
    pearl(450, 202, 9);
    pearl(67, 411, 8);
  }
  if (style === "ribbon")
    at(256, 90, 0.99, -0.04, () => {
      for (const side of [1, -1]) {
        c.save();
        c.scale(side, 1);
        fill(
          new Path2D("M4 1Q40 8 96 70L66 63L60 89Q31 32 3 17Z"),
          fade(18, 16, 71, 76, deep, base, light, base),
          deep,
          1.4,
        );
        fill(
          new Path2D("M0 -8C92 -100 109 -41 103 19Q95 51 23 17L0 14Z"),
          fade(8, -18, 100, 28, deep, base, light, base, deep),
          deep,
          2,
        );
        fill(new Path2D("M10 3Q67 -20 94 14Q54 5 10 13"), fade(13, 5, 109, 0, deep, base, deep));
        fill(new Path2D("M28 -23Q86 -70 92 -38Q79 -52 28 -23"), "#ffffffaa");
        c.restore();
      }
      fill(new Path2D("M-15 -15Q0 -22 15 -15L18 16Q0 24 -18 16Z"), fade(-19, -12, 17, -5, deep, light, base, deep));
      pearl(0, 1, 9, "#fff8df");
    });
  if (style === "flower") {
    for (let i = 0; i < 16; i++) {
      let a = (i * tau) / 16;
      pearl(256 + 201 * Math.cos(a), cy + 201 * Math.sin(a), 5, "#fff5cc");
    }
    for (const [x, y, size] of [
      [390, 394, 1],
      [432, 331, 0.62],
      [96, 133, 0.68],
    ]) {
      at(x, y, size, 0, () => {
        for (let j = 0; j < 5; j++) {
          const a = (j * tau) / 5;
          fill(circle(Math.cos(a) * 21, Math.sin(a) * 21, 19), fade(0, -36, 12, 40, "#fff", light, base), "#fff", 3);
        }
        pearl(0, 0, 13, "#ffdc74");
      });
    }
  }
  if (style === "crown")
    at(255, 85, 1, -0.08, () => {
      fill(
        new Path2D("M-91 -29L-40 -1L0 -45L40 -1L91 -29L68 35Q0 48 -68 35Z"),
        fade(-85, -36, 91, 34, deep, base, "#fff7c2", base, deep),
        deep,
        3,
      );
      fill(new Path2D("M-72 24Q0 34 72 24L68 40Q0 49 -68 40Z"), fade(0, 21, 0, 46, deep, light, base, deep));
      for (const [x, y] of [
        [-91, -30],
        [0, -44],
        [91, -30],
      ])
        pearl(x, y, 10);
      for (const x of [-39, 39]) pearl(x, 12, 7, "#fff");
      fill(new Path2D("M0 -20L13 1L0 20L-13 1Z"), fade(-8, -9, 9, 14, "#fff", "#7dd5ff", "#1b62d2"), "#fff", 3);
    });
  if (style === "heart") {
    star(62, 269, 0.62, -0.12);
    star(415, 312, 0.82);
    star(363, 373, 0.36);
  }
  if (style === "cloud") {
    star(100, 120, 0.59);
    star(424, 364, 0.6);
    pearl(377, 420, 11);
    pearl(405, 401, 6);
  }
  if (style === "pearl") {
    for (let i = 0; i < 41; i++) {
      const a = (tau * i) / 41;
      pearl(256 + 202 * Math.cos(a), cy + 202 * Math.sin(a), 15);
    }
    for (const [x, y, s] of [
      [104, 124, 0.8],
      [414, 379, 0.74],
      [370, 421, 0.38],
    ])
      star(x, y, s, 0.12);
  }
  if (style === "butterfly") {
    for (const [x, y, k, a] of [
      [393, 107, 1.12, 0.45],
      [103, 389, 0.78, -0.47],
    ]) {
      at(x, y, k, a, () => {
        for (const side of [1, -1]) {
          c.save();
          c.scale(side, 1);
          fill(new Path2D(wing), fade(-53, -39, -18, 40, light, base, deep, base), "#fff", 3);
          fill(new Path2D("M-3 2Q-52 -37 -49 -17Q-42 -5 -3 2"), "#ffffff80");
          fill(new Path2D("M-5 5Q-34 11 -30 24Q-21 35 -5 5"), "#ffdbe9ac");
          c.restore();
        }
        for (let i = 0; i < 4; i++) pearl(0, -9 + i * 7, 5 - i * 0.5, "#ffdb7c");
      });
    }
    star(442, 191, 0.42);
    star(152, 438, 0.36);
    pearl(74, 320, 8);
  }
  finishSticker(canvas, sheet);
}
function finishSticker(canvas: HTMLCanvasElement, sheet: HTMLCanvasElement) {
  // 흰색 칼선으로 장식까지 연결하고 그림자는 투명 여백 안에서만 그린다.
  const border = surface(),
    b = border.getContext("2d")!;
  for (let i = 0; i < 20; i++) b.drawImage(sheet, Math.cos((tau * i) / 20) * 8, Math.sin((tau * i) / 20) * 8);
  b.globalCompositeOperation = "source-in";
  b.fillStyle = "white";
  b.fillRect(0, 0, 512, 512);
  const out = canvas.getContext("2d")!;
  out.clearRect(0, 0, canvas.width, canvas.height);
  out.save();
  out.scale(canvas.width / 512, canvas.height / 512);
  out.beginPath();
  out.rect(11, 11, 490, 490);
  out.clip();
  out.shadowColor = "#23315540";
  out.shadowBlur = 6;
  out.shadowOffsetY = 4;
  out.drawImage(border, 0, 0);
  out.shadowColor = "transparent";
  out.drawImage(sheet, 0, 0);
  out.restore();
}
