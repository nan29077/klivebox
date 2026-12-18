import { readFile } from "node:fs/promises";
import { join } from "node:path";
import { Resvg } from "@resvg/resvg-js";
import { brandAssets, type BrandTone } from "@/lib/klivebox/brand";
import { brandPalettes, tintBrand } from "@/lib/klivebox/brandPalette";

export const runtime = "nodejs";

// 주소에 포함된 검증된 콘셉트만 이용한다. 각 이미지 요청에서 설정 DB를 다시 읽지 않는다.
export async function GET(_request: Request, { params }: { params: { tone: string; asset: string } }) {
  const palette = brandPalettes.get(params.tone as BrandTone);
  const asset = brandAssets.find(name => name === params.asset);
  if (!palette || !asset) return new Response(null, { status: 404 });

  const dark = asset === "logo-dark.svg" || asset === "mark-dark.svg" || asset === "media-artwork-512.png";
  const base = asset.startsWith("logo-") ? "logo-light.svg" : "mark.svg";
  const original = await readFile(join(process.cwd(), "public/klivebox", base), "utf8");
  const svg = tintBrand(original, palette, dark);
  const headers = {
    "Cache-Control": "public, max-age=86400, s-maxage=604800",
    "X-Content-Type-Options": "nosniff",
    "Content-Type": "image/svg+xml",
  };
  if (asset.startsWith("logo-") || asset.startsWith("mark")) return new Response(svg, { headers });

  // 탭 배경색과 무관하게 작은 재생 심벌의 실루엣과 중앙의 빈 공간을 살린다.
  const favicon = asset === "favicon.svg";
  const pad = favicon ? 3 : 8;
  const size = 48 + 2 * pad;
  const radius = asset === "apple-touch-icon.png" || dark ? 0 : 11;
  const tile = `<svg xmlns="http://www.w3.org/2000/svg" width="${size}" height="${size}" viewBox="0 0 ${size} ${size}">
    <rect width="${size}" height="${size}" rx="${radius}" fill="${dark ? "#161828" : "#fff"}"/>
    <g transform="translate(${pad} ${pad})">${svg}</g></svg>`;
  if (favicon) return new Response(tile, { headers });

  const width = asset === "apple-touch-icon.png" ? 180 : asset === "icon-192.png" ? 192 : 512;
  const png = new Resvg(tile, { fitTo: { mode: "width", value: width } }).render().asPng();
  return new Response(new Uint8Array(png), { headers: { ...headers, "Content-Type": "image/png" } });
}
