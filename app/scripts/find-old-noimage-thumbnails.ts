/**
 * 예전 "여백 없는 노이미지 스티커" 그림이 상품 사진으로 저장된 상품을 찾는다.
 *
 * 왜 필요한가: 상품 사진이 없으면 화면은 표준 스티커(NoImagePlaceholder)를 그린다.
 * 그런데 일부 상품은 예전 스티커 그림 파일 자체가 "상품 사진"으로 업로드돼 있어서
 * 칸을 꽉 채운 큰 스티커로 보인다. 이 스크립트는 그런 상품을 그림 비교로 찾아낸다.
 *
 * 사용법 (app 폴더 = package.json 있는 곳에서):
 *   1) 확인만 (읽기 전용, DB 변경 없음)
 *        npx tsx scripts/find-old-noimage-thumbnails.ts
 *   2) 정리 실행 (찾은 상품의 사진만 비움 → 화면에 표준 스티커가 나온다)
 *        npx tsx scripts/find-old-noimage-thumbnails.ts --apply
 *      실행 전 바뀌는 내용을 tmp/noimage-cleanup-backup-<시각>.json 으로 저장한다(되돌리기용).
 *
 * 비교 방법: 그림을 16x16 흑백으로 줄여 밝기 패턴(256칸)을 비교한다.
 *   기준 그림 = public/no-image.png 의 스티커 부분(여백 없는 예전 모양) + 여백 포함 현재 모양.
 *   PNG 만 비교한다(예전 스티커 파일은 PNG). JPG·WEBP 등 실제 상품 사진은 건너뛴다.
 */
import fs from "fs";
import path from "path";
// pngjs 는 qrcode 패키지와 함께 설치돼 있다(타입 선언 파일은 없음).
// eslint-disable-next-line @typescript-eslint/ban-ts-comment
// @ts-ignore
import { PNG } from "pngjs";
import { prisma } from "@/lib/prisma";

const APPLY = process.argv.includes("--apply");
const THRESHOLD = 28; // 256칸 중 다른 칸 수가 이 값 이하이면 같은 그림으로 본다
const SITE = process.env.NEXT_PUBLIC_SITE_URL || process.env.NEXTAUTH_URL || "https://sellerbricks.co.kr";

type Gray = { w: number; h: number; px: Float32Array };

// 투명 부분은 흰색 위에 겹친 것으로 계산한다 (화면에서도 밝은 칸 위에 보이므로)
function toGray(png: PNG): Gray {
  const { width: w, height: h, data } = png;
  const px = new Float32Array(w * h);
  for (let i = 0; i < w * h; i++) {
    const a = data[i * 4 + 3] / 255;
    const l = 0.299 * data[i * 4] + 0.587 * data[i * 4 + 1] + 0.114 * data[i * 4 + 2];
    px[i] = l * a + 255 * (1 - a);
  }
  return { w, h, px };
}

function crop(g: Gray, x0: number, y0: number, x1: number, y1: number): Gray {
  const w = x1 - x0, h = y1 - y0, px = new Float32Array(w * h);
  for (let y = 0; y < h; y++) for (let x = 0; x < w; x++) px[y * w + x] = g.px[(y + y0) * g.w + (x + x0)];
  return { w, h, px };
}

// 16x16 평균 밝기 해시
function aHash(g: Gray): Uint8Array {
  const N = 16, cells = new Float32Array(N * N), cnt = new Float32Array(N * N);
  for (let y = 0; y < g.h; y++) {
    const cy = Math.min(N - 1, Math.floor((y * N) / g.h));
    for (let x = 0; x < g.w; x++) {
      const cx = Math.min(N - 1, Math.floor((x * N) / g.w));
      cells[cy * N + cx] += g.px[y * g.w + x];
      cnt[cy * N + cx]++;
    }
  }
  let mean = 0;
  for (let i = 0; i < N * N; i++) { cells[i] /= cnt[i] || 1; mean += cells[i]; }
  mean /= N * N;
  const bits = new Uint8Array(N * N);
  for (let i = 0; i < N * N; i++) bits[i] = cells[i] > mean ? 1 : 0;
  return bits;
}

const dist = (a: Uint8Array, b: Uint8Array) => a.reduce((s, v, i) => s + (v !== b[i] ? 1 : 0), 0);

// 그림에서 투명하지 않은 부분의 경계
function alphaBox(png: PNG) {
  let x0 = png.width, y0 = png.height, x1 = 0, y1 = 0;
  for (let y = 0; y < png.height; y++) for (let x = 0; x < png.width; x++) {
    if (png.data[(y * png.width + x) * 4 + 3] > 10) {
      if (x < x0) x0 = x; if (y < y0) y0 = y; if (x > x1) x1 = x; if (y > y1) y1 = y;
    }
  }
  return { x0, y0, x1: x1 + 1, y1: y1 + 1 };
}

function absUrl(u: string) {
  const s = u.trim();
  if (/^https?:\/\//i.test(s)) return s;
  return SITE.replace(/\/$/, "") + (s.startsWith("/") ? s : "/" + s);
}

async function fetchPng(url: string): Promise<PNG | null> {
  const ctrl = new AbortController();
  const timer = setTimeout(() => ctrl.abort(), 10000);
  try {
    const res = await fetch(absUrl(url), { signal: ctrl.signal });
    if (!res.ok) return null;
    const buf = Buffer.from(await res.arrayBuffer());
    if (buf.length > 8 * 1024 * 1024) return null;
    if (!(buf[0] === 0x89 && buf[1] === 0x50 && buf[2] === 0x4e && buf[3] === 0x47)) return null; // PNG 아님
    return PNG.sync.read(buf);
  } catch {
    return null;
  } finally {
    clearTimeout(timer);
  }
}

async function main() {
  const refPng = PNG.sync.read(fs.readFileSync(path.join(process.cwd(), "public", "no-image.png")));
  const box = alphaBox(refPng);
  const refGray = toGray(refPng);
  const refs = [aHash(crop(refGray, box.x0, box.y0, box.x1, box.y1)), aHash(refGray)];

  const products = await prisma.product.findMany({
    where: { OR: [{ thumbnail: { not: null } }, { images: { some: {} } }] },
    select: { id: true, name: true, thumbnail: true, images: { select: { id: true, url: true } } },
  });

  // 같은 주소는 한 번만 내려받는다
  const urls = new Set<string>();
  for (const p of products) {
    if (p.thumbnail?.trim()) urls.add(p.thumbnail.trim());
    for (const im of p.images) if (im.url?.trim()) urls.add(im.url.trim());
  }
  console.log(`상품 ${products.length}개, 확인할 그림 주소 ${urls.size}개`);

  const matched = new Map<string, number>(); // url → 거리
  let checked = 0, pngCount = 0;
  const list = [...urls];
  const CONC = 6;
  for (let i = 0; i < list.length; i += CONC) {
    await Promise.all(list.slice(i, i + CONC).map(async (u) => {
      // 표준 스티커 주소(/no-image.png)는 화면 코드가 이미 표준 스티커로 그리므로 대상 아님
      if (/(^|\/)no-image\.(png|svg)(\?|#|$)/i.test(u)) return;
      const png = await fetchPng(u);
      checked++;
      if (!png) return;
      pngCount++;
      const h = aHash(toGray(png));
      const d = Math.min(...refs.map((r) => dist(r, h)));
      if (d <= THRESHOLD) matched.set(u, d);
    }));
    process.stdout.write(`\r확인 중... ${Math.min(i + CONC, list.length)}/${list.length}`);
  }
  console.log(`\nPNG ${pngCount}개 비교 완료`);

  const hits = products
    .map((p) => ({
      id: p.id,
      name: p.name,
      thumbnail: p.thumbnail && matched.has(p.thumbnail.trim()) ? p.thumbnail : null,
      images: p.images.filter((im) => matched.has(im.url.trim())),
    }))
    .filter((p) => p.thumbnail || p.images.length);

  if (hits.length === 0) {
    console.log("예전 스티커 그림을 상품 사진으로 쓰는 상품이 없습니다.");
    return;
  }

  console.log(`\n예전 스티커 그림을 상품 사진으로 쓰는 상품 ${hits.length}개:`);
  for (const h of hits) {
    const d = h.thumbnail ? matched.get(h.thumbnail.trim()) : matched.get(h.images[0].url.trim());
    console.log(` - ${h.name} (id=${h.id}) 대표사진:${h.thumbnail ? "예" : "아니오"} 추가사진:${h.images.length}장 [차이 ${d}/256]`);
  }

  if (!APPLY) {
    console.log("\n※ 확인만 했습니다. DB 는 바뀌지 않았습니다.");
    console.log("   목록이 맞으면 같은 명령 끝에 --apply 를 붙여 실행하세요.");
    return;
  }

  const stamp = new Date().toISOString().replace(/[:.]/g, "-");
  const backupDir = path.join(process.cwd(), "tmp");
  fs.mkdirSync(backupDir, { recursive: true });
  const backupFile = path.join(backupDir, `noimage-cleanup-backup-${stamp}.json`);
  fs.writeFileSync(backupFile, JSON.stringify(hits, null, 2), "utf-8");
  console.log(`\n되돌리기용 백업 저장: ${backupFile}`);

  for (const h of hits) {
    await prisma.$transaction(async (tx) => {
      if (h.thumbnail) await tx.product.update({ where: { id: h.id }, data: { thumbnail: null } });
      if (h.images.length) await tx.productImage.deleteMany({ where: { id: { in: h.images.map((im) => im.id) } } });
    });
  }
  console.log(`정리 완료: ${hits.length}개 상품의 예전 스티커 사진을 비웠습니다. 이제 화면에 표준 스티커가 보입니다.`);
}

main()
  .catch((e) => { console.error(e); process.exitCode = 1; })
  .finally(() => prisma.$disconnect());
