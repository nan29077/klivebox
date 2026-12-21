import { roomFetch } from "@/lib/live/roomClient";
import type { Clip } from "@/lib/klive/model";

type Decoder = {
  tracks: { ready: Promise<void>; selectedTrack?: { frameCount: number } };
  decode: (options: { frameIndex: number }) => Promise<{ image: VideoFrame }>;
  close: () => void;
};
type DecoderConstructor = new (options: {
  type: string;
  data: ArrayBuffer;
  preferAnimation: boolean;
}) => Decoder;
const limit = 6 * 1024 * 1024;
async function upload(file: File): Promise<string> {
  const form = new FormData();
  form.append("file", file);
  const r = await roomFetch("/api/upload?use=klive", {
    method: "POST",
    body: form,
  });
  const body = await r.json();
  if (!r.ok) throw new Error(body.error);
  return body.urls[0];
}
function canvas(w: number, h: number) {
  const el = document.createElement("canvas");
  el.width = w;
  el.height = h;
  const ctx = el.getContext("2d");
  if (!ctx) throw new Error("이미지 작업 공간이 부족해요.");
  return ctx;
}
function encode(ctx: CanvasRenderingContext2D) {
  return new Promise<File>((resolve, reject) =>
    ctx.canvas.toBlob(
      (blob) => {
        if (!blob || blob.size > limit)
          return reject(new Error("이미지를 조금 더 작게 만들어 주세요."));
        resolve(new File([blob], "klive.png", { type: blob.type }));
      },
      // 인접한 프레임 경계에서 색 번짐이 생기지 않도록 무손실로 저장한다.
      "image/png",
    ),
  );
}
// PC에서 한 번만 합성한다. 구버전과 보관함에서는 첫 장만 읽는다.
export async function prepareMedia(
  file: File,
): Promise<{ src: string; clip?: Clip }> {
  if (!file.size || file.size > limit)
    throw new Error("6MB 이하 이미지를 선택해 주세요.");
  const header = new Uint8Array(await file.slice(0, 32).arrayBuffer());
  const magic = String.fromCharCode(...header);
  const gif = /^GIF8[79]a/.test(magic);
  const webp =
    magic.startsWith("RIFF") &&
    magic.slice(8, 16) === "WEBPVP8X" &&
    header[20] & 2;
  if (!gif && !webp) return { src: await upload(file) };
  const ImageDecoder = (
    window as Window & { ImageDecoder?: DecoderConstructor }
  ).ImageDecoder;
  if (!ImageDecoder)
    throw new Error(
      "움직이는 이미지는 최신 Chrome 또는 Edge의 보안 연결에서 열어 주세요.",
    );
  const size = (i: number) =>
    header[i] + header[i + 1] * 256 + (gif ? 0 : 1 + header[i + 2] * 65536);
  const w = size(gif ? 6 : 24),
    h = size(gif ? 8 : 27);
  if (!(w * h >= 1 && w * h <= 4000000))
    throw new Error("움직이는 이미지는 한 장당 400만 화소까지 가능해요.");
  const decoder = new ImageDecoder({
    type: gif ? "image/gif" : "image/webp",
    data: await file.arrayBuffer(),
    preferAnimation: true,
  });
  try {
    await decoder.tracks.ready;
    const n = decoder.tracks.selectedTrack?.frameCount ?? 0;
    if (!n || n > 90 || n * w * h > 64000000)
      throw new Error(
        "90장, 전체 6,400만 화소 이내로 길이나 해상도를 줄여 주세요.",
      );
    const cols = Math.min(n, Math.max(1, Math.round(Math.sqrt((n * h) / w))));
    const rows = Math.ceil(n / cols);
    const scale = Math.min(1, 1200 / (cols * w), 1200 / (rows * h));
    const width = Math.max(1, Math.floor(w * scale)),
      height = Math.max(1, Math.floor(h * scale));
    const atlas = canvas(width * cols, height * rows);
    const poster = canvas(width, height);
    const delays: number[] = [];
    for (let i = 0; i < n; i++) {
      const { image } = await decoder.decode({ frameIndex: i });
      try {
        if (image.displayWidth !== w || image.displayHeight !== h)
          throw new Error("이미지 프레임 크기가 올바르지 않아요.");
        atlas.drawImage(
          image,
          (i % cols) * width,
          Math.floor(i / cols) * height,
          width,
          height,
        );
        if (!i) poster.drawImage(image, 0, 0, width, height);
        delays.push(
          Math.min(
            60000,
            Math.max(40, Math.round((image.duration || 100000) / 1000)),
          ),
        );
      } finally {
        image.close();
      }
    }
    const src = await upload(await encode(poster));
    if (n === 1) return { src };
    const sheet = await upload(await encode(atlas));
    return { src, clip: { src, sheet, cols, delays } };
  } catch (err) {
    if (err instanceof DOMException)
      throw new Error(
        "파일을 해석할 수 없어요. 정상적인 GIF 또는 WebP를 선택해 주세요.",
      );
    throw err;
  } finally {
    decoder.close();
  }
}
