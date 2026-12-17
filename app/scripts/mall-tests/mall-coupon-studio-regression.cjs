// 실제 DB·인증 공급자·문자 발송 없이 쿠폰 발급/공유 방지/집계를 시뮬레이션한다.
const fs = require("fs"),
  path = require("path"),
  vm = require("vm"),
  assert = require("assert/strict"),
  ts = require("typescript"),
  crypto = require("crypto");
const root = path.resolve(__dirname, "../..");
let checks = 0;
const ok = (v, label) => {
  assert.ok(v, label);
  checks++;
};
function load(file, mocks = {}) {
  const module = { exports: {} };
  const text = ts.transpileModule(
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
    text,
    {
      module,
      exports: module.exports,
      require: (id) =>
        id === "server-only" || id.endsWith(".css")
          ? {}
          : Object.hasOwn(mocks, id)
            ? mocks[id]
            : require(id),
      Date,
      console,
      URL,
      Buffer,
      process: { env: { NODE_ENV: "test" } },
      setTimeout,
      clearTimeout,
    },
    { filename: file },
  );
  return module.exports;
}
const design = load("src/lib/mall/coupon-design.ts");
const rates = load("src/lib/mall/rates.ts"),
  pricing = load("src/lib/mall/pricing.ts", { "./rates": rates });
const accountLabels = load("src/lib/accountLabels.ts"); // 2026-11-26 core.ts 가 계정 문구를 불러오게 된 뒤 맞춤
const core = load("src/lib/mall/core.ts", {
  "@/lib/klivebox/prices": load("src/lib/klivebox/prices.ts", { "@/lib/mall/pricing": pricing }),
  "@/lib/buyerWithdrawal": load("src/lib/buyerWithdrawal.ts"),
  "@/lib/partnerAgency": {},
  "@/lib/mall/linkedStock": {},
  "@/lib/agency": { orderAgencySnapshot: async () => ({ agencyRateSnap: 0 }) },
  "@/lib/accountLabels": accountLabels,
  "@/lib/cardFee": load("src/lib/cardFee.ts"), // 2026-11-30 K 브랜드몰 카드 결제 수수료
  "./brandSplit": { brandSplitSnapshot: async () => ({}) },
  "@/lib/subscription": { syncSubscriptionOnJoin: async () => undefined },
  "./rates": rates,
  "./pricing": pricing,
  "./accounts": {
    sellerAccountType: async () => null,
    accountTablesReady: async () => false,
  },
});
const service = load("src/lib/mall/coupon-studio.ts", {
  "./core": core,
  "./coupon-design": design,
  "./accounts": { getMallAccount: async () => ({ type: "INFLUENCER" }) },
});
let state,
  seq = 0,
  chain = Promise.resolve(),
  txOptions = [];
const clone = (v) => structuredClone(v),
  valueMatch = (value, cond) => {
    if (cond === null) return value == null;
    if (typeof cond !== "object" || cond instanceof Date) return value === cond;
    if ("not" in cond && value === cond.not) return false;
    if ("in" in cond && !cond.in.includes(value)) return false;
    if ("notIn" in cond && cond.notIn.includes(value)) return false;
    if ("gt" in cond && !(value > cond.gt)) return false;
    if ("gte" in cond && !(value >= cond.gte)) return false;
    if ("lte" in cond && !(value <= cond.lte)) return false;
    if ("lt" in cond && !(value < cond.lt)) return false;
    if ("contains" in cond && !String(value).includes(cond.contains))
      return false;
    return true;
  };
const matches = (row, w = {}) =>
  Object.entries(w).every(([k, v]) =>
    k === "OR"
      ? v.some((x) => matches(row, x))
      : k === "AND"
        ? v.every((x) => matches(row, x))
        : k === "NOT"
          ? !matches(row, v)
          : valueMatch(row[k], v),
  );
const find = (list, q) => list.find((r) => matches(r, q.where));
const db = {
  $queryRaw: async (query, userId) => {
    assert.match(query.join("?"), /^SELECT id FROM users .*FOR UPDATE$/);
    return [{ id: userId }];
  },
  setting: {
    findUnique: async (q) => find(state.settings, q) || null,
    findMany: async (q) => state.settings.filter((r) => matches(r, q?.where)),
    create: async (q) => {
      if (state.failDesign && q.data.key.startsWith("mall.coupon.design."))
        throw Error("保存失敗");
      if (state.settings.some((s) => s.key === q.data.key))
        throw Object.assign(Error(), { code: "P2002" });
      state.settings.push(clone(q.data));
      return q.data;
    },
    updateMany: async (q) => {
      const r = find(state.settings, q);
      if (!r) return { count: 0 };
      Object.assign(r, q.data);
      return { count: 1 };
    },
  },
  mallSellerCode: {
    findFirst: async (q) => find(state.codes, q) || null,
    findUnique: async (q) => find(state.codes, q) || null,
    findMany: async (q) => state.codes.filter((r) => matches(r, q.where)),
    count: async (q) => state.codes.filter((r) => matches(r, q.where)).length,
    updateMany: async (q) => {
      const r = find(state.codes, q);
      if (!r) return { count: 0 };
      r.usedCount += q.data.usedCount.increment;
      return { count: 1 };
    },
  },
  mallPersonalInvite: {
    findFirst: async (q) => find(state.invites, q) || null,
    findUnique: async (q) => find(state.invites, q) || null,
    count: async (q) => state.invites.filter((r) => matches(r, q.where)).length,
    findMany: async (q) =>
      state.invites
        .filter((r) => matches(r, q.where))
        .slice(q.skip || 0, (q.skip || 0) + (q.take || 1000)),
    create: async (q) => {
      const r = {
        ...clone(q.data),
        id: "invite-" + ++seq,
        createdAt: new Date(),
        usedAt: null,
        usedByUserId: null,
      };
      state.invites.push(r);
      return r;
    },
    updateMany: async (q) => {
      const rows = state.invites.filter((r) => matches(r, q.where));
      rows.forEach((r) => Object.assign(r, q.data));
      return { count: rows.length };
    },
  },
  mallMember: {
    findUnique: async (q) => find(state.members, q) || null,
    findMany: async (q) => state.members.filter((r) => matches(r, q.where)),
    create: async (q) => {
      if (state.members.some((r) => r.phone === q.data.phone))
        throw Object.assign(Error(), { code: "P2002" });
      state.members.push({ ...q.data, joinedAt: new Date() });
      return q.data;
    },
    update: async (q) => {
      const r = find(state.members, q);
      Object.assign(r, q.data);
      return r;
    },
  },
  user: {
    findUnique: async (q) => ({
      id: q.where.id,
      role: "BUYER",
      sellerProfile: null,
    }),
    findMany: async (q) => state.users.filter((r) => matches(r, q.where)),
  },
  sellerProfile: {
    findUnique: async (q) => find(state.sellers, q) || null,
    findMany: async (q) => state.sellers.filter((r) => matches(r, q.where)),
  },
  mallSellerRate: { findUnique: async () => null },
  mallAccountProfile: {
    findMany: async () => [{ userId: "seller-user", type: "INFLUENCER" }],
  },
  mallOrder: {
    aggregate: async (q) => {
      state.orderQueries.push(q.where);
      const rows = state.orders.filter((r) => matches(r, q.where));
      return {
        _count: rows.length,
        _sum: { finalAmount: rows.reduce((s, r) => s + r.finalAmount, 0) },
      };
    },
  },
  $transaction: async (fn, opts) => {
    let release;
    const prev = chain;
    chain = new Promise((r) => (release = r));
    await prev;
    const before = clone(state);
    if (opts) txOptions.push(opts);
    try {
      return await fn(db);
    } catch (e) {
      state = before;
      throw e;
    } finally {
      release();
    }
  },
};
function reset() {
  state = {
    settings: [],
    codes: [
      {
        id: "code",
        sellerId: "seller",
        code: "MYSHOP",
        name: "초대",
        isActive: true,
        startAt: null,
        endAt: null,
        maxUses: null,
        usedCount: 0,
        createdAt: new Date(),
      },
    ],
    invites: [],
    members: [],
    sellers: [
      {
        id: "seller",
        userId: "seller-user",
        shopName: "테스트 셀렉트",
        user: { name: "테스트 발급자" },
      },
    ],
    users: [{ id: "buyer-a", name: "구매자 A" }],
    orders: [],
    orderQueries: [],
    failDesign: false,
  };
  seq = 0;
  chain = Promise.resolve();
}
const actor = {
  sellerId: "seller",
  userId: "seller-user",
  shopName: "테스트 셀렉트",
};
const input = (patch = {}) => ({
  ...design.DEFAULT_COUPON_DESIGN,
  phone: "01011112222",
  codeId: "code",
  days: 14,
  requestId: crypto.randomUUID(),
  ...patch,
});
const reject = async (fn, label) => {
  await assert.rejects(fn);
  checks++;
};
(async () => {
  reset();
  ok(design.COUPON_TEMPLATES.length === 10, "시안 10종");
  ok(
    new Set(design.COUPON_TEMPLATES.map((t) => t.id)).size === 10,
    "고유 디자인",
  );
  for (const brand of ["K 브랜드몰", "K 브랜드몰"]) {
    const images = [];
    for (const t of design.COUPON_TEMPLATES) {
      const svg = design.couponSvg({
        ...design.DEFAULT_COUPON_DESIGN,
        templateId: t.id,
        brand,
        issuer: "테스트 숍",
        discountRate: 10,
        preview: true,
      });
      ok(
        svg.includes('width="1080"') && svg.includes('height="1440"'),
        "내보내기 크기",
      );
      ok(
        svg.includes(brand) && !svg.includes("undefined"),
        "서비스명과 유효 SVG",
      );
      images.push(svg);
    }
    ok(new Set(images).size === 10, "다른 장식 10종");
  }
  const malicious = design.couponSvg({
    ...design.DEFAULT_COUPON_DESIGN,
    title: "<script>alert(1)</script>",
    message: '"><image href="https://bad"/>',
    footer: "&<",
    brand: "K 브랜드몰",
    issuer: '<img onerror="a">',
    discountRate: 10,
    qrDataUrl: "javascript:alert(1)",
  });
  ok(
    !malicious.includes("<script>") &&
      !malicious.includes('href="https://bad"') &&
      !malicious.includes("javascript:"),
    "SVG 삽입 차단",
  );
  for (const raw of [
    input({ templateId: "bad" }),
    input({ title: "" }),
    input({ title: "가".repeat(33) }),
    input({ message: "가".repeat(101) }),
    input({ footer: "가".repeat(41) }),
  ]) {
    assert.throws(() => design.validateCouponDesign(raw));
    checks++;
  }
  const form = input();
  const made = await service.createDesignCoupon(db, actor, form);
  ok(/^P[A-F0-9]{30}$/.test(made.token), "120비트 암호학적 토큰");
  ok(
    state.invites[0].phone === form.phone &&
      state.invites[0].sellerId === actor.sellerId,
    "수신 번호·발급자 고정",
  );
  ok(state.settings.length === 2, "디자인과 중복 요청 기록 원자 저장");
  ok(
    txOptions.every((o) => o.isolationLevel === "Serializable"),
    "동시 발급 직렬화",
  );
  ok(state.codes[0].usedCount === 0, "발급만으로 선착순 인원 차감 안 함");
  const same = await service.createDesignCoupon(db, actor, form);
  ok(
    same.id === made.id && state.invites.length === 1,
    "응답 유실 후 재시도 중복 발급 방지",
  );
  await reject(
    () =>
      service.createDesignCoupon(db, actor, { ...form, title: "바꾼 제목" }),
    "같은 요청 ID 변조 차단",
  );
  for (const patch of [
    { phone: "123" },
    { days: 0 },
    { days: 31 },
    { days: 1.5 },
    { requestId: "bad" },
    { codeId: "other" },
  ])
    await reject(
      () => service.createDesignCoupon(db, actor, input(patch)),
      "발급 입력 검증",
    );
  await reject(
    () =>
      service.createDesignCoupon(db, { ...actor, sellerId: "other" }, input()),
    "다른 셀러 코드로 발급 차단",
  );
  await reject(
    () => service.createDesignCoupon(db, actor, input()),
    "같은 수신자 중복 미등록 초대 차단",
  );
  const pub = await service.getPublicCoupon(db, made.token);
  ok(
    pub.design.title === form.title && pub.discountRate === 10,
    "공개 쿠폰에 본사 할인 적용",
  );
  ok(
    !JSON.stringify(pub).includes(form.phone) &&
      !JSON.stringify(pub).includes('"code":') &&
      !JSON.stringify(pub).includes("seller-user"),
    "공개 응답에 전화·일반 코드·계정 ID 없음",
  );
  ok(
    (await service.getPublicCoupon(db, "Pbad")) === null,
    "잘못된 공개 토큰 차단",
  );
  await service.recordCouponDelivery(db, "seller", made.id, "LINK_COPIED");
  await Promise.all([
    service.recordCouponDelivery(db, "seller", made.id, "IMAGE_SAVED"),
    service.recordCouponDelivery(db, "seller", made.id, "IMAGE_SAVED"),
  ]);
  let info = await service.listCouponInvites(db, {
    page: 1,
    sellerId: "seller",
  });
  ok(
    info.items[0].delivery.links === 1 && info.items[0].delivery.images === 2,
    "준비 이력 동시 갱신 보존",
  );
  await reject(
    () => service.recordCouponDelivery(db, "other", made.id, "LINK_COPIED"),
    "다른 셀러 기록 수정 차단",
  );
  await reject(
    () => service.recordCouponDelivery(db, "seller", made.id, "BOGUS"),
    "임의 동작 기록 차단",
  );
  const before = clone(state);
  await reject(
    () =>
      core.joinMall(db, "buyer-b", made.token, {
        phone: "01099998888",
        source: "SMS",
      }),
    "A 쿠폰을 전달받은 B의 인증 번호 차단",
  );
  ok(
    state.invites[0].usedAt === null &&
      state.codes[0].usedCount === 0 &&
      state.members.length === 0,
    "다른 수신자 실패 시 초대·인원·회원 불변",
  );
  await reject(
    () => core.joinMall(db, "buyer-a", made.token, null),
    "전화 인증 없는 등록 차단",
  );
  ok(state.invites[0].usedAt === null, "인증 안 하면 토큰 미소진");
  const claim = await Promise.allSettled([
    core.joinMall(db, "buyer-a", made.token, {
      phone: form.phone,
      source: "SMS",
    }),
    core.joinMall(db, "buyer-c", made.token, {
      phone: form.phone,
      source: "SMS",
    }),
  ]);
  ok(
    claim.filter((r) => r.status === "fulfilled").length === 1 &&
      state.members.length === 1,
    "동시 등록 1명만 성공",
  );
  ok(
    state.invites[0].usedByUserId === "buyer-a" &&
      state.codes[0].usedCount === 1,
    "A로 귀속·1회 소진",
  );
  for (const id of ["buyer-b", "buyer-c", "buyer-d", "buyer-e"])
    await reject(
      () =>
        core.joinMall(db, id, made.token, {
          phone: "01099998888",
          source: "SMS",
        }),
      "사용한 쿠폰 B C D E 재사용 차단",
    );
  await reject(
    () => service.revokeDesignCoupon(db, "seller", made.id),
    "등록 완료 쿠폰 회수 차단",
  );
  ok(
    (await service.getPublicCoupon(db, made.token)).status === "USED",
    "공개 사용 완료 상태",
  );
  const usedAt = state.invites[0].usedAt;
  const order = (patch) => ({
    userId: "buyer-a",
    captainSellerId: "seller",
    entryType: "SELLER",
    createdAt: new Date(usedAt.getTime() + 1000),
    paidAt: new Date(),
    status: "PAID",
    finalAmount: 10000,
    ...patch,
  });
  state.orders = [
    order({}),
    order({ finalAmount: 7000, status: "CONFIRMED" }),
    order({ status: "CANCELLED", finalAmount: 3000 }),
    order({ status: "RETURNED", finalAmount: 4000 }),
    order({ status: "PENDING", paidAt: null, finalAmount: 99999 }),
    order({ captainSellerId: "other", finalAmount: 88888 }),
    order({ userId: "other-user", finalAmount: 77777 }),
    order({ createdAt: new Date(usedAt.getTime() - 1000), finalAmount: 66666 }),
  ];
  info = await service.listCouponInvites(db, { page: 1 });
  ok(
    info.items[0].revenue === 17000 && info.items[0].paidOrders === 2,
    "관리자 가입 이후 유효 실결제액",
  );
  ok(
    info.items[0].cancelledAmount === 7000 &&
      info.items[0].cancelledOrders === 2,
    "취소·반품 분리",
  );
  ok(!("token" in info.items[0]), "관리자 분석에 전용 토큰 불필요 노출 없음");
  ok(
    info.items[0].usedByName === "구매자 A" &&
      info.items[0].accountType === "INFLUENCER",
    "발급자 유형·사용 회원 연결",
  );

  db.mallOrder.count = async (q) =>
    state.orders.filter((r) => matches(r, q.where)).length;
  db.mallOrder.findMany = async (q) =>
    state.orders
      .filter((r) => matches(r, q.where))
      .slice(q.skip, q.skip + q.take)
      .map((r, i) => ({ ...r, id: "order-" + i, orderNumber: "TEST-" + i }));
  const detail = await service.couponUsageOrders(db, {
    inviteId: made.id,
    page: 1,
  });
  ok(
    detail.total === 5 &&
      detail.items.some((o) => o.status === "PENDING") &&
      detail.items.some((o) => o.status === "RETURNED"),
    "관리자 주문 상세는 미결제·반품도 표시하되 다른 셀러·등록 전 주문 제외",
  );
  await reject(
    () => service.couponUsageOrders(db, { inviteId: "missing", page: 1 }),
    "없는 발급 주문 조회 차단",
  );
  const csvModule = load("src/components/admin/mall/CouponAnalyticsTab.tsx", {
    "@/lib/accountLabels": { MALL_NAME: "K 브랜드몰" },
    "@/lib/mall/coupon-design": design,
    "./CouponOrderDialog": () => null,
  });
  const csv = csvModule.couponCsv(
    [
      {
        id: "a",
        code: "=1+1",
        name: "초대",
        issuerName: "+formula",
        issuerUserName: "테스트",
        paidOrders: 0,
        revenue: 0,
        cancelledOrders: 0,
        cancelledAmount: 0,
      },
    ],
    true,
  );
  ok(
    csv.startsWith("\uFEFF") &&
      csv.includes("'=1+1") &&
      csv.includes("'+formula"),
    "한글 CSV와 수식 주입 차단",
  );
  const perf = await service.listCodePerformance(db, { page: 1 });
  ok(
    perf.items[0].joined === 1 && perf.items[0].issued === 1,
    "일반 코드와 개인 초대 연결 집계",
  );
  ok(perf.items[0].revenue === 17000, "원본 코드 등록 이후 귀속된 구매만 집계");
  state.members.find(m => m.userId === "buyer-a").captainSellerId = "other";
  const moved = await service.listCodePerformance(db, { page: 1 });
  const codeOrders = await service.couponUsageOrders(db, { codeId: "code", page: 1 });
  ok(moved.items[0].revenue === 17000 && moved.items[0].joined === 1, "셀러 이동 후에도 발급자 과거 매출과 가입 이력 보존");
  ok(codeOrders.total === 5, "원본 코드 상세에서도 가입 전·다른 셀러 주문 제외");
  reset();
  state.failDesign = true;
  await reject(
    () => service.createDesignCoupon(db, actor, input()),
    "디자인 저장 실패",
  );
  ok(!state.invites.length && !state.settings.length, "중간 실패 시 발급 롤백");
  reset();
  state.codes[0].endAt = new Date(Date.now() + 86400000);
  const short = await service.createDesignCoupon(
    db,
    actor,
    input({ days: 30 }),
  );
  ok(
    +short.expiresAt === +state.codes[0].endAt,
    "원본 코드보다 만료 늘리지 않음",
  );
  await reject(
    () => service.revokeDesignCoupon(db, "other", short.id),
    "다른 셀러 쿠폰 회수 차단",
  );
  await service.revokeDesignCoupon(db, "seller", short.id);
  ok(
    (await service.getPublicCoupon(db, short.token)).status === "EXPIRED",
    "미등록 회수는 기존 등록 경로에서도 만료 처리",
  );
  await reject(
    () =>
      core.joinMall(db, "buyer-a", short.token, {
        phone: "01011112222",
        source: "SMS",
      }),
    "회수 쿠폰 등록 차단",
  );
  reset();
  state.codes[0].isActive = false;
  await reject(
    () => service.createDesignCoupon(db, actor, input()),
    "원본 중지 코드 발급 차단",
  );
  reset();
  state.codes[0].maxUses = 1;
  state.codes[0].usedCount = 1;
  await reject(
    () => service.createDesignCoupon(db, actor, input()),
    "원본 수량 소진 코드 발급 차단",
  );
  reset();
  state.members.push({ userId: "old", phone: "01011112222" });
  await reject(
    () => service.createDesignCoupon(db, actor, input()),
    "기존 몰 회원 중복 발급 차단",
  );

  reset();
  const timed = await service.createDesignCoupon(db, actor, input());
  const normalClaim = db.mallPersonalInvite.updateMany;
  db.mallPersonalInvite.updateMany = async (q) => {
    state.invites[0].expiresAt = new Date(Date.now() - 1);
    return normalClaim(q);
  };
  await reject(
    () =>
      core.joinMall(db, "buyer-a", timed.token, {
        phone: "01011112222",
        source: "SMS",
      }),
    "확인 후 소진 직전 만료된 쿠폰 차단",
  );
  ok(
    state.members.length === 0 && state.codes[0].usedCount === 0,
    "늦은 만료 실패 시 회원·선착순 롤백",
  );
  db.mallPersonalInvite.updateMany = normalClaim;
  // API 권한/미리보기 정책은 실제 라우트 함수를 모의 의존성으로 호출한다.
  const response = {
    json: (body, init = {}) => ({
      body,
      status: init.status || 200,
      headers: init.headers,
    }),
  };
  let issuedCalls = 0,
    denied = false;
  const serverMock = {
    requireSeller: async () => {
      if (denied) throw new core.MallError("권한", 403);
      return {
        user: { id: "seller-user" },
        seller: { id: "seller", shopName: "숍" },
      };
    },
    mallDemo: async () => true,
    mallErrorResponse: (e) =>
      response.json({ error: e.message }, { status: e.status || 500 }),
  };
  const api = load("src/app/api/seller/mall/coupon-studio/route.ts", {
    "next/server": { NextResponse: response },
    "@/lib/prisma": { prisma: db },
    "@/lib/mall/server": serverMock,
    "@/lib/mall/core": core,
    "@/lib/hq/readonly": { isReadonlyPreview: () => false },
    "@/lib/mall/preview": { isReadonlyPreview: () => false },
    "@/lib/mall/coupon-studio": {
      ...service,
      createDesignCoupon: async () => {
        issuedCalls++;
      },
    },
  });
  ok(
    (await api.POST({ json: async () => input() })).status === 409 &&
      issuedCalls === 0,
    "미리보기 쓰기 차단",
  );
  denied = true;
  ok(
    (await api.POST({ json: async () => input() })).status === 403,
    "셀러 인증 선행",
  );
  const adminApi = load("src/app/api/admin/mall/coupon-studio/route.ts", {
    "next/server": { NextResponse: response },
    "@/lib/prisma": { prisma: db },
    "@/lib/mall/server": {
      requireSuperAdmin: async () => {
        throw new core.MallError("권한", 403);
      },
      mallErrorResponse: serverMock.mallErrorResponse,
    },
    "@/lib/mall/coupon-studio": service,
  });
  ok(
    (await adminApi.GET({ nextUrl: new URL("https://test/api?view=codes") }))
      .status === 403,
    "최고관리자 전용 분석 권한",
  );
  const joinSource = fs.readFileSync(
    path.join(root, "src/app/api/mall/join/route.ts"),
    "utf8",
  );
  ok(
    joinSource.includes("resolveJoinPhone(user.id)") &&
      !joinSource.includes("body.phone"),
    "등록은 요청 본문 번호 대신 서버 확인 번호 사용",
  );
  fs.mkdirSync(path.join(root, "tmp/coupon-studio"), { recursive: true });
  fs.writeFileSync(
    path.join(root, "tmp/coupon-studio/regression.json"),
    JSON.stringify({ checks, result: "pass", productionDbCalls: 0 }),
  );
  console.log(
    "쿠폰 디자인·발급·타인 재사용 방지·매출 검증 " +
      checks +
      "항목 통과. 운영 DB·외부 발송 호출 없음.",
  );
})().catch((e) => {
  console.error(e);
  process.exitCode = 1;
});
