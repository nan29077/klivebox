// 최종 통합: 실제 DB·외부 발송 없이 Claude 초대 로직과 라이브 진입을 검증한다.
const fs = require("node:fs"),
  vm = require("node:vm"),
  path = require("node:path"),
  assert = require("node:assert/strict"),
  ts = require("typescript");
const root = path.resolve(__dirname, "../..");
let count = 0;
const ok = (v, label) => {
  assert.ok(v, label);
  count++;
};
function load(file, mocks, env = { NODE_ENV: "production" }) {
  const module = { exports: {} };
  const code = ts.transpileModule(
    fs.readFileSync(path.join(root, file), "utf8"),
    {
      compilerOptions: {
        module: ts.ModuleKind.CommonJS,
        target: ts.ScriptTarget.ES2020,
        jsx: ts.JsxEmit.ReactJSX,
        esModuleInterop: true,
      },
    },
  ).outputText;
  vm.runInNewContext(
    code,
    {
      module,
      exports: module.exports,
      require: (id) =>
        id === "server-only" || id.endsWith(".css")
          ? {}
          : Object.hasOwn(mocks, id)
            ? mocks[id]
            : require(id),
      process: { env },
      Date,
      console,
      URL,
      setTimeout,
      clearTimeout,
      setInterval,
      clearInterval,
    },
    { filename: file },
  );
  return module.exports;
}
class MallError extends Error {
  constructor(message, status = 400) {
    super(message);
    this.status = status;
  }
}
const state = {
  readonly: false,
  configured: true,
  code: null,
  last: null,
  template: { tplCode: "TEST_TEMPLATE", enabled: true },
  rows: [],
  members: [],
  sent: [],
  query: null,
  hold: null,
};
const db = {
  sellerFollower: {
    count: async () => 8,
    findMany: async (q) => {
      state.query = q;
      return state.rows;
    },
  },
  mallMember: {
    findMany: async () => state.members.map((userId) => ({ userId })),
  },
  mallSellerCode: {
    findFirst: async (q) => {
      state.codeQuery = q;
      return state.hold ? await state.hold : state.code;
    },
  },
  aligoSendLog: { findFirst: async () => state.last },
  mallPersonalInvite: {
    createMany: async (q) => {
      state.invites = (state.invites || []).concat(q.data);
      return { count: q.data.length };
    },
    deleteMany: async (q) => {
      const drop = new Set(q.where.token.in);
      const before = (state.invites || []).length;
      state.invites = (state.invites || []).filter((r) => !drop.has(r.token));
      state.droppedInvites = (state.droppedInvites || 0) + before - state.invites.length;
      return { count: before - state.invites.length };
    },
  },
  alimtalkTemplateSetting: { findUnique: async () => state.template },
  // 2026-11-24 초대 발송 잠금을 DB(verification_tokens)로 옮긴 뒤 맞춤 — 같은 키가 있으면 P2002
  verificationToken: {
    create: async (q) => {
      state.locks = state.locks || new Set();
      if (state.locks.has(q.data.identifier)) throw Object.assign(new Error("dup"), { code: "P2002" });
      state.locks.add(q.data.identifier);
      return q.data;
    },
    deleteMany: async (q) => {
      if (!q.where.expires) (state.locks || new Set()).delete(q.where.identifier);
      return { count: 0 };
    },
  },
};
const normalizePhone = (p) => (p ? String(p).replace(/[^0-9]/g, "") : "");
const mocks = {
  "@/lib/prisma": { prisma: db },
  "@/lib/aligo": { isAligoConfigured: () => state.configured, normalizePhone },
  "@/lib/alimtalkEngine": {
    sendTemplatedAlimtalk: async (input) => {
      state.sent.push(input);
      if (state.failSend) return { notified: false, reason: "잔액 부족", blockedByBalance: true };
      return {
        notified: true,
        successCount: input.recipients.length,
        failCount: 0,
      };
    },
  },
  "@/lib/izbeau/readonly": { isReadonlyPreview: () => state.readonly },
  "./core": {
    MallError,
    sellerEffectiveRates: async () => ({ discountRate: 15 }),
    randomCode: (len = 8) => "X".repeat(len - 3) + String(Math.floor(Math.random() * 900) + 100),
  },
  "./server": { getMallRates: async () => ({}) },
};
const opts = {
  sellerId: "seller",
  sellerUserId: "self",
  shopName: "검증 샵",
  codeId: "code",
};
const row = (id, phone, name = id) => ({
  buyer: { user: { id, phone, name } },
});
const valid = {
  id: "code",
  code: "TEST2026",
  isActive: true,
  startAt: null,
  endAt: null,
  maxUses: 10,
  usedCount: 2,
};
async function rejects(job, status, label) {
  try {
    await job();
    assert.fail(label);
  } catch (e) {
    ok(e instanceof MallError && e.status === status, label);
  }
}
(async () => {
  const invite = load("src/lib/mall/invite.ts", mocks);
  const now = new Date("2026-11-21T00:00:00Z");
  ok(invite.codeUsable(valid, now).remaining === 8, "사용 가능한 코드 인원");
  ok(
    !invite.codeUsable({ ...valid, isActive: false }, now).ok,
    "중지 코드 차단",
  );
  ok(
    !invite.codeUsable({ ...valid, startAt: new Date("2026-11-22") }, now).ok,
    "사용 전 코드 차단",
  );
  ok(
    !invite.codeUsable({ ...valid, endAt: new Date("2026-11-20") }, now).ok,
    "기간 만료 차단",
  );
  ok(
    !invite.codeUsable({ ...valid, usedCount: 10 }, now).ok,
    "선착순 만료 차단",
  );
  ok(
    invite.codeUsable({ ...valid, maxUses: null }, now).remaining === null,
    "무제한 코드 처리",
  );
  ok(invite.nextAllowedAt(null) === null, "발송 기록 없는 셀러");
  ok(
    invite.nextAllowedAt({ createdAt: new Date() }) instanceof Date,
    "24시간 재발송 제한",
  );
  ok(
    invite.nextAllowedAt({ createdAt: new Date(Date.now() - 25 * 3600000) }) ===
      null,
    "제한 경과 후 허용",
  );
  state.rows = [
    row("self", "01000000000"),
    row("member", "01000000001"),
    row("empty", null),
    row("a", "010-0000-0002"),
    row("b", "01000000002"),
    row("c", "01000000003"),
  ];
  state.members = ["member"];
  const audience = await invite.inviteAudience("seller", "self");
  ok(
    state.query.where.sellerId === "seller" &&
      state.query.where.buyer.liveAlimtalkOptIn === true &&
      state.query.where.buyer.user.isActive === true,
    "해당 셀러의 수신 동의 활성 팔로워만 조회",
  );
  ok(
    audience.optedIn === 5 &&
      audience.alreadyMember === 1 &&
      audience.noPhone === 1,
    "본인·기존 회원·연락처 없음 구분",
  );
  ok(audience.recipients.length === 2, "중복 전화번호 제거");
  state.configured = false;
  ok(!(await invite.inviteTemplateStatus()).ready, "발송 설정 미완료 차단");
  state.configured = true;
  state.template = null;
  ok(!(await invite.inviteTemplateStatus()).ready, "미승인 템플릿 차단");
  state.template = { tplCode: "TEST", enabled: false };
  ok(!(await invite.inviteTemplateStatus()).ready, "비활성 템플릿 차단");
  state.template = { tplCode: "TEST", enabled: true };
  ok((await invite.inviteTemplateStatus()).ready, "승인 연결 템플릿");
  const preview = load("src/lib/mall/invite.ts", mocks, {
    NODE_ENV: "development",
    IZBEAU_LOCAL_PREVIEW: "1",
  });
  await rejects(
    () => preview.sendMallInvite(opts),
    409,
    "미리보기에서 실제 발송 진입 차단",
  );
  state.readonly = true;
  await rejects(
    () => invite.sendMallInvite(opts),
    409,
    "읽기 전용에서 실제 발송 진입 차단",
  );
  state.readonly = false;
  ok(state.sent.length === 0, "차단 환경에서 발송 엔진 미호출");
  state.code = null;
  await rejects(() => invite.sendMallInvite(opts), 404, "없는 셀러 코드 차단");
  state.code = { ...valid, isActive: false };
  await rejects(
    () => invite.sendMallInvite(opts),
    400,
    "사용 불가능 코드 발송 차단",
  );
  state.code = valid;
  state.last = { createdAt: new Date() };
  await rejects(() => invite.sendMallInvite(opts), 429, "24시간 내 발송 차단");
  state.last = null;
  state.rows = [];
  await rejects(() => invite.sendMallInvite(opts), 400, "발송 대상 없음 차단");
  state.rows = [row("a", "01000000002"), row("b", "01000000002")];
  state.members = [];
  const result = await invite.sendMallInvite(opts);
  ok(
    result.notified && result.target === 1 && result.code === "TEST2026",
    "모의 발송 결과와 코드 반환",
  );
  ok(
    state.codeQuery.where.sellerId === "seller" &&
      state.codeQuery.where.id === "code",
    "코드 소유 셀러 검증",
  );
  ok(
    state.sent[0].variables["할인율"] === "15" &&
      state.sent[0].purpose === "MALL_INVITE",
    "셀러 지정 할인과 초대 목적 전달",
  );
  ok(
    state.invites.length === 1 &&
      state.invites[0].phone === "01000000002" &&
      state.invites[0].codeId === "code" &&
      state.invites[0].sellerId === "seller" &&
      /^P/.test(state.invites[0].token) &&
      state.invites[0].expiresAt > new Date(),
    "받는 사람마다 1인 전용 초대(번호·기준 코드·만료) 생성",
  );
  ok(
    state.sent[0].recipientVariables({ phone: "01000000002" })["코드"] ===
      state.invites[0].token,
    "알림톡 버튼·본문 코드는 받는 사람의 1인 초대 토큰",
  );
  state.failSend = true;
  const failed = await invite.sendMallInvite(opts);
  state.failSend = false;
  ok(
    !failed.notified && state.invites.length === 1 && state.droppedInvites === 1,
    "발송 실패(잔액 부족 등)면 만든 1인 초대를 지움",
  );
  let release;
  state.hold = new Promise((r) => (release = r));
  const first = invite.sendMallInvite(opts);
  await rejects(
    () => invite.sendMallInvite(opts),
    409,
    "동일 셀러 동시 발송 차단",
  );
  release(valid);
  await first;
  state.hold = null;
  const grid = load("src/components/mall/MallLiveGrid.tsx", {
    "@/lib/defaults": { pickSellerAvatar: (seed) => `/avatars/test-${String(seed).length}.webp` },
    "./MallLiveShortSwitch": () => React.createElement("nav", { className: "msf-switch" }),
    "next/link": () => null,
  });
  ok(
    grid.mallLiveCardHref({ id: "real", code: "a/b" }, true) ===
      "/mall/live?watch=a%2Fb",
    "회원은 전체 송출 화면",
  );
  ok(
    grid.mallLiveCardHref({ id: "real", code: "native" }, false) ===
      "/live/native",
    "비회원은 셀러 채널",
  );
  ok(
    grid.mallLiveCardHref({ id: "demo-live-1", code: "demo-live-1" }, false) ===
      "/mall/live?watch=demo-live-1",
    "로컬 예시 방송은 미리보기 화면",
  );
  console.log("최종 몰 초대·라이브 진입 검증 통과: " + count + "항목");
  console.log("DB·알림톡 엔진은 모두 모의 객체이며 실제 외부 호출 없음.");
})().catch((e) => {
  console.error(e);
  process.exitCode = 1;
});
