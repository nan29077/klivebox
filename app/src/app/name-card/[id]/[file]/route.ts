import { prisma } from "@/lib/prisma";
import { renderNameCard } from "@/lib/live/nameCard";

export const dynamic = "force-dynamic";

// 상품명·가격 카드 그림(2026-12-24 AI 비서) — GET /name-card/<상품ID>/<판>.png
//  · 말로 등록한 상품만 그린다. 이름·가격이 바뀌면 상품의 thumbnail 주소(<판>)가 바뀌므로 오래 캐시해도 된다.
//  · 같은 그림을 시청자마다 다시 그리지 않도록 서버 메모리에 최근 200장을 둔다(pm2 프로세스 1개 기준).
const CACHE_MAX = 200;
// 상품 소개 직후 동시에 들어오는 요청도 한 번만 조회하고 그린다.
const cache = new Map<string, Promise<Uint8Array | null>>();

const png = (bytes: Uint8Array, cacheControl: string) =>
  new Response(bytes as unknown as BodyInit, { headers: { "Content-Type": "image/png", "Cache-Control": cacheControl } });
const noImage = (request: Request) => Response.redirect(new URL("/no-image.png", request.url), 302);

async function draw(id: string) {
  try {
    const product = await prisma.product.findFirst({
      where: { id, isVoiceRegistered: true },
      select: { name: true, basePrice: true, nameCardDesign: true, registrarSeller: { select: { shopName: true } } },
    });
    if (!product) return null;
    return await renderNameCard({
      name: product.name,
      price: Number(product.basePrice),
      shop: product.registrarSeller?.shopName?.trim() || "K 라이브 박스",
      design: product.nameCardDesign,
    });
  } catch (error) {
    console.error("[name-card] 그림 생성 실패", { id, message: (error as Error)?.message });
    return null;
  }
}

export async function GET(request: Request, { params }: { params: Promise<{ id: string; file: string }> }) {
  const { id, file } = await params;
  if (!/^[A-Za-z0-9_-]{6,64}$/.test(id) || !/^[a-z0-9]{1,16}\.png$/.test(file)) return noImage(request);
  const key = `${id}/${file}`;
  let pending = cache.get(key);
  if (!pending) {
    if (cache.size >= CACHE_MAX) cache.delete(cache.keys().next().value as string);
    pending = draw(id);
    cache.set(key, pending);
  }
  const bytes = await pending;
  if (bytes) return png(bytes, "public, max-age=31536000, immutable");
  if (cache.get(key) === pending) cache.delete(key);
  return noImage(request);
}
