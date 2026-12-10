// 임시 서버와 전환된 서버가 같은 빌드의 HTML·CSS·JS를 제공하는지 검사한다.
const assert = require("node:assert/strict");
const { setTimeout: delay } = require("node:timers/promises");
const [port, buildId] = process.argv.slice(2);
const origin = "http://127.0.0.1:" + port;
async function get(path) {
  const res = await fetch(origin + path, { redirect: "manual", signal: AbortSignal.timeout(15000) });
  assert.equal(res.status, 200, path + " HTTP " + res.status);
  return res;
}
async function verify() {
  const manifest = "/_next/static/" + encodeURIComponent(buildId) + "/_buildManifest.js";
  for (let attempt = 1; ; attempt++) {
    try {
      const res = await get(manifest);
      assert.match(res.headers.get("content-type") || "", /javascript/);
      assert.match(await res.text(), /__BUILD_MANIFEST/);
      break;
    } catch (error) {
      if (attempt >= 30) throw error;
      await delay(500);
    }
  }
  const seen = new Set();
  for (const route of ["/", "/products", "/auth/login", "/mall"]) {
    const html = await (await get(route)).text();
    assert(!html.includes('id="__next_error__"'), route + " 오류 화면");
    const files = [...html.matchAll(/(?:href|src)="(\/_next\/static\/[^"]+)"/g)].map(m => m[1].replace(/&amp;/g, "&"));
    for (const ext of ["css", "js"]) {
      const matches = files.filter(file => new URL(file, origin).pathname.endsWith("." + ext));
      assert(matches.length, route + " ." + ext + " 참조 없음");
      for (const file of matches) {
        if (seen.has(file)) continue;
        const res = await get(file);
        assert.match(res.headers.get("content-type") || "", ext === "css" ? /text\/css/ : /javascript/);
        assert((await res.arrayBuffer()).byteLength, file + " 비어 있음");
        seen.add(file);
      }
    }
  }
  console.log("셀러다 4개 화면 및 정적 파일 " + seen.size + "개 검증 완료");
}
verify().catch(error => { console.error(error.message); process.exitCode = 1; });
