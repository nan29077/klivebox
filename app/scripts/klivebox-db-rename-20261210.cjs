// 1회용 로컬 DB 이름 변경 (2026-12-10)
// 복사해 온 원본 코드의 표·칸 이름을 K 라이브 박스 이름으로 바꾼 뒤, 이미 만들어진 로컬 개발 DB(app/.klivebox)의
// 자료를 지우지 않고 새 이름으로 옮긴다. npm run db:local 이 스키마 비교 전에 자동으로 부른다.
// 옛 이름의 표가 하나도 없으면 아무것도 하지 않는다. 모든 PC의 로컬 DB가 옮겨진 뒤에는 이 파일을 지워도 된다.
// 옛 이름은 글자를 나눠 적어 두었다(전체 검색에서 원본 상호가 다시 잡히지 않게).
const OLD = ["sell", "erda"].join("");
const OLD_HQ = ["iz", "beau"].join("");
const OLD_MALL = ["brand", "da"].join("");
const TABLES = [
  "agency_accounts", "agency_seller_regs", "partner_split", "partner_info", "partner_seller_split", "order_item_split",
  "partner_agencies", "partner_agency_orders", "agency_partners", "live_hosts", "live_host_sellers", "live_channel_slots",
  "live_appearances", "appearance_orders", "settle_rules", "bulk_ships", "agency_payout_requests",
];
const COLUMNS = [
  ["products", OLD_HQ + "CostPrice", "hqCostPrice"],
  ["order_items", OLD_HQ + "CostSnap", "hqCostSnap"],
  ["mall_products", OLD_HQ + "CostPrice", "hqCostPrice"],
  ["mall_orders", OLD_HQ + "RateSnap", "hqRateSnap"],
  ["mall_order_items", OLD_HQ + "CostSnap", "hqCostSnap"],
  ["mall_cs_requests", OLD_HQ + "Ref", "hqRef"],
  ["mall_account_profiles", OLD + "Enabled", "kliveboxEnabled"],
  ["mall_agencies", OLD + "Rate", "kliveboxRate"],
];
// 문자열로 저장된 값(채널·가입 경로·적립금 부담 주체 등)과 문자열 속 옛 이름
const VALUE_MAP = [
  [OLD.toUpperCase(), "KLIVEBOX"],
  [OLD_MALL.toUpperCase(), "BRANDMALL"],
  [OLD_HQ.toUpperCase() + "_SHIPPED", "HQ_SHIPPED"],
  [OLD_HQ.toUpperCase(), "HQ"],
];
const TEXT_MAP = [
  // 설정 키(fee.<옛이름>.categoryRates 등)·이미지 경로(/<옛이름>/…)·저장된 설정 JSON 속 이름
  [OLD_HQ, "hq"],
  [OLD_HQ[0].toUpperCase() + OLD_HQ.slice(1), "Hq"],
  [OLD, "klivebox"],
  [OLD[0].toUpperCase() + OLD.slice(1), "Klivebox"],
  [OLD_MALL, "brandmall"],
  [["이즈뷰", "셀러다"].join(""), "K 라이브 박스"],
  [["셀러", "다"].join(""), "K 라이브 박스"],
  [["브랜드", "다"].join(""), "K 브랜드몰"],
  [["바이", "브릭스"].join(""), "K 브랜드몰"],
  [["셀러", "브릭스"].join(""), "K 라이브 박스"],
];

/** sql(query) 는 결과를 탭 구분 문자열로 돌려주는 함수(klivebox-db.cjs 의 root 접속). */
module.exports = function renameLegacy(sql, db) {
  const q = (s) => s.replace(/'/g, "''");
  const exists = (t) => Number(sql(`SELECT COUNT(*) FROM information_schema.tables WHERE table_schema='${db}' AND table_name='${q(t)}'`)) > 0;
  const legacy = TABLES.filter((t) => exists(OLD + "_" + t));
  const legacyCols = COLUMNS.filter(([t, c]) => Number(sql(`SELECT COUNT(*) FROM information_schema.columns WHERE table_schema='${db}' AND table_name='${t}' AND column_name='${c}'`)) > 0);
  if (!legacy.length && !legacyCols.length) return false;
  for (const t of legacy) {
    const from = OLD + "_" + t, to = "klivebox_" + t;
    if (exists(to)) throw new Error(`로컬 DB에 ${to} 표가 이미 있어 이름을 바꿀 수 없습니다.`);
    sql(`RENAME TABLE \`${db}\`.\`${from}\` TO \`${db}\`.\`${to}\``);
    const idx = sql(`SELECT DISTINCT index_name FROM information_schema.statistics WHERE table_schema='${db}' AND table_name='${to}' AND index_name LIKE '${from}%'`).split("\n").filter(Boolean);
    for (const name of idx) sql(`ALTER TABLE \`${db}\`.\`${to}\` RENAME INDEX \`${name}\` TO \`${"klivebox_" + t + name.slice(from.length)}\``);
  }
  for (const [t, from, to] of legacyCols) sql(`ALTER TABLE \`${db}\`.\`${t}\` RENAME COLUMN \`${from}\` TO \`${to}\``);
  const stmts = [];
  // 문자열 칸의 옛 값·옛 이름을 새 이름으로 (로컬 개발 자료만 대상)
  const cols = sql(`SELECT table_name, column_name, data_type, COALESCE(character_maximum_length,0) FROM information_schema.columns WHERE table_schema='${db}' AND data_type IN ('varchar','char','text','mediumtext','longtext','tinytext')`)
    .split("\n").filter(Boolean).map((l) => l.split("\t"));
  for (const [t, c, , len] of cols) {
    const col = `\`${db}\`.\`${t}\`.\`${c}\``;
    for (const [a, b] of VALUE_MAP) if (!Number(len) || Number(len) >= b.length) stmts.push(`UPDATE \`${db}\`.\`${t}\` SET \`${c}\`='${b}' WHERE BINARY ${col}='${a}'`);
    for (const [a, b] of TEXT_MAP) {
      const set = `REPLACE(\`${c}\`, '${q(a)}', '${q(b)}')`;
      stmts.push(`UPDATE \`${db}\`.\`${t}\` SET \`${c}\`=${set} WHERE INSTR(BINARY ${col}, BINARY '${q(a)}') > 0${Number(len) ? ` AND CHAR_LENGTH(${set}) <= ${Number(len)}` : ""}`);
    }
  }
  // 한 번의 접속으로 묶어 실행한다(Windows에서 접속을 수백 번 여는 시간을 줄인다). 하나라도 실패하면 멈춘다.
  sql("SET NAMES utf8mb4;\n" + stmts.join(";\n") + ";");
  return true;
};
