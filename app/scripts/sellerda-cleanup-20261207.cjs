// 셀러다 오픈 전 정리 (2026-12-07, 대표 승인)
//  1) /sellers 에 보이던 샘플 셀러 6곳 삭제 — 하늘 Pick, 수아 뷰티랩, 지은의 라이프로그, 셀러테스트의 샵, 오른셀러, 테스트 상담사의 점집
//     · 남기는 계정: '셀러다 셀러'(seller@izbeauda.com) 등 @izbeauda.com 계정, 테스트 로그인 버튼 계정(@mall-test.local, test_accounts 표)
//     · 주문·정산·부분취소·추천 커미션·멘토 커미션 등 돈과 연결된 기록이 하나라도 있으면 그 셀러는 지우지 않고 보고만 한다
//     · 셀러별로 한 트랜잭션 — 중간에 하나라도 실패하면 그 셀러는 통째로 되돌린다
//  2) 셀러다 플랫폼 수수료(권한 설정 > 플랫폼 수수료, 부가세 별도)를 5% 로 — 화면에는 부가세 포함 5.5% 로 보인다
//
// 사용법 (app 폴더에서)
//   node scripts/sellerda-cleanup-20261207.cjs          ← 확인만(아무것도 바꾸지 않음)
//   node scripts/sellerda-cleanup-20261207.cjs --apply  ← 실제 삭제·수수료 변경
const path = require("node:path");
// 이 앱은 Prisma Client 를 src/generated/prisma 에 만든다(prisma generate)
const { PrismaClient } = require(path.join(__dirname, "..", "src", "generated", "prisma"));

const APPLY = process.argv.includes("--apply");
const TARGET_SLUGS = ["haneul-pick", "sua-beauty", "jieun-lifestyle", "47lhk", "48lhk", "test-consultant"];
const TARGET_NAMES = ["하늘 Pick", "수아 뷰티랩", "지은의 라이프로그", "셀러테스트의 샵", "오른셀러", "테스트 상담사의 점집"];
const KEEP_EMAIL = /@(izbeauda\.com|mall-test\.local)$/i;
const SELLER_FEE_RATE = 5; // 부가세 별도 % (부가세 포함 5.5%)

const p = new PrismaClient();
const db = p;

async function safeCount(fn) {
  try {
    return await fn();
  } catch (e) {
    return `확인 불가(${String(e.message || e).split("\n")[0].slice(0, 80)})`;
  }
}

async function testAccountIds() {
  try {
    const rows = await p.$queryRawUnsafe("SELECT userId FROM test_accounts");
    return new Set(rows.map((r) => String(r.userId)));
  } catch {
    return new Set();
  }
}

async function main() {
  console.log(APPLY ? "=== 실제 적용(--apply) ===" : "=== 확인만(바꾸지 않음) — 적용하려면 --apply ===");
  const tests = await testAccountIds();

  const sellers = await p.sellerProfile.findMany({
    where: { slug: { in: TARGET_SLUGS } },
    select: { id: true, slug: true, shopName: true, userId: true, user: { select: { id: true, email: true, role: true } } },
  });
  const found = new Set(sellers.map((s) => s.slug));
  for (const slug of TARGET_SLUGS) if (!found.has(slug)) console.log(`- ${slug}: 없음(이미 지워졌거나 주소가 바뀜) → 건너뜀`);

  for (const s of sellers) {
    const label = `${s.shopName} (/shop/${s.slug}, ${s.user?.email ?? "이메일 없음"})`;
    if (!TARGET_NAMES.includes(s.shopName)) {
      console.log(`- ${label}: 샵 이름이 예상과 달라 건너뜀`);
      continue;
    }
    if ((s.user?.email && KEEP_EMAIL.test(s.user.email)) || tests.has(s.userId) || s.user?.role === "SUPER_ADMIN") {
      console.log(`- ${label}: 남기는 계정(오늘 만든 계정·테스트 로그인 계정·관리자) → 건너뜀`);
      continue;
    }
    const uid = s.userId;
    const sid = s.id;
    const blockers = {
      "셀러 주문": await safeCount(() => db.order.count({ where: { sellerId: sid } })),
      "구매자로 낸 주문": await safeCount(() => db.order.count({ where: { userId: uid } })),
      정산: await safeCount(() => db.settlement.count({ where: { sellerId: sid } })),
      부분취소: await safeCount(() => db.partialCancelRequest.count({ where: { sellerId: sid } })),
      "추천 커미션": await safeCount(() => db.referralCommission.count({ where: { sellerId: sid } })),
      "멘토 커미션": await safeCount(() => db.mentorCommission.count({ where: { OR: [{ mentorId: uid }, { menteeId: uid }] } })),
      "수기 정산": await safeCount(() => db.manualSettlement.count({ where: { adminId: uid } })),
      "패키지 발주": await safeCount(() => db.packagePurchaseOrder.count({ where: { recipientId: uid } })),
      "출금 요청": await safeCount(() => db.payoutRequest.count({ where: { sellerId: sid } })),
      "브랜드다 주문": await safeCount(() => db.mallOrder.count({ where: { OR: [{ userId: uid }, { captainSellerId: sid }, { inviterUserId: uid }] } })),
      "브랜드다 출금 요청": await safeCount(() => db.mallPayoutRequest.count({ where: { OR: [{ sellerId: sid }, { userId: uid }] } })),
    };
    const info = {
      콘텐츠: await safeCount(() => db.contentPost.count({ where: { sellerId: sid } })),
      라이브: await safeCount(() => db.liveStream.count({ where: { sellerId: sid } })),
      게임: await safeCount(() => db.game.count({ where: { sellerId: sid } })),
      "샵 상품": await safeCount(() => db.sellerShopProduct.count({ where: { sellerId: sid } })),
      "셀러가 등록한 상품(연결만 끊음)": await safeCount(() => db.product.count({ where: { sellerId: sid } })),
      구독자: await safeCount(() => db.sellerFollower.count({ where: { sellerId: sid } })),
    };
    const blocked = Object.entries(blockers).filter(([, v]) => v !== 0);
    console.log(`- ${label}`);
    console.log(`    돈 관련 기록: ${JSON.stringify(blockers)}`);
    console.log(`    함께 지울 데이터: ${JSON.stringify(info)}`);
    if (blocked.length) {
      console.log(`    → 지우지 않음: ${blocked.map(([k, v]) => `${k} ${v}`).join(", ")}`);
      continue;
    }
    if (!APPLY) {
      console.log("    → 삭제 가능(--apply 때 지움)");
      continue;
    }
    try {
      await p.$transaction(async (tx) => {
        // 다른 사람 데이터는 지우지 않고 연결만 끊는다
        await tx.buyerProfile.updateMany({ where: { primarySellerId: sid }, data: { primarySellerId: null } });
        await tx.buyerProfile.updateMany({ where: { referredBySellerId: sid }, data: { referredBySellerId: null } });
        await tx.product.updateMany({ where: { sellerId: sid }, data: { sellerId: null } });
        await tx.user.updateMany({ where: { mentorId: uid }, data: { mentorId: null } });
        // 이 셀러 것만 지운다(주문·정산이 없는 것을 위에서 확인함)
        await tx.contentPost.deleteMany({ where: { sellerId: sid } });
        await tx.game.deleteMany({ where: { sellerId: sid } });
        await tx.liveStream.deleteMany({ where: { sellerId: sid } });
        await tx.alimtalkAccount.deleteMany({ where: { sellerId: sid } });
        await tx.user.delete({ where: { id: uid } }); // 셀러 프로필과 딸린 기록은 함께 지워진다(Cascade)
      });
      console.log("    → 삭제 완료");
    } catch (e) {
      console.log(`    → 삭제 실패, 이 셀러는 되돌림: ${String(e.message || e).split("\n").slice(-3).join(" ").slice(0, 300)}`);
    }
  }

  // 플랫폼 수수료
  const row = await p.platformFeeSettings.findFirst({ orderBy: { id: "asc" } });
  const before = row ? Number(row.sellerFeeRate) : null;
  console.log(`\n셀러다 플랫폼 수수료(부가세 별도): 지금 ${before == null ? "설정 없음(기본 5%)" : before + "%"} (화면 표시 ${before == null ? 5.5 : Math.round(before * 1.1 * 100) / 100}%)`);
  if (before !== SELLER_FEE_RATE) {
    if (!APPLY) console.log(`  → --apply 때 ${SELLER_FEE_RATE}% (화면 5.5%)로 바꿈`);
    else if (row) {
      await p.platformFeeSettings.update({ where: { id: row.id }, data: { sellerFeeRate: SELLER_FEE_RATE } });
      console.log(`  → ${before}% → ${SELLER_FEE_RATE}% 로 변경 완료 (화면 5.5%)`);
    } else {
      await p.platformFeeSettings.create({ data: { sellerFeeRate: SELLER_FEE_RATE } });
      console.log(`  → ${SELLER_FEE_RATE}% 로 저장 완료 (화면 5.5%)`);
    }
  } else console.log("  → 이미 5%(화면 5.5%)라 그대로 둠");

  // 셀러별 개별 수수료가 5% 가 아닌 셀러(바꾸지 않고 알려만 준다)
  const odd = await p.sellerProfile.findMany({ where: { NOT: { commissionRate: SELLER_FEE_RATE } }, select: { shopName: true, slug: true, commissionRate: true } });
  console.log(`\n개별 수수료가 5% 가 아닌 셀러 ${odd.length}곳${odd.length ? " (바꾸지 않음, 최고관리자 셀러 관리에서 확인)" : ""}`);
  for (const o of odd.slice(0, 50)) console.log(`  - ${o.shopName} (/shop/${o.slug}): ${Number(o.commissionRate)}% (화면 ${Math.round(Number(o.commissionRate) * 1.1 * 100) / 100}%)`);
}

main()
  .catch((e) => {
    console.error("오류:", e.message || e);
    process.exitCode = 1;
  })
  .finally(() => p.$disconnect());
