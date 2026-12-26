// Windows 개발용 독립 MariaDB. 서비스 등록 없이 프로젝트 안에서만 구동한다.
const fs = require("node:fs");
const path = require("node:path");
const crypto = require("node:crypto");
const net = require("node:net");
const { spawn, execFileSync } = require("node:child_process");

const app = path.resolve(__dirname, "..");
const state = path.join(app, ".klivebox");
const data = path.join(state, "mysql");
const secrets = path.join(state, "credentials.json");
const port = 43861;
const bin = process.env.KLIVEBOX_MARIADB_BIN || path.join(process.env.ProgramFiles || "C:/Program Files", "MariaDB 12.3/bin");
const exe = name => path.join(bin, name + ".exe");
const wait = ms => new Promise(resolve => setTimeout(resolve, ms));

async function listening() {
  return new Promise(resolve => {
    const socket = net.connect(port, "127.0.0.1");
    socket.once("connect", () => { socket.destroy(); resolve(true); });
    socket.once("error", () => resolve(false));
  });
}

async function main() {
  if (!fs.existsSync(exe("mariadbd"))) throw new Error("KLIVEBOX_MARIADB_BIN에 MariaDB bin 폴더를 지정해 주세요.");
  fs.mkdirSync(state, { recursive: true });
  if (!fs.existsSync(secrets)) {
    if (fs.existsSync(data) || await listening()) throw new Error("전용 DB 포트 또는 데이터 폴더가 이미 사용 중입니다.");
    const key = () => crypto.randomBytes(32).toString("hex");
    fs.writeFileSync(secrets, JSON.stringify({ root: key(), app: key(), auth: key() }), { flag: "wx", mode: 0o600 });
  }
  const keys = JSON.parse(fs.readFileSync(secrets, "utf8"));
  if (!fs.existsSync(path.join(data, "mysql"))) {
    execFileSync(exe("mariadb-install-db"), ["--datadir=" + data, "--port=" + port, "--password=" + keys.root, "--silent"], { windowsHide: true, stdio: "ignore" });
  }
  const pidFile = path.join(state, "mariadb.pid");
  if ((await listening()) && !fs.existsSync(pidFile)) throw new Error("전용 DB 포트를 다른 프로그램이 사용하고 있습니다.");
  if (!(await listening())) {
    const temp = path.join(state, "temp");
    fs.mkdirSync(temp, { recursive: true });
    const db = spawn(exe("mariadbd"), ["--no-defaults", "--datadir=" + data, "--tmpdir=" + temp, "--pid-file=" + pidFile, "--bind-address=127.0.0.1", "--port=" + port, "--character-set-server=utf8mb4", "--log-error=" + path.join(state, "database.log")], { detached: true, windowsHide: true, stdio: "ignore" });
    db.unref();
    for (let attempt = 0; attempt < 100 && !(await listening()); attempt++) await wait(200);
  }
  const sql = (query, identity = "root", password = keys.root) => {
    const config = path.join(state, "client-" + crypto.randomUUID() + ".cnf");
    fs.writeFileSync(config, "[client]\npassword=" + password + "\n", { mode: 0o600, flag: "wx" });
    try {
      return execFileSync(exe("mariadb"), ["--defaults-file=" + config, "--protocol=tcp", "--host=127.0.0.1", "--port=" + port, "--user=" + identity, "--batch", "--skip-column-names"],
        { windowsHide: true, input: query, encoding: "utf8" }).trim();
    } finally { fs.unlinkSync(config); }
  };
  // 포트뿐 아니라 서버 자체의 데이터 디렉터리도 일치해야 초기화한다.
  const normalize = p => fs.realpathSync(path.resolve(p)).toLowerCase();
  if (normalize(sql("SELECT @@datadir")) !== normalize(data)) throw new Error("전용 데이터 디렉터리가 아닌 DB입니다.");
  sql("CREATE DATABASE IF NOT EXISTS klivebox_dev CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci; CREATE USER IF NOT EXISTS 'klivebox'@'127.0.0.1' IDENTIFIED BY '" + keys.app + "'; GRANT ALL PRIVILEGES ON klivebox_dev.* TO 'klivebox'@'127.0.0.1';");
  const url = "mysql://klivebox:" + keys.app + "@127.0.0.1:" + port + "/klivebox_dev";
  const origin = "http://127.0.0.1:3099";
  fs.writeFileSync(path.join(app, ".env"), [
    "KLIVEBOX_DATABASE_URL=" + url, "AUTH_SECRET=" + keys.auth, "AUTH_URL=" + origin,
    "NEXTAUTH_URL=" + origin, "NEXT_PUBLIC_APP_URL=" + origin, "NEXT_PUBLIC_APP_NAME=K LIVE BOX",
    "AUTH_TRUST_HOST=true", "MALL_TEST_ACCOUNTS=1", "AWS_EC2_METADATA_DISABLED=true", "NEXT_TELEMETRY_DISABLED=1", ""
  ].join("\n"), { mode: 0o600 });
  const cli = require.resolve("prisma/build/index.js");
  const env = { ...process.env, KLIVEBOX_DATABASE_URL: url };
  const run = (args, options = {}) => execFileSync(process.execPath, [cli, ...args], { cwd: app, env, windowsHide: true, ...options });
  const diff = run(["migrate", "diff", "--from-schema-datasource", "prisma/schema.prisma", "--to-schema-datamodel", "prisma/schema.prisma", "--script"], { encoding: "utf8", maxBuffer: 8000000 });
  if (!diff.includes("This is an empty migration")) {
    fs.writeFileSync(path.join(state, "schema-diff.sql"), diff);
    const count = Number(sql("SELECT COUNT(*) FROM information_schema.tables WHERE table_schema='klivebox_dev'", "klivebox", keys.app));
    const normalize = sqlText => sqlText.replace(/^--.*$/gm, "").replace(/\s+/g, " ").trim();
    // 승인된 변경 파일의 문장만으로 이루어진 차이면 적용한다(파일 여러 개가 한꺼번에 밀려 있어도 됨).
    // 승인 목록에 없는 문장이 하나라도 섞이면 적용하지 않고 멈춘다.
    // 두 변경을 함께 받을 때 Prisma가 isPaused와 shareSlogan을 한 ALTER에 묶는다.
    // 비교할 때만 분리해 두 열 모두 승인 SQL과 각각 일치하는지 확인한다.
    const liveAlter = "ALTER TABLE `live_streams` ADD COLUMN ";
    const statements = sqlText => normalize(sqlText).split(";").map(x => x.trim()).filter(Boolean)
      .flatMap(x => x.startsWith(liveAlter)
        ? x.slice(liveAlter.length).split(", ADD COLUMN ").map(column => liveAlter + column)
        : [x]);
    const allowed = new Set(["klivebox-group-start.sql", "klivebox-live-tools.sql", "klivebox-live-commerce.sql", "klivebox-live-share.sql", "klivebox-studio.sql", "klivebox-studio-owner.sql", "klivebox-seller-reviews.sql", "klivebox-live-point-charges.sql", "klivebox-ai-assistant.sql", "klivebox-live-likes.sql"]
      .flatMap(file => statements(fs.readFileSync(path.join(app, "prisma", file), "utf8"))));
    const diffStatements = statements(diff);
    const approved = diffStatements.length && diffStatements.every(x => allowed.has(x)) ? diff : null;
    if (count && approved) {
      sql("USE klivebox_dev;\n" + approved, "klivebox", keys.app);
    } else if (count || !diff.includes("CREATE TABLE") || /^\s*(DROP|TRUNCATE|DELETE|UPDATE)\b/im.test(diff)) {
      throw new Error("기존 DB와 스키마 차이가 있습니다. .klivebox/schema-diff.sql을 확인해 주세요.");
    } else {
      run(["db", "push", "--skip-generate"], { stdio: "inherit" });
    }
  }
  console.log("K 라이브 박스 전용 DB 준비 완료 (127.0.0.1:43861/klivebox_dev)");
}
main().catch(error => { console.error(error.stderr?.toString().trim() || (error.status == null ? error.message : "전용 DB 초기화 실패. .klivebox/database.log와 MariaDB 설치 경로를 확인해 주세요.")); process.exitCode = 1; });
