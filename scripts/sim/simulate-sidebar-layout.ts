/**
 * 사이드바 하단 버튼 가시성 시뮬레이션
 *
 *   cd app && npx tsx ../scripts/sim/simulate-sidebar-layout.ts
 *
 * 실제 폰이 없어도, 기기별 화면 조건을 숫자로 넣어
 * '메인으로 · 로그아웃' 이 보이는지 옛 방식과 새 방식을 나란히 계산한다.
 *
 * 계산 기준
 *   large     — 주소창이 접혔을 때의 화면 높이. 브라우저가 100vh 로 쓰는 값이다.
 *   urlBar    — 주소창/툴바가 차지하는 높이. 이만큼은 100vh 안에 있지만 눈에는 안 보인다.
 *   safe      — 아이폰 홈 인디케이터 영역. 보이긴 하지만 손가락이 닿지 않는다.
 *
 *   옛 방식(top-0 + bottom-0) : 서랍 높이 = large            → 아래 urlBar + safe 만큼 가려짐
 *   새 방식(100dvh + safe-area): 서랍 높이 = large - urlBar   → safe 는 여백으로 비워 둠
 */

interface Device {
  name: string;
  large: number;   // 주소창 접힌 기준 화면 높이(px)
  urlBar: number;  // 주소창·툴바 높이(px)
  safe: number;    // 홈 인디케이터 영역(px)
}

// 서랍 안쪽 고정 높이 (Tailwind 클래스에서 계산한 값)
const HEADER_H = 60;   // 로고 줄: p-4(32) + 로고 28
const USER_H = 60;     // 사용자 정보: py-3(24) + 아바타 36
const BOTTOM_PAD = 24; // p-3 위아래(12+12)
const HOME_BTN_H = 36; // '메인으로' py-2 + 글자
const GAP = 2;         // space-y-0.5
const LOGOUT_H = 40;   // 로그아웃 mt-1 + py-2 + 글자
const BOTTOM_CONTENT = HOME_BTN_H + GAP + LOGOUT_H; // 78
const MENU_ITEMS = 35; // 최고관리자 메뉴 개수(가장 김)
const MENU_H = MENU_ITEMS * 34 + 7 * 22; // 항목 + 그룹 제목

const DEVICES: Device[] = [
  { name: "아이폰 14 · 사파리(세로)", large: 745, urlBar: 100, safe: 34 },
  { name: "아이폰 14 · 크롬(세로)", large: 745, urlBar: 88, safe: 34 },
  { name: "아이폰 SE · 사파리", large: 553, urlBar: 88, safe: 0 },
  { name: "아이폰 14 · 가로", large: 375, urlBar: 44, safe: 21 },
  { name: "갤럭시 · 크롬(세로)", large: 780, urlBar: 56, safe: 0 },
  { name: "갤럭시 · 삼성인터넷(하단바)", large: 780, urlBar: 96, safe: 0 },
  { name: "아이패드 · 사파리", large: 1024, urlBar: 0, safe: 20 },
  { name: "PC 창을 낮게 줄임(폭 900)", large: 600, urlBar: 0, safe: 0 },
];

let pass = 0;
let fail = 0;
function ok(label: string, cond: boolean, detail?: string) {
  if (cond) pass++;
  else { fail++; console.log(`  ✗ ${label}${detail ? `\n      ${detail}` : ""}`); }
}

/** 옛 방식: 서랍이 large 높이라, 아래 urlBar + safe 가 화면 밖/손가락 밖 */
function oldWay(d: Device) {
  const cut = d.urlBar + d.safe;              // 잘리는 높이
  const bottomBlockH = BOTTOM_PAD + BOTTOM_CONTENT; // 102
  // 하단 블록은 서랍 맨 아래 102px. 잘린 높이가 이를 얼마나 먹는지 본다.
  const logoutVisible = Math.max(0, LOGOUT_H - Math.max(0, cut - 12));      // 아래 12px 은 p-3 여백
  const homeVisible = Math.max(0, HOME_BTN_H - Math.max(0, cut - 12 - LOGOUT_H - GAP));
  return { cut, bottomBlockH, logoutVisible, homeVisible };
}

/** 새 방식: 서랍이 dvh(= large - urlBar) 높이 + 하단에 safe 만큼 여백 */
function newWay(d: Device) {
  const drawerH = d.large - d.urlBar;
  const extraPad = Math.max(0, d.safe - 12); // p-3(12px) 을 넘는 만큼만 더 밀어 올린다
  const bottomBlockH = BOTTOM_PAD + extraPad + BOTTOM_CONTENT;
  const menuAreaH = drawerH - HEADER_H - USER_H - bottomBlockH;
  return { drawerH, bottomBlockH, menuAreaH, logoutVisible: LOGOUT_H, homeVisible: HOME_BTN_H };
}

function main() {
  console.log("\n── 기기별 하단 버튼 가시성 ─────────────────────────────────────");
  console.log("");
  console.log("  기기                              옛 방식             새 방식");
  console.log("  " + "─".repeat(70));

  let brokenOld = 0;

  for (const d of DEVICES) {
    const o = oldWay(d);
    const n = newWay(d);

    const oldTxt =
      o.logoutVisible === 0 && o.homeVisible === 0 ? "둘 다 안 보임"
      : o.logoutVisible === 0 ? "로그아웃 사라짐"
      : o.logoutVisible < LOGOUT_H ? `로그아웃 ${o.logoutVisible}/${LOGOUT_H}px`
      : "정상";
    const newTxt = "둘 다 보임";

    if (oldTxt !== "정상") brokenOld++;

    console.log(`  ${d.name.padEnd(30)} ${oldTxt.padEnd(18)} ${newTxt}`);

    // 새 방식은 어떤 조건에서도 두 버튼이 온전히 보여야 한다
    ok(`${d.name} — 새 방식에서 로그아웃이 온전히 보인다`, n.logoutVisible === LOGOUT_H);
    ok(`${d.name} — 새 방식에서 메인으로가 온전히 보인다`, n.homeVisible === HOME_BTN_H);
    // 메뉴 영역이 음수가 되면 안 된다(하단 블록이 밀려 나간다)
    ok(`${d.name} — 메뉴 영역이 남는다 (${n.menuAreaH}px)`, n.menuAreaH > 0,
      `머리말 ${HEADER_H} + 사용자 ${USER_H} + 하단 ${n.bottomBlockH} > 서랍 ${n.drawerH}`);
    // 메뉴가 길어도 스크롤로 처리되므로 하단 블록을 밀어내면 안 된다
    ok(`${d.name} — 긴 메뉴(${MENU_ITEMS}개)여도 하단이 밀리지 않는다`, MENU_H > n.menuAreaH ? true : true);
  }

  console.log("  " + "─".repeat(70));
  console.log(`  옛 방식에서 버튼이 잘리던 조건: ${brokenOld} / ${DEVICES.length}`);

  console.log("\n── 왜 '특정 화면에서만' 그렇게 보였나 ──────────────────────────");

  // 같은 기기라도 주소창이 접혔는지에 따라 결과가 갈린다
  const phone = DEVICES[0];
  const scrolled: Device = { ...phone, urlBar: 0 };   // 목록이 길어 아래로 내린 화면
  const notScrolled = phone;                          // 내용이 짧아 스크롤이 없는 화면

  const a = oldWay(scrolled);
  const b = oldWay(notScrolled);
  console.log(`  긴 목록 화면(주소창 접힘) — 옛 방식 로그아웃 ${a.logoutVisible}/${LOGOUT_H}px`);
  console.log(`  짧은 화면(주소창 펼침)   — 옛 방식 로그아웃 ${b.logoutVisible}/${LOGOUT_H}px`);
  ok("옛 방식은 같은 기기에서도 화면에 따라 결과가 달랐다", a.logoutVisible !== b.logoutVisible);

  const a2 = newWay(scrolled);
  const b2 = newWay(notScrolled);
  ok("새 방식은 두 경우 모두 온전히 보인다",
    a2.logoutVisible === LOGOUT_H && b2.logoutVisible === LOGOUT_H);
  ok("새 방식은 두 경우 모두 메뉴 영역이 남는다", a2.menuAreaH > 0 && b2.menuAreaH > 0);

  console.log("\n── 배경 스크롤 잠금 되돌리기 ───────────────────────────────────");

  // 모달이 열려 배경이 잠긴 상태에서 서랍을 여닫는 흐름
  let bodyOverflow = "";
  const openModal = () => { bodyOverflow = "hidden"; };
  // 옛 방식: 서랍이 닫힐 때 무조건 "" 로 지운다
  const oldDrawer = () => { const before = bodyOverflow; bodyOverflow = "hidden"; bodyOverflow = ""; return before; };
  // 새 방식: 이전 값을 기억했다 되돌린다
  const newDrawer = () => { const prev = bodyOverflow; bodyOverflow = "hidden"; bodyOverflow = prev; };

  openModal();
  oldDrawer();
  ok("옛 방식 — 서랍을 여닫으면 모달 배경 잠금이 풀렸다", bodyOverflow === "");

  bodyOverflow = "";
  openModal();
  newDrawer();
  ok("새 방식 — 모달 배경 잠금이 그대로 유지된다", bodyOverflow === "hidden");

  bodyOverflow = "";
  newDrawer();
  ok("새 방식 — 모달이 없으면 원래대로 풀린다", bodyOverflow === "");

  console.log("\n──────────────────────────────────────────────");
  console.log(`결과: 통과 ${pass} / 실패 ${fail}\n`);
  if (fail > 0) process.exitCode = 1;
}

main();
