require("../klivebox-sim-guard.cjs");
// node --env-file=.env --test scripts/live-tests/live-cron.test.cjs
const { test } = require("node:test");
const assert = require("node:assert/strict");
const { runLiveCron } = require("../klivebox-live-cron.cjs");

const env = { CRON_SECRET: "local-test-only", KLIVEBOX_CRON_PORT: "3210" };

test("자동 종료와 알림톡만 같은 서버의 인증된 경로로 요청한다", async t => {
  const fetch = t.mock.method(globalThis, "fetch", async (url, options) => {
    assert.equal(options.headers.Authorization, "Bearer " + env.CRON_SECRET);
    assert.equal(options.redirect, "error");
    assert.ok(options.signal instanceof AbortSignal);
    if (url === "http://127.0.0.1:3210/api/cron/live-auto-end") {
      return Response.json({ ok: true, checked: 2, ended: [{}], skippedIvs: 0, errors: [] });
    }
    assert.equal(url, "http://127.0.0.1:3210/api/cron/live-notices");
    return Response.json({ ok: true, lives: 1, results: { a: "waiting" }, stuckFailed: 0 });
  });
  assert.match(await runLiveCron("live-auto-end", env), /종료 1건/);
  assert.match(await runLiveCron("live-notices", env), /1개 방송/);
  await assert.rejects(runLiveCron("unknown", env));
  await assert.rejects(runLiveCron("live-auto-end", { ...env, CRON_SECRET: "" }));
  await assert.rejects(runLiveCron("live-notices", { ...env, KLIVEBOX_CRON_PORT: "443/other" }));
  assert.equal(fetch.mock.callCount(), 2);
});

test("HTTP 실패와 방송별 부분 실패를 구분하며 응답 본문을 로그에 노출하지 않는다", async t => {
  let res;
  t.mock.method(globalThis, "fetch", async () => res);
  res = new Response("인증 실패", { status: 401 });
  await assert.rejects(runLiveCron("live-auto-end", env), { message: "HTTP 401" });
  res = Response.json({ ok: true, errors: [{ id: "비공개" }] });
  await assert.rejects(runLiveCron("live-auto-end", env), { message: "방송 종료 처리 오류 1건" });
  res = Response.json({ ok: true, results: { a: "error:비공개", b: { state: "FAILED" } }, stuckFailed: 1 });
  await assert.rejects(runLiveCron("live-notices", env), { message: "발송 처리 오류 2개 방송, 장기 미응답 1건" });
});
