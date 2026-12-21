// app에서 npx tsx ../scripts/tests/game-studio.test.ts
import assert from "node:assert/strict";
import { GAME_TYPES, usesParticipants, validateGameInput } from "../../app/src/lib/gameTypes";
import {
  defaults,
  effects,
  celebration,
  layoutOf,
  modeOf,
  bingoAt,
  revealDelay,
} from "../../app/src/lib/gameStudio";

assert.equal(GAME_TYPES.length, 15);
assert.equal(GAME_TYPES.filter(usesParticipants).length, 11);
for (const type of GAME_TYPES) {
  for (const modeJoin of ["both", "qr", "click"]) {
    assert.equal(modeOf(type, { modeJoin }), usesParticipants(type) ? modeJoin : null);
  }
}
assert.ok(validateGameInput("ROULETTE", "테스트", ["가", "나"], { modeJoin: "qr" }));
assert.ok(
  validateGameInput("QUIZ", "테스트", [], { question: "문제", choices: ["", "가", "나"], answerIndex: 2 }),
);
assert.ok(validateGameInput("NUMBER_GUESS", "테스트", [], { min: 1, max: 30, answer: 31 }));
assert.equal(effects.length, 10);
for (const [effect, , , seconds] of effects) {
  const opts = { ...defaults, effect };
  const result = celebration(opts, "QUIZ", { winners: ["조이"] });
  assert.equal(result?.ms, seconds * 1000);
  assert.equal(result?.name, "조이");
  assert.equal(celebration({ ...opts, names: false }, "QUIZ", { winners: ["조이"] })?.name, "");
  assert.equal(celebration(opts, "QUIZ", { winners: [] }), null);
  assert.equal(celebration(opts, "GOAL_GAUGE", { achieved: true })?.label, "목표 달성!");
  assert.equal(celebration(opts, "VOTE", { winnerLabel: "소다" }), null);
}
assert.equal(celebration({ ...defaults, effect: "none" }, "DRAW", { winner: "하늘" }), null);
assert.equal(revealDelay("ROULETTE", {}), 4200);
assert.equal(revealDelay("RACE", {}), 5200);
assert.equal(layoutOf({ card: { x: 500, size: -3 }, qr: { y: -11 }, effect: "invalid" }).card.size, 35);
const board = [0, 1, 2, 3, 4, 5, 6, 7, 8];
assert.equal(bingoAt(board, [0, 4, 5]), Infinity);
for (const line of [
  [0, 1, 2],
  [1, 7, 4],
  [2, 4, 6],
  [0, 4, 8],
])
  assert.equal(bingoAt(board, line), 3);
console.log("15종 참여 구분 및 발표 효과 10종, 좌표와 빙고 검증 통과");
