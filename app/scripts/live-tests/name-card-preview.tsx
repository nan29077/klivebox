// @ts-nocheck — 개발용 미리보기 스크립트(빌드 타입 검사 제외).
// 상품명·가격 카드 디자인을 PNG 로 저장하고 index.html 한 장에 모은다(DB·서버 필요 없음). 디자인을 바꾼 뒤 눈으로 확인할 때 쓴다.
// 실행(app 폴더): npx tsx --tsconfig tsconfig.json scripts/live-tests/name-card-preview.tsx <저장할 폴더>
import { mkdirSync, writeFileSync } from "node:fs";
import { join, resolve } from "node:path";

const Module = require("node:module");
require("../klivebox-og-windows.cjs");
const load = Module._load;
Module._load = function (request: string, ...rest: unknown[]) { return request === "server-only" ? {} : load.call(this, request, ...rest); };
globalThis.React = require("react");

const { renderNameCard } = require("@/lib/live/nameCard");
const { NAME_CARD_DESIGNS } = require("@/lib/live/nameCardDesigns");

const SAMPLES = [
  ["short", "꽃무늬 원피스", 29000],
  ["long", "국내산 햇사과 5kg 가정용 못난이 특가 한정 수량", 1234567],
  ["edge", "A", 100],
];

async function main() {
  const out = resolve(process.argv[2] || ".klivebox/name-cards");
  mkdirSync(out, { recursive: true });
  let html = '<meta charset="utf-8"><style>body{margin:16px;font:700 14px sans-serif}section{display:grid;grid-template-columns:repeat(5,240px);gap:12px;margin-bottom:32px}img{width:100%;display:block;border-radius:12px}</style>';
  for (const [key, name, price] of SAMPLES) {
    html += "<section>";
    for (const d of NAME_CARD_DESIGNS) {
      const file = `${key}-${d.id}.png`;
      writeFileSync(join(out, file), await renderNameCard({ name, price, shop: "하늘상점", design: d.id }));
      html += `<div><img src="${file}">${d.id}</div>`;
    }
    html += "</section>";
  }
  writeFileSync(join(out, "index.html"), html);
  console.log(`${join(out, "index.html")} · ${NAME_CARD_DESIGNS.length}종 × 이름 ${SAMPLES.length}가지`);
}
main().catch((e) => { console.error(e); process.exit(1); });
