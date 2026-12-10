/**
 * 대시보드 사이드바 하단 버튼(메인으로 · 로그아웃) 배선 검사
 *
 *   cd app && npx tsx ../scripts/tests/sidebar-bottom.test.ts
 *
 * 최고관리자·셀러 모두 "햄버거를 열면 메뉴는 나오는데 아래 두 버튼이 안 보인다" 는
 * 증상이 있었다. 버튼이 지워진 게 아니라, 서랍 높이를 top-0 + bottom-0 으로 잡는 바람에
 * 모바일 브라우저가 그 높이를 "주소창이 접혔을 때" 기준으로 계산했고,
 * 주소창이 보이는 동안 아래 60~70px 이 툴바 뒤로 들어가 통째로 가려진 것이었다.
 * 아이폰에서는 홈 인디케이터 34px 이 더해져 로그아웃이 완전히 사라졌다.
 *
 * 같은 실수가 되돌아오지 않도록 여기서 못을 박아 둔다.
 */

import * as fs from "fs";
import * as path from "path";

const APP = path.resolve(__dirname, "../../app");
const read = (p: string) => fs.readFileSync(path.join(APP, p), "utf-8");
const exists = (p: string) => fs.existsSync(path.join(APP, p));

let pass = 0;
let fail = 0;
function ok(label: string, cond: boolean, detail?: string) {
  if (cond) pass++;
  else { fail++; console.log(`  ✗ ${label}${detail ? `\n      ${detail}` : ""}`); }
}

const MOBILE = "src/components/shared/MobileSidebar.tsx";
const LAYOUT = "src/app/(dashboard)/layout.tsx";
const NAVLINKS = "src/components/shared/SidebarNavLinks.tsx";
const LOGOUT = "src/components/shared/LogoutButton.tsx";
// 사이드바 마크업은 레이아웃에서 DashboardShell 로 옮겨졌다. 둘을 함께 검사한다.
const SHELL = "src/components/shared/DashboardShell.tsx";

/** 주석 줄을 걷어낸 본문 — 주석에 적힌 설명이 검사에 걸리지 않게 한다 */
function code(src: string): string {
  return src
    .split("\n")
    .filter((l) => {
      const t = l.trim();
      return !(t.startsWith("//") || t.startsWith("*") || t.startsWith("/*"));
    })
    .join("\n");
}

function main() {
  for (const p of [MOBILE, LAYOUT, SHELL, NAVLINKS, LOGOUT]) ok(`${path.basename(p)} 존재`, exists(p));

  const mobile = read(MOBILE);
  const mobileCode = code(mobile);
  const layout = read(LAYOUT) + "\n" + read(SHELL);
  const layoutCode = code(layout);
  const nav = read(NAVLINKS);

  console.log("\n── 모바일 서랍 높이 ──────────────────────────");

  ok("서랍 높이를 dvh(실제 보이는 높이) 로 잡는다",
    /style=\{\{\s*height:\s*"100dvh"\s*\}\}/.test(mobileCode));
  ok("dvh 미지원 브라우저용 대비책(h-screen 또는 inset-y-0)을 남겨 뒀다", /h-screen|inset-y-0/.test(mobileCode));
  ok("bottom-0 으로 높이를 잡지 않는다(이 방식이 원인이었다)",
    !/fixed top-0 left-0 bottom-0/.test(mobileCode));
  ok("서랍이 세로 flex 로 쌓인다", /flex flex-col|open:flex open:flex-col/.test(mobileCode));

  const scrollArea = (source: string) => /className="[^"]*(?=[^"]*\bmin-h-0\b)(?=[^"]*\bflex-1\b)(?=[^"]*\boverflow-y-auto\b)[^"]*"/.test(source);

  console.log("\n── 모바일 서랍 안쪽 배치 ─────────────────────");

  ok("메뉴 영역이 스스로 스크롤한다(min-h-0 + flex-1 + overflow)",
    mobileCode.includes("<SidebarNavLinks") && scrollArea(code(nav)));
  ok("머리말이 줄어들지 않는다(flex-none)",
    /flex-none flex items-center justify-between p-4/.test(mobileCode));
  ok("사용자 정보가 줄어들지 않는다(flex-none)",
    /flex-none px-4 py-3 border-b/.test(mobileCode));
  ok("하단 블록이 줄어들지 않는다(flex-none)",
    /flex-none p-3 border-t border-gray-100 space-y-0\.5/.test(mobileCode));
  ok("하단 블록이 아이폰 홈 인디케이터 자리를 비운다(safe-area)",
    /paddingBottom:\s*"max\(0\.75rem,\s*env\(safe-area-inset-bottom\)\)"/.test(mobileCode));

  console.log("\n── 두 버튼이 실제로 붙어 있는가 ──────────────");

  ok("모바일 — '메인으로' 링크가 있다", mobileCode.includes('home?.href ?? "/?main=1"') && mobileCode.includes("href={homeHref}"));
  ok("모바일 — '메인으로' 글자가 있다", mobile.includes("메인으로"));
  ok("모바일 — 로그아웃 버튼이 있다", /<LogoutButton variant="sidebar"/.test(mobileCode));
  ok("모바일 — 두 버튼이 하단 블록 안에 함께 있다",
    /border-t border-gray-100 space-y-0\.5[\s\S]{0,900}href={homeHref}[\s\S]{0,600}<LogoutButton/.test(mobile));

  console.log("\n── 배경 스크롤 잠금은 원래대로 되돌리는가 ────");

  ok("이전 overflow 값을 기억한다",
    /const prev = document\.body\.style\.overflow/.test(mobileCode));
  ok("정리할 때 기억한 값으로 되돌린다",
    /document\.body\.style\.overflow = prev/.test(mobileCode));
  ok("무조건 빈 값으로 지우지 않는다(모달이 열려 있으면 배경이 스크롤된다)",
    !/document\.body\.style\.overflow = ""/.test(mobileCode));

  console.log("\n── 데스크톱 사이드바도 같은 처방인가 ─────────");

  ok("데스크톱 — dvh 높이", /style=\{\{\s*height:\s*"100dvh"\s*\}\}/.test(layoutCode));
  ok("데스크톱 — h-screen 대비책", /h-screen w-\[260px\]/.test(layoutCode));
  ok("데스크톱 — bottom-0 으로 높이를 잡지 않는다",
    !/fixed left-0 top-0 bottom-0/.test(layoutCode));
  ok("데스크톱 — 하단 블록 flex-none",
    /flex-none p-3 border-t border-gray-100\/80 space-y-0\.5/.test(layoutCode));
  ok("데스크톱 — 하단 블록 safe-area",
    /paddingBottom:\s*"max\(0\.75rem,\s*env\(safe-area-inset-bottom\)\)"/.test(layoutCode));
  ok("데스크톱 — 로고·프로필 flex-none",
    /flex-none px-5 py-4/.test(layoutCode) && /flex-none px-4 py-3\.5/.test(layoutCode));
  ok("데스크톱 — '메인으로' 링크가 있다", /href=\{(mallHome|home)\?\.href \?\? "\/\?main=1"\}/.test(layoutCode));
  ok("데스크톱 — 로그아웃 버튼이 있다", /<LogoutButton variant="sidebar"/.test(layoutCode));
  ok("데스크톱 — 메뉴 영역이 스스로 스크롤한다",
    layoutCode.includes("<SidebarNavLinks") && scrollArea(code(nav)));

  console.log("\n── 다른 기능을 건드리지 않았는가 ─────────────");

  for (const role of ["SUPER_ADMIN", "SELLER", "MIDDLE_ADMIN", "BRAND_ADMIN", "NODE"]) {
    ok(`${role} 메뉴 목록이 그대로 있다`, new RegExp(`${role}:\\s*\\[`).test(layoutCode));
  }
  ok("모바일 서랍이 레이아웃에서 렌더된다", /<MobileSidebar/.test(layoutCode));
  ok("서랍에 메뉴·역할·사용자를 그대로 넘긴다",
    /items=\{items\}/.test(layoutCode) && /roleConfig=\{(\{|role\})/.test(layoutCode) && /user=\{\{/.test(layoutCode));
  ok("인쇄할 때는 사이드바를 숨긴다(print:hidden)",
    (layoutCode.match(/print:hidden/g) || []).length >= 2);
  ok("본문 좌측 여백(lg:ml-[260px])이 그대로다", /lg:ml-\[260px\]/.test(layoutCode));

  ok("로그아웃 버튼의 sidebar 모양이 남아 있다", /variant = "sidebar"/.test(read(LOGOUT)));
  ok("로그아웃은 세션을 끊고 첫 화면으로 보낸다",
    /signOut\(\{ redirect: false \}\)/.test(read(LOGOUT)) && /window\.location\.href/.test(read(LOGOUT)));

  // 대시보드에는 하단 고정 네비가 없어야 한다(있으면 서랍 하단을 덮는다)
  ok("대시보드 레이아웃에 하단 고정 네비가 없다",
    !/MobileNav/.test(layoutCode) && !/FloatingButtons/.test(layoutCode));

  console.log("\n──────────────────────────────────────────────");
  console.log(`결과: 통과 ${pass} / 실패 ${fail}\n`);
  if (fail > 0) process.exit(1);
}

main();
