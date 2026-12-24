// 실제 Graph·DB 연결 없이 페이지 단위 실패, 재시도, 저장 위치의 원자성을 검사한다.
const assert = require("node:assert/strict");
const fs = require("node:fs");
const path = require("node:path");
const ts = require("typescript");
function load(name, dependencies, fetch) {
  const file = path.join(__dirname, "../../src/lib/facebook", name + ".ts");
  const compiled = ts.transpileModule(fs.readFileSync(file, "utf8"), { compilerOptions: { module: ts.ModuleKind.CommonJS, target: ts.ScriptTarget.ES2022 } });
  const module = { exports: {} };
  new Function("require", "module", "exports", "fetch", compiled.outputText)(id => {
    if (id === "server-only") return {};
    if (!(id in dependencies)) throw Error("예상 밖 모듈 " + id);
    return dependencies[id];
  }, module, module.exports, fetch);
  return module.exports;
}

async function main() {
  const start = Date.parse("2018-01-10T05:00:00Z");
  const comments = Array.from({ length: 63 }, (_, i) => ({
    id: String(63 - i), message: "댓글", created_time: new Date(start + (63 - i) * 1000).toISOString(),
  }));
  const stored = new Set();
  const row = { videoId: "video", lastCommentAt: new Date(start) };
  let failPage = true, failWrite = false, stale = false, calls = 0;
  const graph = load("graph", {}, async url => {
    const after = new URL(url).searchParams.get("after");
    calls++;
    if (after && failPage) return Response.json({ error: { message: "재시도" } }, { status: 503 });
    return Response.json(after ? { data: comments.slice(49) } : { data: comments.slice(0, 50), paging: { next: "next", cursors: { after: "cursor" } } });
  });
  const db = {
    liveStream: { findUnique: async () => ({ id: "video", platform: "FACEBOOK", status: "LIVE" }) },
    facebookLiveSync: { findUnique: async () => ({ ...row }), updateMany: async () => ({ count: 1 }) },
    $transaction: async fn => {
      let watermark = row.lastCommentAt;
      const result = await fn({
        facebookLiveSync: { updateMany: async ({ data, where }) => {
          assert.equal(where.videoId, "video");
          const current = stale ? new Date(start + 1000) : row.lastCommentAt;
          if (Number(where.lastCommentAt) !== Number(current)) return { count: 0 };
          watermark = data.lastCommentAt;
          return { count: 1 };
        } },
        liveChatMessage: { createMany: async ({ data, skipDuplicates }) => {
          assert.equal(skipDuplicates, true);
          if (failWrite) throw Error("저장 실패");
          const before = stored.size;
          data.forEach(c => stored.add(c.ytMessageId));
          return { count: stored.size - before };
        } },
      });
      row.lastCommentAt = watermark;
      return result;
    },
  };
  const chat = load("chat", {
    "@/lib/prisma": { prisma: db }, "@/lib/hotCache": { invalidateHotCache() {} },
    "@/lib/livePlatform": { FB_MESSAGE_PREFIX: "fb:" },
    "@/lib/facebook/connection": { pageAccessOf: async () => ({ token: "fixture", pageId: "page" }) },
    "@/lib/facebook/graph": graph,
    "@/lib/live/chatPush": { pushLiveChat() {} },
  });
  const sync = () => { globalThis.__fbSyncGate.clear(); return chat.syncFacebookComments("video"); };
  assert.equal((await sync()).skipped, "poll_failed");
  assert.equal(+row.lastCommentAt, start);
  assert.equal(stored.size, 0);
  failPage = false;
  failWrite = true;
  await assert.rejects(sync, /저장 실패/);
  assert.equal(+row.lastCommentAt, start);
  failWrite = false;
  stale = true;
  assert.equal((await sync()).inserted, 0);
  assert.equal(stored.size, 0);
  stale = false;
  assert.equal((await sync()).inserted, 63);
  assert.equal(+row.lastCommentAt, start + 63000);
  assert.equal((await sync()).inserted, 0);
  assert.equal(stored.size, 63);
  assert.ok(calls >= 8);
  stored.clear();
  row.lastCommentAt = null;
  assert.equal((await sync()).inserted, 0);
  assert.equal(+row.lastCommentAt, start + 63000);
  assert.equal((await sync()).inserted, 0);
  assert.equal(stored.size, 0);
  console.log("Facebook 댓글 63건, 다음 페이지 실패·재시도, 중복·오래된 동기화 요청 검증 통과");
}
main().catch(error => { console.error(error); process.exitCode = 1; });
