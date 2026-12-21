require("../klivebox-sim-guard.cjs");
// 3099 미리보기에서 테스트 파트너·에이전시의 라이브 커머스 화면을 한 번씩 연 뒤 실행
// node --env-file=.env --require=./scripts/klivebox-local-network.cjs scripts/live-tests/fixed-room-sim.cjs
const assert = require("node:assert/strict");
const { randomUUID } = require("node:crypto");
const { setTimeout: wait } = require("node:timers/promises");
const { PrismaClient } = require("../../src/generated/prisma");
const db = new PrismaClient();
const origin = "http://127.0.0.1:3099";
const tag = "room-" + randomUUID();

async function run() {
  const partner = await db.middleAdminProfile.findUniqueOrThrow({ where: { userId: "klb-dev-partner" } });
  const agency = await db.kliveboxAgencyAccount.findUniqueOrThrow({ where: { userId: "klb-dev-agency" } });
  const rooms = [];
  for (const [hostType, hostId] of [["PARTNER", partner.id], ["AGENCY", agency.agencyId]]) {
    const slots = await db.kliveboxLiveChannelSlot.findMany({ where: { hostType, hostId }, orderBy: { slotNo: "asc" } });
    assert.deepEqual(slots.map(s => s.slotNo), [1, 2, 3, 4, 5], hostType + " 테스트 방송실 5개 필요");
    rooms.push(...slots.map(s => s.sellerId));
  }
  assert.equal(new Set(rooms).size, 10);
  assert.equal(await db.liveStream.count({ where: { sellerId: { in: rooms }, status: "LIVE" } }), 0, "테스트 방송실이 사용 중입니다.");

  const check = async expected => {
    // 직접 만든 시험 데이터는 실제 시작 API의 캐시 무효화를 거치지 않는다.
    await wait(1200);
    const codes = await Promise.all(rooms.map(async id => {
      const res = await fetch(origin + "/api/live-room/" + id, { redirect: "error" });
      assert.equal(res.status, 200);
      return (await res.json()).code;
    }));
    assert.deepEqual(codes, expected);
  };
  const code = () => randomUUID().replaceAll("-", "").slice(0, 12);
  const expected = rooms.map(code);
  await db.liveStream.createMany({ data: rooms.map((sellerId, i) => ({
    sellerId, title: tag, shareCode: expected[i], status: "LIVE", startedAt: new Date(),
  })) });
  await check(expected);
  for (const index of [1, 9]) {
    const sellerId = rooms[index];
    const next = await db.liveStream.create({ data: { sellerId, title: tag, shareCode: code() } });
    await check(expected);
    await db.$transaction([
      db.liveStream.update({ where: { shareCode: expected[index], title: tag }, data: { status: "ENDED", endedAt: new Date() } }),
      db.liveStream.update({ where: { id: next.id }, data: { status: "LIVE", startedAt: new Date() } }),
    ]);
    expected[index] = next.shareCode;
    await check(expected);
    await db.liveStream.update({ where: { id: next.id }, data: { status: "ENDED", endedAt: new Date() } });
    await db.liveStream.create({ data: { sellerId, title: tag, shareCode: code() } });
    await check(expected);
  }
  console.log("파트너·에이전시 각 5개 방송실의 독립 전환과 예약·종료 상태 유지 확인");
}

run().finally(async () => {
  await db.liveStream.deleteMany({ where: { title: tag } });
  await db.$disconnect();
}).catch(error => { console.error(error); process.exitCode = 1; });
