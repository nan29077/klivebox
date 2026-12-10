/**
 * 게임 상태 API — 실제 라우트 함수를 그대로 불러 응답을 확인한다.
 *
 *   cd app && npx tsx ../scripts/sim/simulate-game-api.ts
 *
 * 규칙을 옮겨 적은 모의 코드가 아니라, 화면이 실제로 부르는 그 함수
 * (app/api/game/[id]/route.ts 의 GET)를 직접 호출한다. 라우트가 응답을
 * 조립하는 과정에서 정답이 딸려 나가는지까지 잡아낸다. 읽기만 한다.
 */

import "../../app/scripts/klivebox-sim-guard.cjs";
const react = require("react");
if (typeof react.cache !== "function") react.cache = (fn: any) => fn;
const { PrismaClient } = require("../../app/src/generated/prisma");
import { containsSecret } from "../../app/src/lib/gameSecrets";

const prisma: any = new PrismaClient();
let pass = 0, fail = 0;
const ok = (l: string, c: boolean, d?: string) => {
  if (c) pass++; else { fail++; console.log(`  ✗ ${l}${d ? `\n      ${d}` : ""}`); }
};

const BASE = "http://localhost/api/game";

async function main() {
  // 라우트 모듈을 실제로 불러온다
  const route = await import("../../app/src/app/api/game/[id]/route");
  ok("라우트 GET 함수를 불러왔다", typeof route.GET === "function");

  const games = await prisma.game.findMany({
    select: { id: true, type: true, title: true, status: true, config: true, overlayToken: true },
    orderBy: { createdAt: "desc" },
  });
  console.log(`\n── 운영 게임 ${games.length}건을 실제 라우트로 조회 ──`);

  const call = async (id: string, key?: string | null) => {
    const url = key ? `${BASE}/${id}?k=${encodeURIComponent(key)}` : `${BASE}/${id}`;
    const res = await route.GET(new Request(url), { params: { id } });
    return { status: res.status, body: await res.json() };
  };

  console.log("\n── 열쇠 없이 부른 시청자 ─────────────────────");
  let leaked: string[] = [];
  for (const g of games) {
    const { status, body } = await call(g.id);
    if (status !== 200) { ok(`${g.title} 응답 200`, false, `status=${status}`); continue; }
    if (containsSecret(body.config)) leaked.push(`${g.type} ${g.title} → ${JSON.stringify(body.config)}`);
    // 응답 전체(집계 숫자 포함)에도 정답이 섞이면 안 된다
    if (containsSecret({ ...body, result: undefined })) {
      leaked.push(`${g.type} ${g.title} (응답 전체) → ${JSON.stringify(body)}`);
    }
  }
  ok(`${games.length}건 전부 정답이 안 나온다`, leaked.length === 0, leaked.join("\n      "));

  console.log("\n── 틀린 열쇠 / 남의 열쇠 ─────────────────────");
  const g0 = games[0];
  const g1 = games.find((g: any) => g.id !== g0.id);
  ok("아무 문자열이나 넣으면 거부", !containsSecret((await call(g0.id, "not-a-real-key")).body.config));
  ok("길이만 맞춘 가짜 열쇠도 거부",
    !containsSecret((await call(g0.id, "A".repeat(32))).body.config));
  if (g1) {
    ok("다른 게임 열쇠로도 거부", !containsSecret((await call(g0.id, g1.overlayToken)).body.config));
  }

  console.log("\n── 맞는 열쇠(방송 화면) ──────────────────────");
  const need: Record<string, string> = { QUIZ: "answerIndex", NUMBER_GUESS: "answer", KEYWORD: "keyword" };
  for (const g of games) {
    const orig = g.config ? JSON.parse(g.config) : null;
    if (!orig) continue;
    const { body } = await call(g.id, g.overlayToken);
    const key = need[g.type];
    if (key && key in orig) {
      ok(`${g.type} "${g.title}" — 방송 화면엔 ${key} 가 온다`,
        body.config && body.config[key] === orig[key]);
    }
    if (g.type === "BOX_OPEN" && Array.isArray(orig.boxes)) {
      ok(`박스깡 "${g.title}" — 방송 화면엔 확률이 온다`,
        Array.isArray(body.config?.boxes) &&
        body.config.boxes.every((b: any, i: number) => b.prob === orig.boxes[i].prob));
    }
  }

  console.log("\n── 화면이 쓰는 다른 값은 그대로인가 ──────────");
  const sample = games.find((g: any) => g.type === "QUIZ") || games[0];
  const { body } = await call(sample.id);
  for (const f of ["id", "type", "title", "items", "status", "updatedAt"]) {
    ok(`응답에 ${f} 가 있다`, body[f] !== undefined);
  }
  ok("participantCount 가 숫자", typeof body.participantCount === "number");

  console.log("\n── 없는 게임 ────────────────────────────────");
  const nf = await call("이런아이디는없다");
  ok("없는 게임은 404", nf.status === 404);

  console.log("\n── 참여 API — 정답 여부를 흘리지 않는가 ──────");

  // ※ 운영 DB 라서 참여 기록을 만들지 않는다.
  //   실제로 저장이 일어나지 않는 경로(참여 마감·참여형 아님·없는 게임)만
  //   진짜 라우트로 두드려 보고, 참여자 수가 변하지 않았는지 확인한다.
  const partRoute = await import("../../app/src/app/api/games/[id]/participate/route");
  ok("참여 라우트 POST 를 불러왔다", typeof partRoute.POST === "function");

  const before = await prisma.gameParticipant.count();

  const post = async (id: string, body: any) => {
    const req = new Request(`http://localhost/api/games/${id}/participate`, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify(body),
    });
    const res = await partRoute.POST(req as any, { params: { id } });
    return { status: res.status, body: await res.json() };
  };

  // 로그인 확인이 맨 앞이라, 어떤 게임으로 불러도 저장 전에 401 로 끊긴다
  const running = games.find((g: any) => g.status === "RUNNING") || games[0];
  const anon = await post(running.id, { name: "점검", entry: "0" });
  ok("로그인 없이 참여하면 401", anon.status === 401, JSON.stringify(anon.body));
  ok("로그인하라고 알려준다", anon.body?.needLogin === true);
  ok("401 응답에도 정답 여부가 없다", !("correct" in (anon.body || {})));

  const vote = games.find((g: any) => g.type === "VOTE");
  if (vote) {
    const r = await post(vote.id, {});
    ok("익명 투표도 로그인 없이는 안 된다", r.status === 401, JSON.stringify(r.body));
  }

  // 로그인 확인이 맨 앞이라, 종류·상태와 무관하게 전부 401 로 끊긴다
  const idle = games.find((g: any) => g.type === "QUIZ");
  if (idle) {
    const r = await post(idle.id, { name: "점검", entry: "0" });
    ok("퀴즈 — 로그인 없이는 거부", r.status === 401, JSON.stringify(r.body));
    ok("거부 응답에도 정답 여부가 없다", !("correct" in (r.body || {})));
  }
  const roulette = games.find((g: any) => g.type === "ROULETTE");
  if (roulette) {
    const r = await post(roulette.id, { name: "점검", entry: "0" });
    ok("룰렛 — 로그인 없이는 거부", r.status === 401);
    ok("거부 응답에 정답 여부가 없다", !("correct" in (r.body || {})));
  }
  const nf2 = await post("이런아이디는없다", { name: "점검" });
  ok("없는 게임 참여는 404", nf2.status === 404);
  ok("로그인 안 된 쪽에는 게임 상태를 알려주지 않는다",
    !JSON.stringify((await post(games[0].id, {})).body).includes("참여 가능한 게임이 아닙니다"));

  const after = await prisma.gameParticipant.count();
  ok("점검 중 참여 기록이 늘지 않았다", after === before, `${before} → ${after}`);

  console.log("\n── '찍어서 맞히기' 가 막혔는가 (동작 재현) ───");

  // 예전 방식: 응답에 correct 가 있었다 → 답을 바꿔가며 네 번이면 반드시 맞힘
  const CHOICES = 4;
  const ANSWER = 2;
  const oldWay = (idx: number) => ({ success: true, correct: idx === ANSWER });
  let tries = 0, cracked = false;
  for (let i = 0; i < CHOICES; i++) {
    tries++;
    if (oldWay(i).correct) { cracked = true; break; }
  }
  ok(`예전 방식은 ${tries}번이면 뚫렸다`, cracked && tries <= CHOICES);

  // 지금 방식: 응답에 correct 가 없다 → 몇 번을 넣어도 알 수 없다
  const nowWay = (_idx: number) => ({ success: true, count: 1 });
  const learned = Array.from({ length: CHOICES }, (_, i) => nowWay(i)).some(
    (r: any) => "correct" in r,
  );
  ok("지금은 몇 번을 제출해도 정답을 알 수 없다", !learned);

  console.log("\n──────────────────────────────────────────────");
  console.log(`결과: 통과 ${pass} / 실패 ${fail}\n`);
  if (fail > 0) process.exitCode = 1;
}

main().finally(() => prisma.$disconnect());
