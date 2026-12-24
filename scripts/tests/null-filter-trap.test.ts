/**
 * NULL 함정 검사 — "비어 있는 값이 조용히 걸러지는" 실수를 막는다
 *
 *   cd app && npx tsx ../scripts/tests/null-filter-trap.test.ts
 *
 * SQL 에서 NULL 은 무엇과 비교해도 참이 아니다. 그래서
 *
 *     NOT: { cancelStatus: "COMPLETED" }        ← 값이 비어 있는 행이 통째로 빠진다
 *     cancelStatus: { not: "COMPLETED" }        ← 마찬가지
 *
 * 처럼 쓰면 "완료가 아닌 것" 을 고르려다 "값이 들어 있으면서 완료가 아닌 것" 만 고르게 된다.
 * 이 앱에서 실제로 네 번 터졌다.
 *   1) 주문서 진행상태 '결제 대기' 필터
 *   2) 관리자 주문서관리 '부분취소완료' 필터 — 늘 0건이었다
 *   3) 품절 대기 재고복원 알림 — 대상이 늘 0건이라 알림이 안 나갔다
 *   4) 계좌 입금 주문서 취소 — "취소됐다" 고 답하면서 실제로는 취소도 재고 복원도 안 됐다
 *
 * 비어 있을 수 있는 칸에 NOT 을 쓸 때는 반드시 NULL 을 함께 챙겨야 한다.
 *
 *     OR: [{ cancelStatus: null }, { NOT: { cancelStatus: "COMPLETED" } }]
 */

import * as fs from "fs";
import * as path from "path";

const APP = path.resolve(__dirname, "../../app");
let pass = 0;
let fail = 0;
function ok(label: string, cond: boolean, detail?: string) {
  if (cond) pass++;
  else { fail++; console.log(`  ✗ ${label}${detail ? `\n      ${detail}` : ""}`); }
}

/** 값이 비어 있을 수 있어(nullable) NOT 을 쓸 때 조심해야 하는 칸들 */
const NULLABLE_COLUMNS = [
  "cancelStatus",
  "paymentStatus",
  "shippingStatus",
  "orderType",
  "status",
  "pgProvider",
  "orderChannel",
];

/** 검사할 파일 — 주문서(SocialOrder) 조건을 만드는 곳 */
const FILES = [
  "src/app/api/admin/social-orders/route.ts",
  "src/app/api/social-orders/route.ts",
  "src/app/api/social-orders/[id]/cancel/route.ts",
  "src/app/api/admin/social-orders/[id]/cancel-process/route.ts",
  "src/lib/quickProductWaiting.ts",
  "src/lib/revenue.ts",
  "src/lib/shippingBundle.ts",
];

/** 주석 줄은 검사 대상이 아니다(설명에 예시로 적어 둔 것까지 잡으면 안 된다) */
function stripComments(src: string): string[] {
  const out: string[] = [];
  let inBlock = false;
  for (const raw of src.split("\n")) {
    const t = raw.trim();
    if (inBlock) { if (t.includes("*/")) inBlock = false; out.push(""); continue; }
    if (t.startsWith("/*")) { if (!t.includes("*/")) inBlock = true; out.push(""); continue; }
    if (t.startsWith("//") || t.startsWith("*")) { out.push(""); continue; }
    out.push(raw);
  }
  return out;
}

function main() {
  console.log("\n── 비어 있는 값을 챙기지 않은 NOT 조건이 있는가 ──\n");

  for (const rel of FILES) {
    const full = path.join(APP, rel);
    if (!fs.existsSync(full)) { ok(`${rel} 존재`, false); continue; }
    const lines = stripComments(fs.readFileSync(full, "utf-8"));

    for (const col of NULLABLE_COLUMNS) {
      // 두 가지 위험한 모양을 찾는다
      const patterns = [
        new RegExp(`NOT:\\s*\\{\\s*${col}\\s*:`),
        new RegExp(`\\b${col}\\s*:\\s*\\{\\s*not\\s*:`),
      ];
      lines.forEach((line, i) => {
        if (!patterns.some((p) => p.test(line))) return;
        // 같은 줄이나 바로 앞 3줄 안에 NULL 을 챙기는 표현이 있으면 안전하다
        const around = lines.slice(Math.max(0, i - 3), i + 2).join("\n");
        const guarded = new RegExp(`\\{\\s*${col}\\s*:\\s*null\\s*\\}`).test(around);
        ok(
          `${path.basename(rel)}:${i + 1} — ${col} 에 NOT 을 쓰면서 NULL 을 챙겼다`,
          guarded,
          guarded
            ? undefined
            : `${line.trim()}\n      → 값이 비어 있는 행이 통째로 빠진다.\n` +
              `        OR: [{ ${col}: null }, { NOT: { ${col}: "..." } }] 로 바꿔야 한다`,
        );
      });
    }
  }

  console.log("\n── 실제로 고친 자리들이 그대로인가 ──\n");

  const admin = fs.readFileSync(
    path.join(APP, "src/app/api/admin/social-orders/route.ts"), "utf-8");
  ok("관리자 '부분취소완료' 필터가 NULL 을 챙긴다",
    /partialCancelRequests[\s\S]{0,400}OR:\s*\[\{\s*cancelStatus:\s*null\s*\}/.test(admin));
  ok("관리자 '결제 대기' 필터가 NULL 을 챙긴다",
    /paymentStatus:\s*null\s*\}/.test(admin) && /status:\s*null\s*\}/.test(admin));

  const waiting = fs.readFileSync(path.join(APP, "src/lib/quickProductWaiting.ts"), "utf-8");
  ok("재고복원 알림 대상이 NULL 을 챙긴다",
    /OR:\s*\[\{\s*cancelStatus:\s*null\s*\}/.test(waiting));
  ok("재고복원 알림의 결제상태 조건도 그대로다",
    /OR:\s*\[\{\s*paymentStatus:\s*null\s*\}/.test(waiting));
  ok("재고복원 알림에서 두 조건이 서로 덮어쓰지 않는다(AND 로 감쌌다)",
    /AND:\s*\[\{\s*OR:\s*\[\{\s*cancelStatus:\s*null\s*\}/.test(waiting));

  const bundle = fs.readFileSync(path.join(APP, "src/lib/shippingBundle.ts"), "utf-8");
  ok("배송비 묶음 조회가 빈 배송상태를 발송 전으로 본다",
    /\{\s*shippingStatus:\s*null\s*\}/.test(bundle));

  console.log("\n──────────────────────────────────────────────");
  console.log(`결과: 통과 ${pass} / 실패 ${fail}\n`);
  if (fail > 0) process.exit(1);
}

main();
