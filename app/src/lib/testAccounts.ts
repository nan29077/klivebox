// 테스트 계정 + 더미 데이터 자동 생성 (2026-11-22, 2026-11-23 소속 구조 개편 반영)
// - testLoginAllowed()(서버 .env 의 MALL_TEST_ACCOUNTS 가 0 이 아닐 때, 실서버 포함)일 때 동작한다. 로컬이 아닌 DB 에서는 보호 모드(비밀번호 없음·테스트 쿠폰 사용 중지·공개 셀러 목록 제외)로 만든다.
// - 몇 번을 불러도 같은 결과(이미 있으면 건너뜀). 가입 신청 계정(인플루언서·바이어)은 실제 흐름(submitApplication → approveApplication)을 그대로 쓴다.
// - 소속 구조: 테스트 총판(15%) → 테스트 파트너(12%) → 테스트 바이어·테스트 인플루언서(10%) / 테스트 총판 → 테스트 셀러(8%)
// - 테스트 계정은 test_accounts 표 + mall_account_profiles.isTest 로 표시되어 수익·정산에서 빠진다.
// - 로컬 DB: 모든 테스트 계정 비밀번호 test1234! (이메일 로그인 확인용)
// - 운영 DB(개발 서버 + MALL_TEST_ACCOUNTS=1)에 만들 때는 실서버 보호를 위해 자동으로:
//   ① 비밀번호 없이 만든다 → 실서버 이메일 로그인 불가(개발 서버 테스트 버튼으로만 로그인)
//   ② 테스트 셀러·인플루언서는 미승인 상태 → 실서버·몰 공개 셀러 목록에 안 나온다
//   ③ 테스트 구매자 가입 후 테스트 쿠폰(TESTINF·TESTSEL)을 사용 중지 → 실제 손님이 그 코드로 가입 불가
//   ④ 테스트 바이어에 실제 몰 상품을 연결하지 않는다
import bcrypt from "bcryptjs";
import { prisma } from "@/lib/prisma";
import { accountTablesReady, newPartnerCode } from "@/lib/mall/accounts";
import { approveApplication, submitApplication } from "@/lib/accountApply";
import { isCodeTaken, joinMall } from "@/lib/mall/core";
import { isSafeTestDatabase, readonlyDb, testLoginAllowed } from "@/lib/testLogin";
import { AGENCY_LABEL, AGENCY_MODE, BRAND_ACCOUNTS_ENABLED, BRAND_LABEL, DISTRIBUTOR_LABEL, PARTNER_ENABLED, PARTNER_LABEL } from "@/lib/accountLabels";
import { agencyTablesReady } from "@/lib/agency";

/** 2026-12-04 테스트 파트너 소속 에이전시 버튼 이름 */
export const PARTNER_AGENCY_TEST_LABEL = "테스트 파트너 소속 에이전시";

const db = prisma as any;
export const TEST_PASSWORD = "test1234!";
const DOMAIN = "mall-test.local";
const BANK = { bankName: "테스트은행", accountNumber: "1002003004000", accountHolder: "테스트" };

type Spec = { key: string; label: string; name: string; phone: string; sort: number };
const SPECS: Record<string, Spec> = {
  distributor: { key: "distributor", label: `테스트 ${DISTRIBUTOR_LABEL}`, name: `테스트 ${DISTRIBUTOR_LABEL}`, phone: "01099990010", sort: 5 },
  partner: { key: "partner", label: `테스트 ${PARTNER_LABEL}`, name: `테스트 ${PARTNER_LABEL}(MCN)`, phone: "01099990011", sort: 10 },
  buyer: { key: "buyer", label: `테스트 ${BRAND_LABEL}`, name: `테스트 ${BRAND_LABEL}`, phone: "01099990014", sort: 15 },
  influencer: { key: "influencer", label: "테스트 인플루언서", name: "테스트 인플루언서", phone: "01099990012", sort: 20 },
  seller: { key: "seller", label: "테스트 셀러", name: "테스트 셀러", phone: "01099990013", sort: 30 },
  member: { key: "member", label: "테스트 구매자(쿠폰 가입)", name: "테스트 구매자", phone: "01099990015", sort: 50 },
  pending: { key: "pending", label: "테스트 신청자(승인 대기)", name: "테스트 신청자", phone: "01099990016", sort: 60 },
  // 2026-11-28 K 라이브 박스: 에이전시 화면(/agency)에 로그인하는 테스트 에이전시 담당자(로컬 DB·K 라이브 박스 전용 개발 DB 만)
  agencyLogin: { key: "agency", label: `테스트 ${AGENCY_LABEL}`, name: `테스트 ${AGENCY_LABEL} 담당자`, phone: "01099990017", sort: 40 },
  // 2026-12-04 K 라이브 박스: 테스트 파트너가 등록한 '파트너 소속 에이전시'(코드 TESTPAGN, 수수료 3%) 로그인 — 로컬 DB·K 라이브 박스 전용 개발 DB 만
  partnerAgencyLogin: { key: "pagency", label: PARTNER_AGENCY_TEST_LABEL, name: `테스트 파트너 소속 ${AGENCY_LABEL} 담당자`, phone: "01099990018", sort: 41 },
};
const emailOf = (key: string) => `test.${key}@${DOMAIN}`;

async function ensureUser(spec: Spec, hash: string | null, role = "BUYER") {
  const email = emailOf(spec.key);
  const found = await prisma.user.findUnique({ where: { email }, select: { id: true, role: true } });
  if (found) return { id: found.id, role: found.role as string, created: false };
  const u = await prisma.user.create({
    data: { email, name: spec.name, password: hash, role, phone: spec.phone, isActive: true } as any,
    select: { id: true, role: true },
  });
  return { id: u.id, role: u.role as string, created: true };
}

async function markTest(userId: string, spec: Spec) {
  await db.testAccount.upsert({ where: { userId }, create: { userId, label: spec.label, sortOrder: spec.sort }, update: { label: spec.label, sortOrder: spec.sort } });
  await db.mallAccountProfile.updateMany({ where: { userId }, data: { isTest: true } });
}

/** 신청 → 승인까지 진행(이미 승인됐으면 건너뜀) */
async function applyAndApprove(userId: string, input: any) {
  const app = await db.accountApplication.findUnique({ where: { userId } });
  if (app?.status === "APPROVED") return;
  if (!app || app.status !== "PENDING") await submitApplication(db, userId, input);
  await approveApplication("test-seed", userId);
}

async function ensureCode(userId: string, code: string, name: string) {
  const sp = await prisma.sellerProfile.findUnique({ where: { userId }, select: { id: true } });
  if (!sp) return;
  if (await db.mallSellerCode.findUnique({ where: { code } })) return;
  if (await isCodeTaken(prisma, code)) return;
  await db.mallSellerCode.create({ data: { sellerId: sp.id, code, name, isCoupon: true } });
}

/** 운영 DB 등 로컬이 아닌 DB 에 만들 때 — 실서버 보호 모드
 *  2026-12-01: 서버·DB 분리 후 K 라이브 박스 전용 개발 DB(KLIVEBOX_OWN_DB=1, 개발 서버만)도 내 컴퓨터 DB 처럼 취급 → 테스트 에이전시·파트너도 만든다 */
const guarded = () => !isSafeTestDatabase();

/** 실서버 보호: 공개 셀러 목록에서 빼기 위해 미승인으로 돌린다 */
async function hideSeller(userId: string) {
  if (!guarded()) return;
  await prisma.sellerProfile.updateMany({ where: { userId }, data: { isApproved: false } });
}

/** 총판·파트너 — 최고관리자가 직접 만드는 계정(가입 신청 없음) */
async function ensureUpline(spec: Spec, hash: string | null, type: "DISTRIBUTOR" | "PARTNER", rate: number, parentUserId: string | null, code: string) {
  const role = type === "DISTRIBUTOR" ? "NODE" : "MIDDLE_ADMIN";
  const u = await ensureUser(spec, hash, role);
  const roleChanged = u.role !== role; // 예전 구조(2026-11-22)로 만든 테스트 계정이면 새 구조로 고친다
  if (roleChanged) await prisma.user.update({ where: { id: u.id }, data: { role } as any });
  if (type === "PARTNER" && !(await db.middleAdminProfile.findUnique({ where: { userId: u.id } })))
    await db.middleAdminProfile.create({ data: { userId: u.id, name: spec.name, contactPhone: spec.phone, isApproved: true } });
  const cur = await db.mallAccountProfile.findUnique({ where: { userId: u.id } });
  // 로컬 DB 에서는 외우기 쉬운 고정 코드, 운영 DB 에서는 무작위 코드
  const fixed = !guarded() && !(await db.mallAccountProfile.findFirst({ where: { partnerCode: code, NOT: { userId: u.id } } })) ? code : null;
  const partnerCode = cur?.partnerCode ?? fixed ?? newPartnerCode();
  const data = { type, parentUserId, commissionRate: rate, canApprove: true, partnerCode };
  if (!cur) await db.mallAccountProfile.create({ data: { userId: u.id, ...data } });
  else if (cur.type !== type || roleChanged) await db.mallAccountProfile.update({ where: { userId: u.id }, data });
  await markTest(u.id, spec);
  return { id: u.id, code: partnerCode as string };
}

/** 예전 구조의 테스트 계정(바이어=중간관리자 등)을 구매자 상태로 되돌려 새 구조로 다시 신청·승인되게 한다 (테스트 계정 전용) */
async function resetOldTestUser(userId: string) {
  await db.accountApplication.deleteMany({ where: { userId } });
  await db.mallAccountProfile.deleteMany({ where: { userId } });
  await db.middleAdminProfile.deleteMany({ where: { userId } }).catch(() => undefined);
  await prisma.user.update({ where: { id: userId }, data: { role: "BUYER" } as any });
}

/** 셀러·인플루언서 개인 수익률(폐쇄몰 셀러별 적립률) — 처음 한 번만 */
async function ensureSellerRate(userId: string, rate: number) {
  const sp = await prisma.sellerProfile.findUnique({ where: { userId }, select: { id: true } });
  if (!sp) return;
  if (await db.mallSellerRate.findUnique({ where: { sellerId: sp.id } })) return;
  await db.mallSellerRate.create({ data: { sellerId: sp.id, commissionRate: rate } });
}

async function run() {
  const hash = guarded() ? null : await bcrypt.hash(TEST_PASSWORD, 10);
  // 혹시 예전에 비밀번호가 들어간 채 만들어졌다면 운영 DB 에서는 비밀번호를 지운다
  if (guarded()) await prisma.user.updateMany({ where: { email: { endsWith: `@${DOMAIN}` } }, data: { password: null } as any });
  const base = (spec: Spec, type: string, data: Record<string, string>, partnerCode: string | null = null) => ({
    type,
    name: spec.name,
    phone: spec.phone,
    email: emailOf(spec.key),
    partnerCode,
    data: { ...data, ...BANK },
  });

  // 1) 총판(최고관리자 직속, 15%) → 2) 파트너(총판 아래, 12%, 승인 권한 켬)
  //    2026-11-24 에이전시 방식: 총판·파트너 테스트 계정은 만들지 않고, 테스트 에이전시(로그인 없음, 코드 TESTAGEN)를 만든다
  const dist = AGENCY_MODE ? { id: "", code: null as string | null } : await ensureUpline(SPECS.distributor, hash, "DISTRIBUTOR", 15, null, "TESTDIST");
  const partner = AGENCY_MODE ? { id: "", code: null as string | null } : await ensureUpline(SPECS.partner, hash, "PARTNER", 12, dist.id, "TESTPART");
  const agencyCode = AGENCY_MODE ? await ensureTestAgency() : null;
  const withAgency = (d: Record<string, string>, occupation: string) => (AGENCY_MODE ? { ...d, occupation, ...(agencyCode ? { agencyCode } : {}) } : d);

  // 3) 바이어(브랜드사) — 파트너 코드로 신청 → 승인, 정산 기준 공급가
  //    K 라이브 박스·K 브랜드몰은 브랜드사 계정을 쓰지 않는다(2026-11-23) → 만들지 않는다(K 라이브 박스·K 브랜드몰만)
  if (BRAND_ACCOUNTS_ENABLED) {
    const buyer = await ensureUser(SPECS.buyer, hash);
    if (buyer.role !== "BUYER" && buyer.role !== "BRAND_ADMIN") await resetOldTestUser(buyer.id);
    await applyAndApprove(buyer.id, base(SPECS.buyer, "BUYER", { brandName: `테스트 ${BRAND_LABEL} 브랜드`, companyName: `테스트 ${BRAND_LABEL} 주식회사`, managerName: "테스트 담당자", mainProducts: "스킨케어" }, partner.code));
    await markTest(buyer.id, SPECS.buyer);
    // 로컬 DB 에서만: 연결 안 된 몰 상품 1개를 테스트 바이어 공급 상품으로 연결
    if (!guarded() && !(await db.mallProductBrand.findFirst({ where: { brandUserId: buyer.id } }))) {
      const linked = (await db.mallProductBrand.findMany({ select: { productId: true } })).map((l: { productId: string }) => l.productId);
      const prod = await db.mallProduct.findFirst({ where: { isActive: true, id: { notIn: linked } }, orderBy: { createdAt: "asc" }, select: { id: true } });
      if (prod) await db.mallProductBrand.create({ data: { productId: prod.id, brandUserId: buyer.id } });
    }
  }

  // 4) 인플루언서(셀러 승인 전 — 몰만 사용) — 파트너 소속 10%, 쿠폰 TESTINF
  const inf = await ensureUser(SPECS.influencer, hash);
  await applyAndApprove(inf.id, base(SPECS.influencer, "INFLUENCER", withAgency({ channelUrl: "https://youtube.com/@test-influencer", channelName: "테스트 인플루언서 채널", subscribers: "12000" }, "인플루언서"), partner.code));
  await markTest(inf.id, SPECS.influencer);
  await hideSeller(inf.id);
  await ensureSellerRate(inf.id, 10);
  await ensureCode(inf.id, "TESTINF", "테스트 인플루언서 쿠폰");

  // 5) 셀러(인플루언서로 가입 → 셀러 승인 완료) — 총판 바로 아래 8%, 쿠폰 TESTSEL
  const seller = await ensureUser(SPECS.seller, hash);
  await applyAndApprove(seller.id, base(SPECS.seller, "INFLUENCER", withAgency({ channelUrl: "https://instagram.com/test-seller", channelName: "테스트 셀러샵", subscribers: "50000" }, "라이브 커머스 셀러"), dist.code));
  await db.mallAccountProfile.updateMany({ where: { userId: seller.id }, data: { kliveboxEnabled: true } });
  await markTest(seller.id, SPECS.seller);
  await hideSeller(seller.id);
  await ensureSellerRate(seller.id, 8);
  await ensureCode(seller.id, "TESTSEL", "테스트 셀러 쿠폰");

  // 6) 구매자 — TESTINF 쿠폰으로 가입한 몰 회원
  const member = await ensureUser(SPECS.member, hash);
  await markTest(member.id, SPECS.member);
  if (!(await db.mallMember.findUnique({ where: { userId: member.id } }))) {
    await joinMall(prisma, member.id, "TESTINF", { phone: SPECS.member.phone, source: "SMS" }).catch((e: unknown) =>
      console.warn("[testAccounts] 구매자 몰 가입 건너뜀:", (e as Error).message),
    );
  }

  // 예전 테스트 바이어 쿠폰(TESTBUY)은 더 이상 쓰지 않는다
  await db.mallSellerCode.updateMany({ where: { code: "TESTBUY" }, data: { isActive: false } });
  // 실서버 보호: 실제 손님이 테스트 쿠폰으로 가입하지 못하게 사용 중지
  if (guarded()) await db.mallSellerCode.updateMany({ where: { code: { in: ["TESTINF", "TESTSEL"] } }, data: { isActive: false } });

  // 7) 승인 대기 신청자 — 총판 코드로 신청(총판·최고관리자 승인 화면 확인용)
  const pending = await ensureUser(SPECS.pending, hash);
  if (!(await db.accountApplication.findUnique({ where: { userId: pending.id } })))
    await submitApplication(db, pending.id, base(SPECS.pending, "INFLUENCER", withAgency({ channelUrl: "https://youtube.com/@test-applicant", channelName: "테스트 신청 채널", subscribers: "3000" }, "인플루언서"), dist.code) as any);
  await markTest(pending.id, SPECS.pending);

  // 8) K 라이브 박스(로컬 DB 만, 2026-11-28): 개발 서버 테스트 로그인 버튼용
  //    - 테스트 파트너: 에이전시 방식에서는 위에서 만들지 않으므로 여기서 승인된 파트너로 만든다(총판 없이)
  //    - 테스트 에이전시 로그인: 테스트 에이전시(TESTAGEN)에 승인된 로그인 계정을 연결
  if (!guarded() && PARTNER_ENABLED && AGENCY_MODE) await ensureUpline(SPECS.partner, hash, "PARTNER", 0, null, "TESTPART");
  if (!guarded() && AGENCY_MODE && agencyCode) await ensureTestAgencyLogin(hash);
  if (!guarded() && PARTNER_ENABLED && AGENCY_MODE) await ensureTestPartnerAgency(hash).catch((e) => console.warn("[testAccounts] 테스트 파트너 소속 에이전시 준비 실패:", (e as Error).message));
}

/** 테스트 파트너 소속 에이전시(코드 TESTPAGN, 3%) + 로그인 — 표가 있을 때만, 로컬 DB·K 라이브 박스 전용 개발 DB 만 (2026-12-04) */
async function ensureTestPartnerAgency(hash: string | null) {
  if (guarded() || !db.kliveboxAgencyPartner || !db.kliveboxAgencyAccount) return;
  try {
    await db.kliveboxAgencyPartner.findFirst({ select: { id: true } });
  } catch {
    return; // 표 없음(SQL 실행 전)
  }
  const partnerUser = await prisma.user.findUnique({ where: { email: `test.${SPECS.partner.key}@${DOMAIN}` }, select: { id: true } });
  const mp = partnerUser ? await db.middleAdminProfile.findUnique({ where: { userId: partnerUser.id }, select: { id: true } }) : null;
  if (!mp) return;
  let ag = await db.mallAgency.findUnique({ where: { code: "TESTPAGN" } }).catch(() => null);
  if (!ag) ag = await db.mallAgency.create({ data: { name: `테스트 파트너 소속 ${AGENCY_LABEL}`, code: "TESTPAGN", managerName: "테스트 담당자", isActive: true, memo: "테스트용(로컬) · 파트너 소속" } });
  if (!(await db.kliveboxAgencyPartner.findUnique({ where: { agencyId_middleAdminId: { agencyId: ag.id, middleAdminId: mp.id } } })))
    await db.kliveboxAgencyPartner.create({ data: { agencyId: ag.id, middleAdminId: mp.id, rate: 3, status: "APPROVED", origin: "PARTNER", isHome: true, requestedBy: "test-seed", decidedAt: new Date(), decidedBy: "test-seed" } });
  const u = await ensureUser(SPECS.partnerAgencyLogin, hash, "BUYER");
  if (!(await db.kliveboxAgencyAccount.findUnique({ where: { agencyId: ag.id } })) && !(await db.kliveboxAgencyAccount.findUnique({ where: { userId: u.id } })))
    await db.kliveboxAgencyAccount.create({ data: { agencyId: ag.id, userId: u.id, status: "APPROVED", decidedAt: new Date(), decidedBy: "test-seed" } });
  await markTest(u.id, SPECS.partnerAgencyLogin);
}

/** 테스트 에이전시(TESTAGEN) 로그인 계정 — 에이전시 로그인 표가 있을 때만, 로컬 DB 만 */
async function ensureTestAgencyLogin(hash: string | null) {
  if (guarded() || !db.kliveboxAgencyAccount) return;
  try {
    await db.kliveboxAgencyAccount.findFirst({ select: { agencyId: true } });
  } catch {
    return; // 표 없음(SQL 실행 전)
  }
  const ag = await db.mallAgency.findUnique({ where: { code: "TESTAGEN" } }).catch(() => null);
  if (!ag) return;
  const u = await ensureUser(SPECS.agencyLogin, hash, "BUYER");
  const link = await db.kliveboxAgencyAccount.findUnique({ where: { agencyId: ag.id } });
  if (!link) {
    if (!(await db.kliveboxAgencyAccount.findUnique({ where: { userId: u.id } })))
      await db.kliveboxAgencyAccount.create({ data: { agencyId: ag.id, userId: u.id, status: "APPROVED", decidedAt: new Date(), decidedBy: "test-seed" } });
  }
  if (!ag.isActive) await db.mallAgency.update({ where: { id: ag.id }, data: { isActive: true } });
  await markTest(u.id, SPECS.agencyLogin);
}

/** 테스트 에이전시(코드 TESTAGEN) — 에이전시 표가 있을 때만. 실서버에서는 만들지 않는다 */
async function ensureTestAgency(): Promise<string | null> {
  if (guarded() || !(await agencyTablesReady())) return null;
  const found = await db.mallAgency.findUnique({ where: { code: "TESTAGEN" } }).catch(() => null);
  if (found) return found.isActive ? "TESTAGEN" : null;
  await db.mallAgency.create({ data: { name: `테스트 ${AGENCY_LABEL}`, code: "TESTAGEN", managerName: "테스트 담당자", memo: "테스트용(로컬)" } });
  return "TESTAGEN";
}

let running: Promise<void> | null = null;
let doneAt = 0;

/** 테스트 계정이 없으면 만든다. 막힌 서버(MALL_TEST_ACCOUNTS=0)·준비 안 된 DB 에서는 아무것도 안 함. 실패해도 화면은 계속 뜬다. */
export async function ensureTestAccounts(): Promise<void> {
  if (!testLoginAllowed() || readonlyDb()) return; // 읽기 전용 미리보기에서는 만들지 않는다(읽기만)
  if (Date.now() - doneAt < 5 * 60_000) return;
  if (!(await accountTablesReady())) return;
  if (!running)
    running = run()
      .then(() => {
        doneAt = Date.now();
      })
      .catch((e) => console.warn("[testAccounts] 테스트 계정 준비 실패:", (e as Error).message))
      .finally(() => {
        running = null;
      });
  await running;
}
