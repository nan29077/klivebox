/**
 * 게임 정답 유출 차단 검사
 *
 *   cd app && npx tsx ../scripts/tests/game-secrets.test.ts
 *
 * 공개 게임 상태 API 와 QR 참여 페이지가 config 를 통째로 내보내는 바람에
 * 퀴즈 정답·숫자 정답·선착순 키워드·박스 확률이 인증 없이 읽혔다.
 * 방송은 5~30초 지연되는데 API 는 즉시라, 선착순 게임에서는 API 를 본 쪽이
 * 반드시 이기는 구조였다. 다시 새지 않도록 규칙 자체를 검사한다.
 */

import * as fs from "fs";
import * as path from "path";
import {
  PUBLIC_CONFIG_KEYS,
  SECRET_CONFIG_KEYS,
  publicGameConfig,
  containsSecret,
  missingTypes,
  newOverlayToken,
  overlayKeyMatches,
  OVERLAY_TOKEN_LENGTH,
} from "../../app/src/lib/gameSecrets";
import { GAME_TYPES, defaultConfig } from "../../app/src/lib/gameTypes";

const APP = path.resolve(__dirname, "../../app");
const read = (p: string) => fs.readFileSync(path.join(APP, p), "utf-8");

let pass = 0;
let fail = 0;
function ok(label: string, cond: boolean, detail?: string) {
  if (cond) pass++;
  else { fail++; console.log(`  ✗ ${label}${detail ? `\n      ${detail}` : ""}`); }
}

function main() {
  console.log("\n── 타입별로 정답이 빠지는가 ──────────────────");

  ok("모든 게임 타입에 규칙이 있다", missingTypes().length === 0, missingTypes().join(", "));

  // 각 타입의 기본 설정을 그대로 넣고, 비밀값이 남는지 본다
  for (const type of GAME_TYPES) {
    const full = defaultConfig(type) as Record<string, unknown>;
    const pub = publicGameConfig(type, full);
    ok(`${type} — 정답류가 남지 않는다`, !containsSecret(pub),
      JSON.stringify(pub));
  }

  console.log("\n── 꼭 필요한 값은 살아 있는가 ────────────────");

  const quiz = publicGameConfig("QUIZ", { question: "수도는?", choices: ["서울", "부산"], answerIndex: 1, timeLimit: 30 })!;
  ok("퀴즈 — 문제는 남는다", quiz.question === "수도는?");
  ok("퀴즈 — 선택지는 남는다", Array.isArray(quiz.choices) && (quiz.choices as string[]).length === 2);
  ok("퀴즈 — 제한시간은 남는다", quiz.timeLimit === 30);
  ok("퀴즈 — 정답(answerIndex)은 사라진다", !("answerIndex" in quiz));

  const num = publicGameConfig("NUMBER_GUESS", { answer: 77, min: 1, max: 100, mode: "closest", winnerCount: 1 })!;
  ok("숫자 — 입력 범위는 남는다", num.min === 1 && num.max === 100);
  ok("숫자 — 정답(answer)은 사라진다", !("answer" in num));

  const kw = publicGameConfig("KEYWORD", { keyword: "구매완료", winnerCount: 3, reward: "쿠폰" })!;
  ok("키워드 — 당첨 인원은 남는다", kw.winnerCount === 3);
  ok("키워드 — 보상 안내는 남는다", kw.reward === "쿠폰");
  ok("키워드 — 정답 키워드는 사라진다", !("keyword" in kw));

  const box = publicGameConfig("BOX_OPEN", {
    boxes: [
      { label: "1등 상품", kind: "PRODUCT", prob: 5 },
      { label: "꽝", kind: "MISS", prob: 95 },
    ],
  })!;
  const boxes = box.boxes as Record<string, unknown>[];
  ok("박스 — 박스 이름은 남는다", boxes[0].label === "1등 상품");
  ok("박스 — 종류(kind)는 남는다", boxes[0].kind === "PRODUCT");
  ok("박스 — 확률(prob)은 사라진다", boxes.every((b) => !("prob" in b)));
  ok("박스 — 개수는 그대로", boxes.length === 2);

  const vote = publicGameConfig("VOTE", { topic: "어떤 색?", choices: ["빨강", "파랑"], timeLimit: 30 })!;
  ok("투표 — 원래 비밀이 없어 그대로 남는다", vote.topic === "어떤 색?" && Array.isArray(vote.choices));

  const goal = publicGameConfig("GOAL_GAUGE", { target: 100, reward: "전원 쿠폰" })!;
  ok("공동목표 — 목표·보상은 공개가 목적이라 남는다", goal.target === 100 && goal.reward === "전원 쿠폰");

  console.log("\n── 빠뜨리기 쉬운 경우 ───────────────────────");

  ok("설정이 없으면 그대로 없음", publicGameConfig("QUIZ", null) === null);
  ok("모르는 타입은 아무것도 안 내보낸다",
    JSON.stringify(publicGameConfig("UNKNOWN_TYPE", { answerIndex: 1, secret: "x" })) === "{}");
  // 화이트리스트라 규칙에 없는 키는 자동으로 버려진다
  const extra = publicGameConfig("QUIZ", { question: "q", choices: [], answerIndex: 0, hiddenAnswer: "정답" })!;
  ok("규칙에 없는 새 필드는 자동으로 버려진다", !("hiddenAnswer" in extra));
  ok("중첩된 비밀값도 찾아낸다", containsSecret({ a: { b: [{ prob: 1 }] } }));
  ok("비밀값이 없으면 통과", !containsSecret({ a: { b: [{ label: "x" }] } }));

  console.log("\n── 방송 화면 열쇠 ───────────────────────────");

  const t1 = newOverlayToken();
  const t2 = newOverlayToken();
  ok(`열쇠 길이가 ${OVERLAY_TOKEN_LENGTH}자`, t1.length === OVERLAY_TOKEN_LENGTH);
  ok("매번 다른 열쇠", t1 !== t2);
  ok("영문·숫자만 쓴다(주소에 넣어도 안전)", /^[A-Za-z0-9]+$/.test(t1));
  ok("맞는 열쇠는 통과", overlayKeyMatches(t1, t1));
  ok("틀린 열쇠는 거부", !overlayKeyMatches(t1, t2));
  ok("빈 열쇠는 거부", !overlayKeyMatches(t1, ""));
  ok("열쇠가 없는 게임은 무조건 거부", !overlayKeyMatches(null, t1));
  ok("null 끼리도 거부", !overlayKeyMatches(null, null));
  ok("길이가 다르면 거부", !overlayKeyMatches(t1, t1.slice(0, 10)));

  console.log("\n── 코드에 실제로 적용됐는가 ──────────────────");

  const api = read("src/app/api/game/[id]/route.ts") + read("src/lib/gameScene.ts");
  ok("공개 API 가 정리 함수를 쓴다", api.includes("publicGameConfig"));
  ok("공개 API 가 열쇠를 확인한다", api.includes("overlayKeyMatches"));
  ok("자격 없으면 정리된 설정만 나간다",
    /publicGameConfig\(g.type,\s*c\)/.test(api) && /trusted\s*\?\s*\{\s*keyword/.test(api));
  ok("열쇠는 주소의 k 로 받는다", api.includes('p.get("k")'));
  ok("게임 주인(셀러)도 볼 수 있다", api.includes("gameSeller()") && /owner\s*===\s*seller/.test(api));

  const join = read("src/app/game/[id]/join/page.tsx");
  ok("참여 페이지는 설정을 조회하지 않는다", /select:\s*\{\s*id:\s*true,?\s*\}/.test(join) && !join.includes("game.config"));
  ok("참여 페이지가 원본 config 를 넘기지 않는다",
    !/updatedAt:\s*game\.updatedAt\.toISOString\(\),\s*config\s*}/.test(join));
  ok("참여 화면은 공개 조회로만 설정을 받는다", read("src/components/shared/GameJoinClient.tsx").includes('useScene("/api/game/"'));

  const overlayPage = read("src/app/game/[id]/page.tsx");
  ok("오버레이 페이지가 열쇠를 읽는다", overlayPage.includes("overlayKey"));
  const overlayClient = read("src/components/shared/GameOverlayClient.tsx");
  ok("오버레이가 열쇠를 붙여 조회한다", overlayClient.includes("?k=") && overlayClient.includes("encodeURIComponent(overlayKey"));

  const detail = read("src/components/shared/SellerGameDetailClient.tsx");
  ok("셀러 게임화면 주소에 열쇠가 붙는다", detail.includes("overlayToken"));
  const sellerPage = read("src/app/(dashboard)/seller/games/[id]/page.tsx");
  ok("셀러 상세 페이지가 열쇠를 내려준다", sellerPage.includes("overlayToken"));
  const livePage = read("src/app/(dashboard)/seller/live/page.tsx");
  ok("라이브 화면 통합 오버레이 토큰 검사",livePage.includes("<LiveGames")&&read("src/components/games/Awards.tsx").includes("/overlay/game?k=")&&read("src/app/api/overlay/game/route.ts").includes("overlayKeyMatches(room.token, token)"));

  const create = read("src/app/api/seller/games/route.ts");
  ok("새 게임을 만들면 열쇠가 발급된다", create.includes("newOverlayToken()"));

  const schema = read("prisma/schema.prisma");
  ok("스키마에 overlayToken 이 있다", /overlayToken\s+String\?/.test(schema));
  ok("열쇠는 중복되지 않게 고유", /overlayToken[^\n]*@unique/.test(schema));

  console.log("\n── 퀴즈 찍기 차단 (참여 API) ────────────────");

  // 제출 직후 정답 여부를 알려주면, 답을 바꿔가며 네 번이면 반드시 맞힌다.
  // 마지막에 저장된 답이 정답으로 남아 사실상 전원 정답이 된다.
  const part = read("src/app/api/games/[id]/participate/route.ts")+read("src/lib/gameEntry.ts");
  const responses = part.match(/NextResponse\.json\(\s*\{[^}]*\}/g) || [];
  ok("참여 응답이 여러 개 있다", responses.length >= 2);
  ok("어떤 응답에도 정답 여부(correct)가 없다",
    responses.every((r) => !/\bcorrect\b/.test(r)),
    responses.filter((r) => /\bcorrect\b/.test(r)).join(" | "));
  ok("correct 변수 자체가 사라졌다", !/let\s+correct\b/.test(part));
  ok("퀴즈 정답 비교가 응답용으로 남아있지 않다", !/correct\s*=\s*idx\s*===/.test(part));
  ok("키워드 정답 비교도 응답용으로 남아있지 않다", !/correct\s*=\s*answer\s*!==/.test(part));

  // 없어지면 안 되는 것들 — 기능이 죽지 않았는지 같이 본다
  ok("랜덤 선물상자 결과(result)는 그대로 내려준다", /\bresult\b/.test(part) && part.includes("boxIndex:") && part.includes("readObj(entry).label"));
  ok("랜덤 선물상자 재오픈 차단은 유지", part.includes("이미 박스를 열었어요."));
  ok("단계형 게임은 기존 참가 기록 갱신", part.includes("gameEntry.update("));
  ok("참여는 RUNNING 일 때만", /run\.status\s*!==\s*"RUNNING"/.test(part));
  ok("선택지 범위 검증은 유지", /index\s*<\s*\(game.type[\s\S]*?cfg.choices.length/.test(part));

  const joinUi = read("src/components/shared/GameJoinClient.tsx");
  ok("참여 화면이 정답 여부를 쓰지 않는다", !/data\.correct/.test(joinUi));
  ok("정답은 결과 발표 때 공개된다고 안내한다", joinUi.includes("결과 발표 때"));

  console.log("\n── 게임 참여는 로그인 필수 ──────────────────");

  // 비회원 참여를 열어두면 (1) 익명 투표 무제한 (2) 남의 이름으로 답 덮어쓰기
  // 두 가지가 뚫린다. 계정을 신원으로 삼아 한 번에 닫는다.
  ok("로그인하지 않으면 401", /status:\s*401/.test(part) && part.includes("로그인이 필요해요."));
  ok("비회원 참여 경로가 없다", !/userId:\s*null,\s*name/.test(part));
  ok("중복 판정은 계정(userId)으로만 한다",
    /roundId_userId:\s*\{\s*roundId:\s*run.roundId,\s*userId/.test(part));
  ok("이름으로 남의 참여를 찾지 않는다", !/userId:\s*null,\s*name\s*\}/.test(part));
  ok("투표는 계정으로 막되 표시는 익명 유지", /game.type\s*===\s*"VOTE"\s*\?\s*"익명"/.test(part));
  ok("옛 주석(localStorage 로만 방지)이 남아있지 않다", !part.includes("localStorage 로만 방지"));

  ok("참여 화면이 비회원에게 로그인을 먼저 안내", joinUi.includes("로그인 후 참여할 수 있어요"));
  ok("계정당 한 번이라고 알린다", joinUi.includes("계정당 한 번"));
  ok("참여 중 로그인이 풀리면 로그인으로 보낸다", joinUi.includes("data.needLogin"));

  console.log("\n── 규칙표 자체 점검 ─────────────────────────");

  for (const [type, keys] of Object.entries(PUBLIC_CONFIG_KEYS)) {
    const bad = keys.filter((k) => (SECRET_CONFIG_KEYS as readonly string[]).includes(k));
    ok(`${type} 허용목록에 비밀값이 없다`, bad.length === 0, bad.join(", "));
  }

  console.log("\n──────────────────────────────────────────────");
  console.log(`결과: 통과 ${pass} / 실패 ${fail}\n`);
  if (fail > 0) process.exit(1);
}

main();
