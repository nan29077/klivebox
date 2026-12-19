import { placePhoto, type PhotoBox } from "./stickerLayout";
import type { Crop } from "./stickerStudio";

export const prints = [
  ["oak", "월넛 갤러리", 1],
  ["gilded", "앤티크 골드", 1],
  ["insta", "한 장의 추억", 0],
  ["stamp", "여행 우표", 2],
  ["arch", "아치 창가", 3],
  ["film", "시네마 필름", 5],
  ["acrylic", "투명 아크릴", 2],
  ["book", "꽃갈피", 0],
  ["cut", "화이트 칼선", 5],
  ["pop", "팝 아트", 1],
  ["ears", "포근한 토끼", 0],
  ["angel", "천사 날개", 2],
  ["comic", "고마워요 말풍선", 3],
  ["teddy", "곰돌이 포옹", 1],
  ["parcel", "선물 상자", 0],
  ["planet", "우주 유영", 3],
  ["tabs", "다이어리 씰", 2],
  ["starlight", "별빛 응원", 1],
  ["pet", "고양이 젤리", 0],
  ["ticket", "라이브 티켓", 5],
] as const;
export const dieCuts = new Set<string>(prints.slice(8).map(([id]) => id));
type Ink = string | CanvasGradient;
type Photo = HTMLImageElement | HTMLCanvasElement;

export function drawPhoto(
  c: CanvasRenderingContext2D,
  image: Photo,
  frame: Path2D,
  safe: PhotoBox,
  crop: Crop,
  cover: number,
  face?: PhotoBox,
  transparent = false,
  outline = false,
) {
  const w = image instanceof HTMLImageElement ? image.naturalWidth : image.width;
  const h = image instanceof HTMLImageElement ? image.naturalHeight : image.height;
  const box = placePhoto(w, h, safe, cover, crop, face);
  c.save();
  c.clip(frame);
  c.imageSmoothingQuality = "high";
  if (!transparent && crop.fit && crop.fit !== "cover") {
    // 가로·세로 비율이 서로 다르면 빈 공간만 원본의 부드러운 색으로 채운다.
    const s = cover * 1.26;
    c.save();
    c.globalAlpha = 0.6;
    const tiny = document.createElement("canvas");
    tiny.width = tiny.height = 12;
    tiny.getContext("2d")!.drawImage(image, 0, 0, 12, 12);
    c.drawImage(tiny, 256 - (w * s) / 2, 256 - (h * s) / 2, w * s, h * s);
    c.restore();
  }
  if (outline) {
    const silhouette = document.createElement("canvas");
    silhouette.width = silhouette.height = 512;
    const ink = silhouette.getContext("2d")!;
    ink.drawImage(image, box.x, box.y, box.w, box.h);
    ink.globalCompositeOperation = "source-in";
    ink.fillStyle = "#fff";
    ink.fillRect(0, 0, 512, 512);
    for (let i = 0; i < 16; i++)
      c.drawImage(silhouette, Math.cos((i * Math.PI) / 8) * 9, Math.sin((i * Math.PI) / 8) * 9);
  }
  c.drawImage(image, box.x, box.y, box.w, box.h);
  c.restore();
}
export function printSticker(
  c: CanvasRenderingContext2D,
  style: string,
  colors: readonly string[],
  image: Photo,
  transparent: boolean,
  crop: Crop,
  face?: PhotoBox,
) {
  const [, base, deep, light] = colors;
  const white = "#fff",
    ink = "#19284b";
  const W = image instanceof HTMLImageElement ? image.naturalWidth : image.width;
  const H = image instanceof HTMLImageElement ? image.naturalHeight : image.height;
  const fill = (p: Path2D, color: Ink, edge?: Ink, weight = 4) => {
    c.fillStyle = color;
    c.fill(p);
    if (edge) {
      c.lineJoin = "round";
      c.strokeStyle = edge;
      c.lineWidth = weight;
      c.stroke(p);
    }
  };
  const path = (d: string, color: Ink, edge?: Ink, weight?: number) => fill(new Path2D(d), color, edge, weight);
  const rect = (x: number, y: number, w: number, h: number, r: number) => {
    const p = new Path2D();
    p.roundRect(x, y, w, h, r);
    return p;
  };
  const tile = (x: number, y: number, w: number, h: number, r: number, color: Ink, edge?: Ink, width?: number) =>
    fill(rect(x, y, w, h, r), color, edge, width);
  const oval = (x: number, y: number, w: number, h: number, a = 0) => {
    const p = new Path2D();
    p.ellipse(x, y, w, h, a, 0, 2 * Math.PI);
    return p;
  };
  const dot = (x: number, y: number, r: number, color: Ink, edge?: Ink) => fill(oval(x, y, r, r), color, edge);
  const gradient = (...colors: string[]) => {
    const g = c.createLinearGradient(68, 27, 390, 472);
    colors.forEach((color, i) => g.addColorStop(i / (colors.length - 1), color));
    return g;
  };
  const tint = gradient(light, white, base, light, deep);
  const metal = gradient("#995b26", "#fff0ae", "#c58b43", "#fff8d8", "#996027", "#f3cb7d", "#8f5323");
  const label = (s: string, x: number, y: number, size: number, color: Ink, font = "sans-serif") => {
    c.font = "900 " + size + "px " + font;
    c.fillStyle = color;
    c.textAlign = "center";
    c.fillText(s, x, y);
  };
  function local(x: number, y: number, turn: number, scale: number, fn: () => void) {
    c.save();
    c.translate(x, y);
    c.rotate(turn);
    c.scale(scale, scale);
    fn();
    c.restore();
  }
  const sparkle = (x: number, y: number, size: number) =>
    local(x, y, 0.13, size, () => path("M0 -43Q5 -5 36 0Q4 5 0 43Q-5 6 -36 0Q-4 -5 0 -43Z", "#ffdc56", white, 6));
  const heart = (x: number, y: number, s: number) =>
    local(x, y, -0.2, s, () => {
      path("M0 31C-66 -12 -21 -55 0 -23C21 -55 66 -12 0 31Z", "#ff608a", white, 6);
      fill(oval(-17, -16, 8, 5, -0.8), "#ffdde8");
    });
  const bloom = (x: number, y: number, s: number) =>
    local(x, y, 0.3, s, () => {
      for (let i = 0; i < 6; i++)
        fill(
          oval(Math.cos((i * Math.PI) / 3) * 21, Math.sin((i * Math.PI) / 3) * 21, 19, 13, (i * Math.PI) / 3),
          white,
        );
      dot(0, 0, 15, "#ffc649");
      dot(-4, -5, 4, "#fff1ae");
    });
  const photo = (x: number, y: number, w: number, h: number, r: number, frame = rect(x, y, w, h, r), inset = 10) => {
    fill(frame, light);
    drawPhoto(
      c,
      image,
      frame,
      { x: x + inset, y: y + inset, w: w - 2 * inset, h: h - 2 * inset },
      crop,
      Math.max(w / W, h / H),
      face,
      transparent,
    );
  };
  if (style === "oak" || style === "gilded") {
    const oak = style === "oak";
    const material = oak ? gradient("#513022", "#b47645", "#603821", "#9b5a31", "#42241a") : metal;
    for (const [inset, color] of [
      [0, "#4c2b1e"],
      [4, material],
      [16, "#5e331e"],
      [19, material],
      [30, "#44241b"],
      [34, "#fef2d1"],
      [38, base],
      [41, "#fffbf0"],
    ] as const)
      tile(52 + inset, 31 + inset, 408 - 2 * inset, 450 - 2 * inset, oak ? 3 : 13, color);
    for (let i = 0; i < 4; i++) {
      const x = i % 2 ? 459 : 53,
        y = i < 2 ? 32 : 480;
      path("M" + x + " " + y + "l" + (i % 2 ? -37 : 37) + " " + (i < 2 ? 37 : -37), "transparent", "#48261a9e", 2);
      if (!oak)
        local(x + (i % 2 ? -20 : 20), y + (i < 2 ? 19 : -19), [0, 1.57, -1.57, 3.14][i], 1, () => {
          path("M-6 -6 Q66 -15 71 3 Q33 0 19 18 Q0 33 3 71 Q-15 66 -6 -6Z", metal, "#85531f", 2);
          dot(6, 6, 10, "#fff3c3", "#a97646");
        });
    }
    tile(109, 90, 294, 332, 1, "#6e4629");
    photo(112, 93, 288, 326, 0);
    return;
  }
  if (style === "insta" || style === "book") {
    const book = style === "book";
    local(256, 256, book ? 0.057 : -0.065, 1, () => {
      c.translate(-256, -256);
      tile(65, 51, 382, 413, 8, book ? "#fff7e7" : "#fffdf7", "#e7ddd0", 2);
      photo(83, 70, 346, 315, 4);
      if (book) {
        path("M367 35H422V166L395 141L367 166Z", deep);
        bloom(392, 402, 1);
        bloom(337, 428, 0.57);
        label("With love", 193, 439, 35, deep, "serif");
      } else {
        local(230, 53, -0.12, 1, () => tile(-91, -22, 182, 44, 4, base + "cc"));
        label("THANK YOU", 237, 439, 35, ink);
        heart(396, 426, 0.69);
      }
    });
    return;
  }
  if (style === "stamp" || style === "ticket") {
    const ticket = style === "ticket";
    tile(57, 36, 398, 440, 8, light, deep, 5);
    if (!ticket) {
      for (let i = 0; i < 12; i++) {
        dot(57, 58 + i * 36, 14, light);
        dot(455, 58 + i * 36, 14, light);
      }
      for (let i = 0; i < 11; i++) {
        dot(76 + i * 36, 36, 14, light);
        dot(76 + i * 36, 476, 14, light);
      }
      photo(84, 63, 344, 334, 4);
      label("K-LIVE  •  POST", 236, 450, 32, deep, "serif");
      local(398, 383, -0.18, 1, () => {
        fill(oval(0, 0, 58, 58), "#ffffff40", ink, 4);
        label("AIR", 0, 7, 21, ink);
        for (let i = 0; i < 3; i++) tile(-74, 12 + i * 8, 148, 3, 1, ink);
      });
    } else {
      tile(57, 36, 398, 75, 7, deep);
      label("K-LIVE    ✦    PASS", 256, 87, 35, white);
      photo(84, 121, 344, 261, 20);
      for (let i = 0; i < 19; i++) tile(72 + i * 20, 394, 12, 3, 1, deep);
      for (let i = 0; i < 34; i++) tile(94 + i * 7, 411, 1 + (i % 5), 42, 0, ink);
      heart(395, 434, 0.88);
    }
    return;
  }
  if (style === "arch") {
    const arch = new Path2D("M70 460V228A186 186 0 0 1 442 228V460Z");
    fill(arch, tint, metal, 19);
    const window = new Path2D("M88 439V228A168 168 0 0 1 424 228V439Z");
    drawPhoto(
      c,
      image,
      window,
      { x: 118, y: 145, w: 276, h: 280 },
      crop,
      Math.max(336 / W, 380 / H),
      face,
      transparent,
    );
    tile(44, 439, 424, 30, 13, metal);
    bloom(79, 403, 1);
    bloom(129, 442, 0.53);
    sparkle(378, 92, 0.58);
    return;
  }
  if (style === "film" || style === "acrylic") {
    const film = style === "film";
    tile(49, 35, 414, 442, film ? 8 : 38, film ? "#11182b" : tint, film ? ink : white, 5);
    if (film) {
      for (let i = 0; i < 11; i++) for (const x of [62, 426]) tile(x, 53 + i * 39, 24, 21, 4, "#fbf5e5");
      photo(99, 66, 314, 370, 5);
      label("K–LIVE   ▶   24", 256, 464, 18, base, "monospace");
    } else {
      photo(85, 71, 342, 370, 25);
      for (const x of [71, 441]) for (const y of [59, 453]) dot(x, y, 9, white, deep);
      path("M57 235V70Q57 42 82 42H239Z", "#ffffff35");
      sparkle(426, 122, 0.85);
    }
    return;
  }
  // 다양한 외곽의 종이 씰. 인물 투명도에 따라 흰색 칼선이 머리와 어깨를 그대로 따라간다.
  const body =
    style === "ears" || style === "pet"
      ? { x: 89, y: 132, w: 334, h: 309 }
      : style === "angel"
        ? { x: 113, y: 98, w: 286, h: 322 }
        : { x: 77, y: 71, w: 358, h: 346 };
  if (style === "cut") {
    body.x = 53;
    body.y = 52;
    body.w = 406;
    body.h = 405;
  }
  if (style === "pop" || style === "starlight") {
    const p = new Path2D(),
      n = style === "pop" ? 15 : 7;
    for (let i = 0; i < n * 2; i++) {
      const a = (i * Math.PI) / n - Math.PI / 2;
      const radius = i % 2 ? 166 : 223;
      p.lineTo(256 + Math.cos(a) * radius, 252 + Math.sin(a) * radius);
    }
    p.closePath();
    fill(p, base, ink, 7);
    c.save();
    c.clip(p);
    for (let x = 38; x < 480; x += 20) for (let y = 44; y < 470; y += 20) dot(x, y, 4, light);
    c.restore();
  }
  if (style === "ears" || style === "pet") {
    for (const i of [-1, 1])
      local(256 + i * 107, 162, i * 0.35, 1, () => {
        if (style === "ears") {
          fill(oval(0, -46, 46, 89), white, deep, 5);
          fill(oval(0, -48, 25, 62), base);
        } else {
          path("M-68 28Q-25 -122 2 -120Q26 -120 66 20Z", light, deep, 7);
          path("M-36 -12L0 -84L35 -12Z", base);
        }
      });
  }
  if (style === "angel") {
    for (const i of [-1, 1])
      local(256 + i * 111, 267, i * -0.18, i, () => {
        if (i < 0) c.scale(1, -1);
        path("M-22 15Q84 -158 105 -94Q114 -62 74 -34Q126 -30 81 12Q116 36 40 53L-20 49Z", white, base, 6);
      });
    fill(oval(256, 63, 92, 23, -0.16), "transparent", "#ffbf30", 14);
  }
  if (style === "comic") {
    path(
      "M78 351Q6 337 46 214Q5 76 168 88C240 -6 386 45 385 94Q511 105 458 266Q505 414 311 419L358 469L193 418Q90 421 78 351Z",
      light,
      deep,
      8,
    );
  }
  if (style === "teddy")
    for (const i of [-1, 1]) {
      dot(256 + i * 144, 118, 70, "#d38a55", "#743d29");
      dot(256 + i * 144, 118, 40, "#ffdaac");
    }
  if (style === "planet") {
    fill(oval(256, 253, 192, 194), gradient("#221c62", deep, base));
    fill(oval(256, 279, 235, 79, -0.38), "transparent", "#ffde86", 14);
  }
  if (style === "tabs") {
    tile(66, 69, 375, 371, 40, light);
    for (const x of [133, 216, 298, 382]) tile(x, 40, 19, 72, 9, deep, white);
  }
  if (style === "parcel") tile(71, 208, 370, 208, 28, base, deep);
  const { x, y, w, h } = body;
  const floor = style === "parcel" ? 302 : style === "planet" ? 276 : style === "cut" ? 400 : 343;
  const safe = { x: x + 39, y: y + 28, w: w - 78, h: Math.min(h - 56, floor - y - 28) };
  if (transparent) {
    // 어깨 윤곽에 테두리가 들어갈 공간을 남긴다.
    const frame = rect(
      42,
      style === "ears" || style === "pet" ? 102 : 38,
      428,
      style === "ears" || style === "pet" ? 340 : 416,
      77,
    );
    drawPhoto(c, image, frame, safe, crop, Math.max(w / W, h / H), face, true, true);
  } else {
    const frame = rect(x, y, w, h, Math.min(w, h) * 0.31);
    fill(frame, white, white, 16);
    drawPhoto(c, image, frame, safe, crop, Math.max(w / W, h / H), face);
  }
  if (style === "cut") {
    sparkle(421, 114, 0.83);
    heart(105, 407, 0.84);
  }
  if (style === "planet") {
    sparkle(412, 126, 0.8);
    sparkle(83, 327, 0.58);
    path("M44 359Q123 414 473 282Q191 425 44 359Z", "#ffda75", white);
  }
  if (style === "pop" || style === "comic" || style === "starlight") {
    local(256, 406, -0.065, 1, () => {
      tile(-150, -39, 300, 78, 39, style === "comic" ? deep : ink, white, 8);
      label(style === "comic" ? "감사해요!" : style === "pop" ? "WOW!" : "BEST!", 0, 20, 54, white);
    });
    sparkle(89, 102, 0.84);
    heart(421, 354, 0.83);
  }
  if (style === "ears" || style === "pet" || style === "teddy") {
    for (const i of [-1, 1])
      local(256 + i * 128, 410, i * 0.22, 0.94, () => {
        fill(oval(0, 0, 60, 49), style === "teddy" ? "#ebaa76" : white, style === "teddy" ? "#7e462b" : deep, 5);
        fill(oval(0, 10, 25, 18), "#ff92aa");
        for (const j of [-1, 0, 1]) dot(j * 23, -17 + Math.abs(j) * 5, 8, "#ff92aa");
      });
    if (style === "pet")
      for (const i of [-1, 1]) for (const y of [286, 310, 334]) tile(i === -1 ? 34 : 412, y, 66, 8, 4, ink, white, 2);
    else heart(256, 423, 1.12);
  }
  if (style === "angel") {
    bloom(117, 391, 0.75);
    bloom(389, 394, 0.94);
  }
  if (style === "tabs") {
    bloom(71, 380, 0.93);
    local(377, 399, -0.22, 1, () => {
      tile(-84, -30, 168, 60, 8, deep);
      label("LOVE", 0, 14, 38, white);
    });
  }
  if (style === "parcel") {
    tile(63, 350, 386, 107, 16, base, deep);
    tile(49, 333, 414, 47, 12, deep);
    tile(221, 334, 68, 123, 0, light);
    for (const i of [-1, 1]) fill(oval(256 + i * 45, 344, 52, 25, i * -0.4), light, deep, 5);
    heart(256, 351, 0.8);
  }
}
