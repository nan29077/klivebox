// 실행: node scripts/mall-tests/inquiry-concurrency.cjs
// 독립된 서버 프로세스들이 같은 파일에 접수할 때의 Windows 잠금 충돌을 검사한다.
const assert = require("node:assert/strict");
const fs = require("node:fs");
const path = require("node:path");
const os = require("node:os");
const { spawn } = require("node:child_process");
const ts = require("typescript");

function openInbox(file) {
  const source = fs.readFileSync(path.join(__dirname, "../../src/lib/inquiryInbox.ts"), "utf8");
  const { outputText } = ts.transpileModule(source, {
    compilerOptions: { module: ts.ModuleKind.CommonJS, target: ts.ScriptTarget.ES2022, esModuleInterop: true },
  });
  const mod = { exports: {} };
  const dependency = name => (name === "server-only" || name.startsWith("@/") ? {} : require(name));
  new Function("module", "exports", "require", outputText)(mod, mod.exports, dependency);
  return mod.exports.createInquiryInbox(file);
}

function startWorker(file, index) {
  return new Promise((resolve, reject) => {
    const worker = spawn(process.execPath, [__filename, file, String(index)], { windowsHide: true, stdio: "inherit" });
    worker.on("error", reject);
    worker.on("exit", code => code === 0 ? resolve() : reject(Error("접수 프로세스 종료 코드 " + code)));
  });
}

async function main() {
  const [file, index] = process.argv.slice(2);
  if (file) {
    const inbox = openInbox(file);
    await Promise.all(Array.from({ length: 28 }, (_, i) =>
      inbox.mutate(rows => rows.push({ id: index + "-" + i }))));
    return;
  }
  const temp = fs.mkdtempSync(path.join(os.tmpdir(), "mall-inbox-check-"));
  try {
    const filename = path.join(temp, "inquiries.json");
    const inbox = openInbox(filename);
    await inbox.mutate(rows => rows.push({ id: "existing" }));
    const results = await Promise.allSettled([1, 2, 3, 4].map(i => startWorker(filename, i)));
    for (const result of results) if (result.status === "rejected") throw result.reason;
    const saved = await inbox.read();
    assert.equal(saved.length, 113);
    assert.equal(new Set(saved.map(row => row.id)).size, 113);
    await assert.rejects(inbox.mutate(() => { throw Error("쓰기 중단"); }), /쓰기 중단/);
    await inbox.mutate(rows => rows.push({ id: "retry" }));
    assert.equal((await inbox.read()).length, 114);
    console.log("4개 프로세스 동시 문의 112건 보존 및 재시도 통과");
  } finally {
    if (path.dirname(temp) === path.resolve(os.tmpdir()) && path.basename(temp).startsWith("mall-inbox-check-")) {
      fs.rmSync(temp, { recursive: true, force: true });
    }
  }
}
main().catch(error => { console.error(error); process.exitCode = 1; });
