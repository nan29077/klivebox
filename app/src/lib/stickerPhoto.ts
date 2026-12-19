import type { PhotoBox } from "./stickerLayout";
import { FaceDetector, FilesetResolver, ImageSegmenter } from "@mediapipe/tasks-vision";

function raster(width: number, height: number) {
  const canvas = document.createElement("canvas");
  canvas.width = width;
  canvas.height = height;
  return canvas;
}

const directory = "/hq/sticker-models/";
export async function inspectPhoto(photo: HTMLImageElement, transparent: boolean, cancelled: () => boolean) {
  const result: { face?: PhotoBox; subject?: HTMLCanvasElement } = {};
  let detected = 0;
  const n = Math.min(1, 1152 / Math.max(photo.naturalWidth, photo.naturalHeight));
  const width = Math.max(1, Math.round(photo.naturalWidth * n)),
    height = Math.max(1, Math.round(photo.naturalHeight * n));
  const image = raster(width, height),
    ctx = image.getContext("2d")!;
  ctx.drawImage(photo, 0, 0, width, height);
  const files = await FilesetResolver.forVisionTasks("/api/klive/vision");
  if (cancelled()) return result;
  try {
    const detector = await FaceDetector.createFromOptions(files, {
      baseOptions: { modelAssetPath: directory + "face.tflite" },
      runningMode: "IMAGE",
      minDetectionConfidence: 0.48,
    });
    try {
      if (cancelled()) return result;
      const boxes = detector.detect(image).detections.flatMap((d) => (d.boundingBox ? [d.boundingBox] : []));
      detected = boxes.length;
      if (boxes.length) {
        // 여러 명이면 머리 위, 귀, 턱을 포함한 모든 얼굴의 합집합을 맞춘다.
        const x = Math.max(0, Math.min(...boxes.map((b) => b.originX - 0.18 * b.width)));
        const y = Math.max(0, Math.min(...boxes.map((b) => b.originY - 0.44 * b.height)));
        const right = Math.min(width, Math.max(...boxes.map((b) => b.originX + 1.18 * b.width)));
        const bottom = Math.min(height, Math.max(...boxes.map((b) => b.originY + 1.22 * b.height)));
        if (right > x && bottom > y)
          result.face = {
            x: x / width,
            y: y / height,
            w: (right - x) / width,
            h: (bottom - y) / height,
          };
      }
    } finally {
      detector.close();
    }
  } catch {
    /* 카메라 없이 사진 전체 맞춤으로 계속 편집한다. */
  }
  // 단체 사진과 얼굴 미검출 사진은 사람을 실수로 지우지 않도록 원본을 유지한다.
  if (cancelled() || transparent || detected !== 1 || !result.face) return result;
  try {
    const classifier = await ImageSegmenter.createFromOptions(files, {
      baseOptions: { modelAssetPath: directory + "portrait.tflite" },
      runningMode: "IMAGE",
      outputConfidenceMasks: true,
      outputCategoryMask: false,
    });
    try {
      if (cancelled()) return result;
      const output = classifier.segment(image);
      try {
        const mask = output.confidenceMasks?.[0];
        if (!mask) return result;
        const alpha = mask.getAsFloat32Array();
        const stencil = raster(mask.width, mask.height);
        const brush = stencil.getContext("2d")!;
        const pixels = brush.createImageData(mask.width, mask.height);
        let area = 0;
        for (let i = 0; i < alpha.length; i++) {
          const a = Math.min(1, Math.max(0, (alpha[i] - 0.24) / 0.49));
          const opacity = a * a * (3 - 2 * a);
          pixels.data[i * 4 + 3] = 255 * opacity;
          area += opacity;
        }
        if (area < alpha.length * 0.035 || area > alpha.length * 0.985) return result;
        // 얼굴 중심에서 이어지지 않는 배경 조각이 칼선 밖에 흰 점으로 남지 않게 한다.
        const b = result.face;
        const cx = Math.floor((b.x + b.w / 2) * mask.width),
          cy = Math.floor((b.y + b.h * 0.58) * mask.height);
        const seed = cy * mask.width + cx;
        if (alpha[seed] < 0.65) return result;
        const connected = new Uint8Array(alpha.length),
          queue = new Int32Array(alpha.length);
        let tail = 0;
        function visit(i: number) {
          if (i < 0 || i >= alpha.length || connected[i] || alpha[i] < 0.32) return;
          connected[i] = 1;
          queue[tail++] = i;
        }
        visit(seed);
        for (let k = 0; k < tail; k++) {
          const index = queue[k],
            x = index % mask.width;
          if (x > 0) visit(index - 1);
          if (x < mask.width - 1) visit(index + 1);
          visit(index - mask.width);
          visit(index + mask.width);
        }
        if (tail < area * 0.42) return result;
        for (let i = 0; i < alpha.length; i++) if (!connected[i]) pixels.data[i * 4 + 3] = 0;
        brush.putImageData(pixels, 0, 0);
        ctx.globalCompositeOperation = "destination-in";
        ctx.drawImage(stencil, 0, 0, width, height);
        result.subject = image;
      } finally {
        output.close();
      }
    } finally {
      classifier.close();
    }
  } catch {
    /* 인물을 분리할 수 없으면 원본 사진을 유지한다. */
  }
  return result;
}
