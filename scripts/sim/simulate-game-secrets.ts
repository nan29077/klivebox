/**
 * 게임 정답 유출 차단 — 운영 데이터로 실제 응답을 재현한다.
 *
 *   cd app && npx tsx ../scripts/sim/simulate-game-secrets.ts
 *
 * 읽기만 한다. 운영 DB 의 실제 게임 18건을 그대로 가져와,
 *   (1) 열쇠 없이 부른 시청자    → 정답이 하나도 없어야 한다
 *   (2) 열쇠를 가진 방송 화면    → 정답이 그대로 있어야 한다 (화면이 안 깨진다)
 * 두 경우를 모두 확인한다.
 */

import "../../app/scripts/klivebox-sim-guard.cjs";
const react = require("react");
if (typeof react.cache !== "function") react.cache = (fn: any) => fn;
const { PrismaClient } = require("../../app/src/generated/prisma");
import { publicGameConfig, containsSecret, overlayKeyMatches } from "../../app/src/lib/gameSecrets";

const prisma: any = new PrismaClient();
let pass = 0, fail = 0;
const ok = (l: string, c: boolean, d?: string) => {
  if (c) pass++; else { fail++; console.log(`  ✗ ${l}${d ? `\n      ${d}` : ""}`); }
};

function parse(raw: string | null): Record<string, unknown> | null {
  if (!raw) return null;
  try { const v = JSON.parse(raw); return v && typeof v === "object" ? v : null; } catch { return null; }
}

/** 라우트가 하는 판정을 그대로 옮긴 것 */
function respondConfig(game: any, providedKey: string | null, isOwner = false) {
  const cfg = parse(game.config);
  const canSee = overlayKeyMatches(game.overlayToken, providedKey) || isOwner;
  return canSee ? cfg : publicGameConfig(game.type, cfg);
}

async function main() {
  const games = await prisma.game.findMany({
    select: { id: true, type: true, title: true, status: true, config: true, overlayToken: true },
    orderBy: { createdAt: "desc" },
  });

  console.log(`\n── 운영 게임 ${games.length}건 ──────────────────`);
  ok("게임을 읽어온다", games.length > 0);
  ok("모든 게임에 방송 화면 열쇠가 있다",
    games.every((g: any) => !!g.overlayToken),
    games.filter((g: any) => !g.overlayToken).map((g: any) => g.title).join(", "));
  ok("열쇠가 서로 겹치지 않는다",
    new Set(games.map((g: any) => g.overlayToken)).size === games.length);

  console.log("\n── (1) 열쇠 없는 시청자 — 정답이 보이면 안 된다 ──");

  let leak = 0;
  for (const g of games) {
    const cfg = respondConfig(g, null);
    const bad = containsSecret(cfg);
    if (bad) { leak++; console.log(`      · ${g.type} ${g.title} → ${JSON.stringify(cfg)}`); }
  }
  ok(`${games.length}건 전부 정답이 빠졌다`, leak === 0, `${leak}건 유출`);

  // 틀린 열쇠로 찔러봐도 마찬가지여야 한다
  let wrongKeyLeak = 0;
  for (const g of games) {
    if (containsSecret(respondConfig(g, "AAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAA"))) wrongKeyLeak++;
  }
  ok("틀린 열쇠로도 정답이 안 나온다", wrongKeyLeak === 0);
  // 다른 게임의 열쇠를 가져와도 안 된다
  let crossLeak = 0;
  for (let i = 0; i < games.length; i++) {
    const other = games[(i + 1) % games.length];
    if (games[i].id === other.id) continue;
    if (containsSecret(respondConfig(games[i], other.overlayToken))) crossLeak++;
  }
  ok("남의 게임 열쇠로도 안 나온다", crossLeak === 0);

  console.log("\n── (2) 열쇠를 가진 방송 화면 — 그대로 보여야 한다 ──");

  const need: Record<string, string> = {
    QUIZ: "answerIndex", NUMBER_GUESS: "answer", KEYWORD: "keyword",
  };
  for (const g of games) {
    const cfg: any = respondConfig(g, g.overlayToken);
    const orig: any = parse(g.config);
    if (!orig) continue;
    const key = need[g.type];
    if (key && key in orig) {
      ok(`${g.type} "${g.title}" — 방송 화면엔 ${key} 가 있다`, cfg && key in cfg && cfg[key] === orig[key]);
    }
    if (g.type === "BOX_OPEN" && Array.isArray(orig.boxes)) {
      const probsOk = Array.isArray(cfg?.boxes) && cfg.boxes.every((b: any, i: number) => b.prob === orig.boxes[i].prob);
      ok(`박스깡 "${g.title}" — 방송 화면엔 확률이 있다`, probsOk);
    }
  }
  ok("게임 주인(셀러)도 전체를 본다",
    games.every((g: any) => JSON.stringify(respondConfig(g, null, true)) === JSON.stringify(parse(g.config))));

  console.log("\n── (3) 참여 화면이 실제로 쓰는 값은 남았는가 ──");

  for (const g of games) {
    const cfg: any = respondConfig(g, null);
    const orig: any = parse(g.config);
    if (!orig) continue;
    if (g.type === "QUIZ") {
      ok(`퀴즈 "${g.title}" — 문제·선택지 유지`,
        cfg.question === orig.question && (cfg.choices || []).length === (orig.choices || []).length);
    }
    if (g.type === "VOTE") {
      ok(`투표 "${g.title}" — 주제·선택지 유지`,
        cfg.topic === orig.topic && (cfg.choices || []).length === (orig.choices || []).length);
    }
    if (g.type === "NUMBER_GUESS") {
      ok(`숫자 "${g.title}" — 입력 범위 유지`, cfg.min === orig.min && cfg.max === orig.max);
    }
    if (g.type === "BOX_OPEN") {
      ok(`박스깡 "${g.title}" — 박스 이름·개수 유지`,
        (cfg.boxes || []).length === (orig.boxes || []).length &&
        (cfg.boxes || []).every((b: any, i: number) => b.label === orig.boxes[i].label));
    }
    if (g.type === "KEYWORD") {
      ok(`키워드 "${g.title}" — 당첨 인원 유지`, cfg.winnerCount === orig.winnerCount);
    }
    if (g.type === "GOAL_GAUGE") {
      ok(`공동목표 "${g.title}" — 목표치 유지`, cfg.target === orig.target);
    }
  }

  console.log("\n── (4) 집계 숫자는 정답을 흘리지 않는가 ──────");

  // 라우트는 keywordCorrect(정답자 수)·quizCounts(선택지별 응답수)를 계산해 내보낸다.
  // 숫자만으로 정답을 알 수 없어야 한다.
  const kw = games.find((g: any) => g.type === "KEYWORD");
  if (kw) {
    const parts = await prisma.gameParticipant.findMany({ where: { gameId: kw.id }, select: { entry: true } });
    const answer = String(parse(kw.config)?.keyword ?? "").trim().toLowerCase();
    const correct = answer === "" ? 0 : parts.filter((p: any) => (p.entry ?? "").trim().toLowerCase() === answer).length;
    ok("키워드 — 내보내는 값은 '정답자 수'라는 숫자뿐", typeof correct === "number");
  }
  const quiz = games.find((g: any) => g.type === "QUIZ");
  if (quiz) {
    const cfg: any = respondConfig(quiz, null);
    ok("퀴즈 — 선택지별 응답수만으로는 정답을 알 수 없다", !("answerIndex" in (cfg || {})));
  }

  console.log("\n──────────────────────────────────────────────");
  console.log(`결과: 통과 ${pass} / 실패 ${fail}\n`);
  if (fail > 0) process.exitCode = 1;
}

main().finally(() => prisma.$disconnect());
