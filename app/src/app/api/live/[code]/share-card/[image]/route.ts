import { readFile } from "node:fs/promises";
import path from "node:path";
import { renderAsync } from "@resvg/resvg-js";
import { prisma } from "@/lib/prisma";
import { LIVE_SHARE_CARDS, sloganLayout } from "@/lib/live/share";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

// 쿼리 문자열로 임의 문구를 받지 않고 방송에 저장된 공개 슬로건만 그린다.
export async function GET(_request: Request, { params }: { params: { code: string; image: string } }) {
  const kind = params.image === "channel.png" ? "channel" : params.image === "watch.png" ? "watch" : null;
  if (!kind) return new Response(null, { status: 404 });
  const live = await prisma.liveStream.findUnique({
    where: { shareCode: params.code },
    select: { shareSlogan: true },
  });
  if (!live?.shareSlogan) return new Response(null, { status: 404 });

  const card = LIVE_SHARE_CARDS[kind];
  const base = await readFile(path.join(process.cwd(), "public", card.image), "base64");
  const { lines, fontSize } = sloganLayout(live.shareSlogan);
  const text = lines.map((line, index) => {
    const y = 315 + fontSize * (0.35 + (index - (lines.length - 1) / 2) * 1.32);
    const color = index === lines.length - 1 ? card.accent : card.ink;
    const safe = line.replaceAll("&", "&amp;").replaceAll("<", "&lt;").replaceAll(">", "&gt;");
    return `<text x="50" y="${y}" font-family="NanumGothicExtraBold, Noto Emoji" fill="${color}" font-size="${fontSize}" letter-spacing="${-0.04 * fontSize}">${safe}</text>`;
  }).join("");

  // 두 기본 카드에서 로고·삽화·하단 안내를 유지하고 가운데 슬로건 영역만 덮는다.
  const svg = `<svg xmlns="http://www.w3.org/2000/svg" xmlns:xlink="http://www.w3.org/1999/xlink" width="1200" height="630">
    <image width="1200" height="630" xlink:href="data:image/jpeg;base64,${base}"/>
    <rect x="0" y="170" width="480" height="290" fill="${card.background}"/>
    ${text}
  </svg>`;
  const image = await renderAsync(svg, {
    font: {
      loadSystemFonts: false, defaultFontFamily: "NanumGothicExtraBold",
      fontFiles: ["NanumGothic-ExtraBold.ttf", "NotoEmoji.ttf"].map(file => path.join(process.cwd(), "assets/live-share", file)),
    },
  });
  return new Response(new Uint8Array(image.asPng()), {
    headers: { "Content-Type": "image/png", "Cache-Control": "public, max-age=3600, s-maxage=86400" },
  });
}
