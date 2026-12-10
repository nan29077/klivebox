// 시뮬레이션·회귀 검사 스크립트 공용 안전장치.
// K 라이브 박스 전용 MariaDB(127.0.0.1:43861, app/.klivebox)의 DB가 아니면 아무것도 하지 않고 멈춘다.
// 같은 PC에 있는 다른 프로젝트의 DB(기본 3306 포트 등)에 시험 데이터가 써지는 일을 막는다.
const raw = process.env.KLIVEBOX_DATABASE_URL || "";
let url;
try {
  url = new URL(raw);
} catch {
  throw new Error("KLIVEBOX_DATABASE_URL 이 필요합니다. (K 라이브 박스 전용 DB 127.0.0.1:43861)");
}
if (!["127.0.0.1", "localhost"].includes(url.hostname) || url.port !== "43861") {
  throw new Error("K 라이브 박스 전용 DB(127.0.0.1:43861)에서만 실행합니다: " + url.hostname + ":" + (url.port || "3306"));
}
module.exports = { databaseUrl: url };
