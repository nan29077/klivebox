const fs = require("node:fs");
const path = require("node:path");
const { execFileSync } = require("node:child_process");
const app = path.resolve(__dirname, "..");

function ensurePrismaClient() {
  const generated = path.join(app, "src/generated/prisma");
  // 생성기가 정렬한 공백과 주석은 모델에 영향을 주지 않는다. 따옴표 속 기본값과 URL은 보존한다.
  const schema = file => fs.readFileSync(file, "utf8")
    .replace(/"(?:\\.|[^"\\])*"|\/\/[^\r\n]*/g, part => part.startsWith("//") ? "" : part)
    .replace(/"(?:\\.|[^"\\])*"|\s+/g, part => part.startsWith('"') ? part : " ").trim();
  const hasClient = ["index.js", "index.d.ts", "schema.prisma", "package.json"].every(name => fs.existsSync(path.join(generated, name)));
  if (hasClient && require(path.join(generated, "package.json")).version === require("prisma/package.json").version
    && schema(path.join(app, "prisma/schema.prisma")) === schema(path.join(generated, "schema.prisma"))) return;
  execFileSync(process.execPath, [require.resolve("prisma/build/index.js"), "generate"], {
    cwd: app, stdio: "inherit", windowsHide: true,
    env: { ...process.env, KLIVEBOX_DATABASE_URL: "mysql://generate:only@127.0.0.1:1/offline", PRISMA_GENERATE_SKIP_AUTOINSTALL: "1" },
  });
}

module.exports = { ensurePrismaClient };
if (require.main === module) ensurePrismaClient();
