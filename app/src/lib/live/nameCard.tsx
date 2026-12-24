import "server-only";
import { ImageResponse } from "next/og";
import { readFile } from "node:fs/promises";
import { join } from "node:path";
import { NAME_CARD_SIZE, cardText, formatWon, nameCardFontSize, nameCardLines } from "./nameCardShared";
import { findNameCardDesign } from "./nameCardDesigns";

// 상품명·가격 카드를 PNG 로 그린다(방송 공유 그림과 같은 방식 — lib/live/shareImage.tsx).
let font: Buffer | undefined;

export async function renderNameCard(input: { name: string; price: number; shop: string; design: number | null }): Promise<Uint8Array> {
  font ??= await readFile(join(process.cwd(), "public", "live-share", "Pretendard-ExtraBold.woff"));
  const lines = nameCardLines(input.name);
  const design = findNameCardDesign(input.design);
  const image = new ImageResponse(
    <div style={{ display: "flex", width: NAME_CARD_SIZE, height: NAME_CARD_SIZE, fontFamily: "Pretendard", fontWeight: 800 }}>
      {design.render({ lines, fontSize: nameCardFontSize(lines), price: formatWon(input.price), shop: cardText(input.shop).slice(0, 16) })}
    </div>,
    { width: NAME_CARD_SIZE, height: NAME_CARD_SIZE, fonts: [{ name: "Pretendard", data: font, weight: 800, style: "normal" }] },
  );
  // ImageResponse 는 스트림으로 그리므로 끝까지 받아야 오류를 알 수 있다.
  return new Uint8Array(await image.arrayBuffer());
}
