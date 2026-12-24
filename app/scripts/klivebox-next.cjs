const fs = require("node:fs");
const path = require("node:path");
const { parseEnv } = require("node:util");
const { spawnSync } = require("node:child_process");

const root = path.resolve(__dirname, "..");
const mode = process.argv[2] || "dev";
if (!["dev", "build", "start"].includes(mode)) throw new Error("실행 모드를 확인해 주세요.");
const { KLIVEBOX_DATABASE_URL, AUTH_SECRET } = parseEnv(fs.readFileSync(path.join(root, ".env"), "utf8"));
if (!/^mysql:\/\/klivebox:[a-f0-9]+@127\.0\.0\.1:43861\/klivebox_dev$/.test(KLIVEBOX_DATABASE_URL || "") || !AUTH_SECRET) {
  throw new Error("먼저 npm run db:local 로 K 라이브 박스 전용 DB를 준비해 주세요.");
}
const system = Object.fromEntries(Object.entries(process.env).filter(([key]) =>
  /^(PATH|PATHEXT|SYSTEMROOT|WINDIR|COMSPEC|TEMP|TMP|HOME|USERPROFILE|APPDATA|LOCALAPPDATA|ProgramFiles|ProgramFiles\(x86\)|SystemDrive|NUMBER_OF_PROCESSORS)$/i.test(key)));
const env = {
  ...system, KLIVEBOX_DATABASE_URL, AUTH_SECRET, NODE_ENV: mode === "dev" ? "development" : "production", NEXT_TELEMETRY_DISABLED: "1",
  KLIVEBOX_BUILD_LOW_MEMORY: mode === "build" ? "1" : "0",
  AWS_EC2_METADATA_DISABLED: "true", AWS_CONFIG_FILE: path.join(root, ".klivebox", "no-aws-config"),
  AWS_SHARED_CREDENTIALS_FILE: path.join(root, ".klivebox", "no-aws-credentials"),
  NODE_OPTIONS: '--max-old-space-size=8192 --require "' + path.join(__dirname, "klivebox-local-network.cjs").split(path.sep).join("/") + '"'
};
if (process.platform === "win32") {
  env.NODE_OPTIONS += ' --require "' + path.join(__dirname, "klivebox-og-windows.cjs").replaceAll("\\", "/") + '"';
}
if (mode === "build" && process.platform === "win32") {
  // Prisma의 ~ 경로를 분석할 때 파일 추적기가 사용자 홈 전체와 접근 제한된 연결 폴더를 훑지 않게 한다.
  const buildHome = path.join(root, ".next-klivebox", "cache", "build-home");
  fs.mkdirSync(buildHome, { recursive: true });
  env.USERPROFILE = buildHome;
  env.HOME = buildHome;
}
const args = mode === "build" ? ["build"] : [mode, "-H", "127.0.0.1", "-p", "3099"];
const result = spawnSync(process.execPath, [require.resolve("next/dist/bin/next"), ...args], { cwd: root, env, stdio: "inherit", windowsHide: true });
process.exitCode = result.status ?? 1;
