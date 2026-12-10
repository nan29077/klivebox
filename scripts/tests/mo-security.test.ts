/**
 * 수신 엔드포인트 보안 정책 검증
 *   운영: MO_INBOUND_SECRET 없으면 거부 (아무나 방송 채팅에 글을 밀어넣지 못하게)
 *   개발: 시뮬레이션 편의를 위해 허용
 * 실행:  cd app && npx tsx ../scripts/tests/mo-security.test.ts
 */
import { verifyInboundSecret } from "../../app/src/lib/moProvider";

let pass = 0, fail = 0;
const ok = (name: string, cond: boolean) => {
  if (cond) { pass++; console.log(`  ✓ ${name}`); }
  else { fail++; console.log(`  ✗ ${name}`); }
};
const req = (headers: Record<string, string> = {}, url = "https://x.test/api/mo/inbound") =>
  new Request(url, { headers });

const orig = process.env.NODE_ENV;
const setEnv = (v: string) => { (process.env as Record<string, string | undefined>).NODE_ENV = v; };

console.log("\n[시크릿 미설정]");
delete process.env.MO_INBOUND_SECRET;
setEnv("development");
ok("개발환경 → 허용(시뮬레이션 가능)", verifyInboundSecret(req(), {}) === true);
setEnv("production");
ok("운영환경 → 차단 ★보안", verifyInboundSecret(req(), {}) === false);

console.log("\n[시크릿 설정됨 · 운영]");
process.env.MO_INBOUND_SECRET = "s3cret";
ok("헤더 x-mo-secret 일치 → 허용", verifyInboundSecret(req({ "x-mo-secret": "s3cret" }), {}) === true);
ok("Bearer 토큰 일치 → 허용", verifyInboundSecret(req({ authorization: "Bearer s3cret" }), {}) === true);
ok("쿼리스트링 일치 → 허용", verifyInboundSecret(req({}, "https://x.test/api/mo/inbound?secret=s3cret"), {}) === true);
ok("본문 필드 일치 → 허용", verifyInboundSecret(req(), { secret: "s3cret" }) === true);
ok("틀린 값 → 차단", verifyInboundSecret(req({ "x-mo-secret": "wrong" }), {}) === false);
ok("아무것도 없음 → 차단", verifyInboundSecret(req(), {}) === false);

setEnv(orig || "test");
console.log(`\n결과: 통과 ${pass} / 실패 ${fail}\n`);
if (fail > 0) process.exit(1);
