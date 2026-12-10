// 테스트 계정 바로 로그인 (2026-11-22 회의 결정: 로그인 화면에서 클릭하면 바로 로그인)
// - 2026-11-23 대표 결정: 실서버에서도 버튼이 보이고 클릭하면 그 테스트 계정으로 로그인된다(오픈 전이라 허용).
//   실제 오픈 전에는 최고관리자 스위치로 끄거나, 서버 .env 에 MALL_TEST_ACCOUNTS=0 을 넣어 완전히 막는다.
// - 로컬이 아닌 DB(운영 등)에 만들어지는 테스트 계정은 '보호 모드'(공개 셀러 목록 제외·무작위 코드)로 만든다(testAccounts.ts).
// - test_accounts 표에 등록된 계정만 대상. 최고관리자 계정은 등록·로그인 모두 막는다.
// - 최고관리자 '가입 승인·몰 계정' 화면의 스위치(Setting auth.testLoginEnabled)로 끌 수 있다. 기본 켬.
// - 테스트 계정 주문은 수익·정산을 만들지 않는다(lib/mall/core.ts recordAttribution).
import { prisma } from "@/lib/prisma";
import { accountTablesReady } from "@/lib/mall/accounts";
import { BRAND_ACCOUNTS_ENABLED, BRAND_LABEL, DISTRIBUTOR_LABEL, PARTNER_LABEL } from "@/lib/accountLabels";

export const TEST_LOGIN_SETTING = "auth.testLoginEnabled";

/** K 브랜드몰 개발 미리보기(운영 DB 읽기 전용)인지 — K 라이브 박스에서는 항상 false */
export const readonlyDb = () => false;

export function isSafeTestDatabase(): boolean {
  return process.env.NODE_ENV === "development" && /^mysql:\/\/klivebox:[a-f0-9]+@127\.0\.0\.1:43861\/klivebox_dev$/.test(process.env.KLIVEBOX_DATABASE_URL || "");
}
export const isLocalDatabase = isSafeTestDatabase;
export const testLoginAllowed = () => isSafeTestDatabase() && process.env.MALL_TEST_ACCOUNTS === "1";

/** 최고관리자 스위치 값(서버 환경과 무관) */
export async function testLoginSettingOn(): Promise<boolean> {
  try {
    const row = await prisma.setting.findUnique({ where: { key: TEST_LOGIN_SETTING } });
    return row?.value !== "0";
  } catch {
    return false;
  }
}

export async function testLoginEnabled(): Promise<boolean> {
  if (!testLoginAllowed()) return false;
  try {
    const row = await prisma.setting.findUnique({ where: { key: TEST_LOGIN_SETTING } });
    return row?.value !== "0";
  } catch {
    return false;
  }
}

/**
 * 로그인 화면 테스트 버튼 상태
 *  - 쓸 수 있으면 실서버 포함 버튼이 보인다(ready=true)
 *  - 못 쓰는 이유(DB·표·스위치)는 개발 환경에서만 안내한다. 실서버에서는 방문자에게 서버 사정을 보여 주지 않는다(show=false)
 *  - MALL_TEST_ACCOUNTS=0 으로 막힌 서버는 어디서든 아무것도 안 보인다
 */
export async function testLoginStatus(): Promise<{ show: boolean; ready: boolean; reason: string | null }> {
  const dev = process.env.NODE_ENV !== "production";
  if (!testLoginAllowed()) return { show: false, ready: false, reason: null };
  try {
    // 원시 SQL 대신 일반 조회 — K 브랜드몰 읽기 전용 미리보기(원시 SQL 차단)에서도 확인되게
    await prisma.setting.findFirst({ select: { key: true } });
  } catch {
    return { show: dev, ready: false, reason: "DB 에 연결되지 않아 테스트 계정을 만들 수 없어요. (K 라이브 박스 전용 로컬 DB 연결 확인)" };
  }
  if (!(await accountTablesReady()))
    return { show: dev, ready: false, reason: "DB 에 가입 승인·테스트 계정 표가 아직 없어요. accounts SQL(scripts/sql/*_accounts_20261122.sql)을 먼저 실행해 주세요." };
  if (!(await testLoginSettingOn()))
    return { show: dev, ready: false, reason: "최고관리자 '가입 승인·계정 > 테스트 계정'의 테스트 로그인 스위치가 꺼져 있어요." };
  if (readonlyDb()) {
    const n = await (prisma as any).testAccount.count().catch(() => 0);
    if (!n)
      return {
        show: dev,
        ready: false,
        reason: "K 라이브 박스 전용 로컬 DB를 준비해 주세요.",
      };
  }
  return { show: true, ready: true, reason: null };
}

/**
 * 실서버에서 테스트 버튼으로 로그인할 수 있는 역할 (2026-11-24 대표 결정)
 * 실서버(production)는 캡틴(셀러·인플루언서)·크루(구매자)만. 총판·파트너(중간관리자)·바이어(브랜드사)는
 * 회원 정보 조회·계정 생성 같은 관리 기능이 있어 개발 서버에서만 테스트한다.
 */
export const PROD_TEST_ROLES = ["SELLER", "BUYER"];
export const testRoleAllowedHere = (role: string) => process.env.NODE_ENV !== "production" || PROD_TEST_ROLES.includes(role);

export async function canTestLogin(userId: string): Promise<boolean> {
  if (!(await accountTablesReady()) || !(await testLoginEnabled())) return false;
  try {
    const row = await (prisma as any).testAccount.findUnique({ where: { userId } });
    if (!row) return false;
    const u = await prisma.user.findUnique({ where: { id: userId }, select: { role: true } });
    return Boolean(u && testRoleAllowedHere(u.role));
  } catch {
    return false;
  }
}

export type TestAccountView = { userId: string; label: string; role: string; name: string; roleLabel?: string };

const ROLE_LABEL: Record<string, string> = {
  SELLER: "셀러/인플루언서",
  NODE: DISTRIBUTOR_LABEL,
  MIDDLE_ADMIN: PARTNER_LABEL,
  BRAND_ADMIN: BRAND_LABEL,
  BUYER: "구매자",
};
export function testRoleLabel(role: string) {
  return ROLE_LABEL[role] ?? role;
}

/** 로그인 화면에 보여 줄 테스트 계정(꺼져 있으면 빈 목록) */
export async function listTestAccounts(): Promise<TestAccountView[]> {
  if (!(await accountTablesReady()) || !(await testLoginEnabled())) return [];
  try {
    const rows = await (prisma as any).testAccount.findMany({ orderBy: [{ sortOrder: "asc" }, { createdAt: "asc" }] });
    if (!rows.length) return [];
    const users = await prisma.user.findMany({
      // K 라이브 박스·K 브랜드몰은 브랜드사(바이어) 계정을 쓰지 않는다(2026-11-23) — 예전에 만든 테스트 바이어도 버튼에서 뺀다
      where: { id: { in: rows.map((r: any) => r.userId) }, isActive: true, role: { notIn: BRAND_ACCOUNTS_ENABLED ? ["SUPER_ADMIN"] : ["SUPER_ADMIN", "BRAND_ADMIN"] } },
      select: { id: true, name: true, role: true },
    });
    const map = new Map(users.filter((u) => testRoleAllowedHere(u.role)).map((u) => [u.id, u]));
    // 셀러 역할이라도 '셀러 승인' 전이면 인플루언서, 구매자 역할이라도 신청 대기면 승인 대기로 보여 준다
    const ids = users.map((u) => u.id);
    const profiles = await (prisma as any).mallAccountProfile.findMany({ where: { userId: { in: ids } }, select: { userId: true, type: true, sellerdaEnabled: true } });
    const apps = await (prisma as any).accountApplication.findMany({ where: { userId: { in: ids }, status: "PENDING" }, select: { userId: true } });
    const pmap = new Map<string, any>(profiles.map((p: any) => [p.userId, p]));
    const pending = new Set<string>(apps.map((a: any) => a.userId));
    const label = (u: { id: string; role: string }) => {
      const p = pmap.get(u.id);
      // 몰에서 가입한 셀러(본 사이트 셀러 승인 전) = "인플루언서" → 몰 로그인의 '테스트 셀러' 버튼. 승인된 셀러는 본 사이트 셀러
      if (u.role === "SELLER") return p?.type === "INFLUENCER" && !p.sellerdaEnabled ? "인플루언서" : "셀러";
      if (u.role === "BUYER" && pending.has(u.id)) return "승인 대기";
      return testRoleLabel(u.role);
    };
    return rows
      .filter((r: any) => map.has(r.userId))
      .map((r: any) => {
        const u = map.get(r.userId)!;
        // 총판·파트너·바이어 버튼 이름은 이 서비스 이름으로(같은 DB 를 쓰는 다른 서비스가 만든 이름이 보이지 않게)
        const shown = ["NODE", "MIDDLE_ADMIN", "BRAND_ADMIN"].includes(u.role) ? `테스트 ${testRoleLabel(u.role)}` : r.label;
        return { userId: r.userId, label: shown, role: u.role, name: u.name ?? "", roleLabel: label(u) };
      });
  } catch {
    return [];
  }
}
