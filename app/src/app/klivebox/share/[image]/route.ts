import { renderAsync } from "@resvg/resvg-js";
import { shareArtwork, shareTemplates, type ShareTemplate } from "@/lib/klivebox/brandShare";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

export async function GET(_request: Request, { params }: { params: { image: string } }) {
  const name = (Object.keys(shareTemplates) as ShareTemplate[]).find(k => params.image === k + ".png");
  if (!name) return new Response(null, { status: 404 });
  const artwork = await shareArtwork(name);
  const svg = `<svg xmlns="http://www.w3.org/2000/svg" xmlns:xlink="http://www.w3.org/1999/xlink" width="1200" height="630">${artwork}</svg>`;
  const image = await renderAsync(svg, { font: { loadSystemFonts: false } });
  return new Response(new Uint8Array(image.asPng()), {
    headers: { "Content-Type": "image/png", "Cache-Control": "public, max-age=60, s-maxage=300" },
  });
}
