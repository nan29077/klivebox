// 실행: node scripts/mall-tests/mall-ui-regression.cjs
// 운영 DB·PG·외부 메시지를 사용하지 않는 문의/자체 송출 회귀 검사.
const fs = require("node:fs"),
  fsp = require("node:fs/promises"),
  path = require("node:path"),
  vm = require("node:vm"),
  assert = require("node:assert/strict");
const ts = require("typescript"),
  React = require("react"),
  { renderToStaticMarkup } = require("react-dom/server"),
  { NextRequest } = require("next/server");
const app = path.resolve(__dirname, "../..");
let checks = 0;
const check = (v, m) => {
  assert.ok(v, m);
  checks++;
};
function load(name, mocks = {}) {
  const file = path.join(app, name),
    code = ts.transpileModule(fs.readFileSync(file, "utf8"), {
      compilerOptions: {
        target: ts.ScriptTarget.ES2020,
        module: ts.ModuleKind.CommonJS,
        jsx: ts.JsxEmit.ReactJSX,
        esModuleInterop: true,
      },
    }).outputText;
  const module = { exports: {} };
  const context = {
    module,
    exports: module.exports,
    require: (id) => {
      if (id === "server-only") return {};
      if (Object.hasOwn(mocks, id)) return mocks[id];
      return require(id);
    },
    process,
    Buffer,
    URL,
    Request,
    Response,
    Headers,
    AbortController,
    Blob,
    setTimeout,
    clearTimeout,
    setInterval,
    clearInterval,
    console,
  };
  vm.runInNewContext(code, context, { filename: file });
  return module.exports;
}
(async () => {
  const clean = load("src/lib/mall/inquiries.ts");
  const valid = {
    topic: "DELIVERY",
    name: "회귀 검사",
    email: "qa@example.invalid",
    message: "배송 문의 검증입니다.",
    privacyAgreed: true,
    orderNumber: "KB-TEST-01",
  };
  check(
    Object.keys(clean.validateMallInquiry(valid).errors).length === 0,
    "정상 문의 검증",
  );
  check(
    !!clean.validateMallInquiry({ ...valid, email: "wrong" }).errors.email,
    "이메일 형식 검증",
  );
  check(
    !!clean.validateMallInquiry({ ...valid, privacyAgreed: false }).errors
      .privacyAgreed,
    "개인정보 동의 필수",
  );
  check(
    !!clean.validateMallInquiry({ ...valid, topic: "__proto__" }).errors.topic,
    "허용된 문의 유형만 사용",
  );
  check(
    !!clean.validateMallInquiry({ ...valid, message: "x" }).errors.message,
    "빈 내용성 문의 방지",
  );
  check(
    !!clean.validateMallInquiry({ ...valid, orderNumber: "<bad>" }).errors
      .orderNumber,
    "주문번호 형식 검증",
  );
  const box = load("src/lib/inquiryInbox.ts", {
    "@/lib/hq/readonly": { isReadonlyPreview: () => true },
  });
  const folder = path.join(app, "tmp/mall-ui/regression-" + Date.now());
  await fsp.mkdir(folder, { recursive: true });
  const repo = box.createInquiryInbox(path.join(folder, "inquiries.json"));
  const legacy = {
    id: "legacy",
    name: "기존 문의",
    email: "legacy@example.invalid",
    category: "일반",
    message: "기존 내역",
    reply: null,
    status: "pending",
    createdAt: new Date().toISOString(),
    via: "MAIN",
  };
  await repo.mutate((list) => {
    list.push(legacy);
  });
  await Promise.all(
    Array.from({ length: 64 }, (_, i) =>
      box.createInquiryInbox(path.join(folder, "inquiries.json")).mutate((list) => {
        list.push({ ...legacy, id: "parallel-" + i, via: "MALL" });
      }),
    ),
  );
  check(
    new Set((await repo.read()).map(row => row.id)).size === 65,
    "동시 접수에서 기존 문의와 신규 문의 모두 보존",
  );
  let actor = null;
  const api = load("src/app/api/mall/inquiries/route.ts", {
    "@/lib/notifications": { notifyAdmins: async () => {} },
    "@/lib/inquiryInbox": { ...box, inquiryInbox: () => repo },
    "@/lib/mall/inquiries": clean,
    "@/lib/inquirySource": {
      cleanPagePath: (v) =>
        typeof v === "string" && v.startsWith("/") ? v.split(/[?#]/)[0] : null,
    },
    "@/lib/mall/server": { getSessionUser: async () => actor },
    "@/lib/hq/readonly": { isReadonlyPreview: () => true },
  });
  const request = (url, method = "GET", body, headers = {}) =>
    new NextRequest("http://localhost" + url, {
      method,
      headers: { "Content-Type": "application/json", ...headers },
      ...(body ? { body: JSON.stringify(body) } : {}),
    });
  let r = await api.POST(
    request("/api/mall/inquiries", "POST", {
      ...valid,
      pagePath: "/mall/products/d1?secret=remove",
      userId: "forged",
    }),
  );
  const created = await r.json();
  check(r.status === 201 && created.preview === true, "미리보기 문의 접수");
  check(
    /^[A-Za-z0-9_-]{32,96}$/.test(created.receiptToken),
    "비회원 접수 토큰",
  );
  let stored = (await repo.read()).find((i) => i.id === created.id);
  check(
    stored.via === "MALL" && stored.userId === null,
    "접수 경로와 서버 인증 정보만 저장",
  );
  check(stored.pagePath === "/mall/products/d1", "페이지 경로의 쿼리 제거");
  check(
    stored.receiptHash !== created.receiptToken &&
      stored.receiptHash.length === 64,
    "접수 토큰의 원문을 파일에 저장하지 않음",
  );
  r = await api.GET(
    request("/api/mall/inquiries?id=" + created.id, "GET", null, {
      "x-inquiry-receipt": created.receiptToken,
    }),
  );
  check(
    r.status === 200 && (await r.json()).inquiries.length === 1,
    "올바른 접수 토큰으로 본인 문의 조회",
  );
  r = await api.GET(request("/api/mall/inquiries?id=" + created.id));
  check(r.status === 401, "토큰 없는 비회원 조회 차단");
  r = await api.GET(
    request("/api/mall/inquiries?id=" + created.id, "GET", null, {
      "x-inquiry-receipt": "x".repeat(32),
    }),
  );
  check(r.status === 401, "다른 접수 토큰 조회 차단");
  r = await api.GET(request("/api/mall/inquiries"));
  check(r.status === 401, "로그인 없는 전체 문의 목록 차단");
  actor = {
    id: "member-1",
    name: "회원",
    email: "member@example.invalid",
    role: "BUYER",
  };
  r = await api.POST(
    request("/api/mall/inquiries", "POST", {
      ...valid,
      email: "member@example.invalid",
      userId: "forged",
    }),
  );
  const memberTicket = await r.json();
  check(r.status === 201, "회원 문의 접수");
  stored = (await repo.read()).find((i) => i.id === memberTicket.id);
  check(stored.userId === "member-1", "요청 본문의 userId를 신뢰하지 않음");
  r = await api.GET(request("/api/mall/inquiries"));
  let own = await r.json();
  check(
    own.inquiries.length === 1 && own.inquiries[0].id === memberTicket.id,
    "현재 계정의 폐쇄몰 문의만 조회",
  );
  actor = { ...actor, id: "member-2" };
  r = await api.GET(request("/api/mall/inquiries"));
  check((await r.json()).inquiries.length === 0, "다른 계정 문의 노출 차단");
  const admin = load("src/app/api/public/inquiry/route.ts", {
    "@/lib/notifications": { createNotification: async () => {}, notifyAdmins: async () => {} },
    "@/lib/hq/readonly": { isReadonlyPreview: () => true },
    "@/lib/auth": { auth: async () => (actor ? { user: actor } : null) },
    "@/lib/prisma": {
      prisma: { sellerProfile: { findUnique: async () => null } },
    },
    "@/lib/inquirySource": {
      cleanPagePath: (v) => v ?? null,
      cleanShopSlug: () => null,
    },
    "@/lib/inquiryInbox": { ...box, inquiryInbox: () => repo },
  });
  r = await admin.GET(request("/api/public/inquiry"));
  check(r.status === 403, "구매자 관리자 문의 조회 차단");
  r = await admin.PATCH(
    request("/api/public/inquiry", "PATCH", { id: created.id, reply: "답변" }),
  );
  check(r.status === 403, "구매자 답변 작성 차단");
  actor = {
    id: "admin",
    name: "관리자",
    email: "admin@example.invalid",
    role: "SUPER_ADMIN",
  };
  r = await admin.GET(request("/api/public/inquiry"));
  const list = await r.json();
  check(
    r.status === 200 && list.some((i) => i.via === "MALL"),
    "최고관리자 기존 문의함에 폐쇄몰 접수 연결",
  );
  check(
    !JSON.stringify(list).includes("receiptHash") &&
      !JSON.stringify(list).includes(created.receiptToken),
    "관리자 응답에서도 접수 비밀값 제외",
  );
  r = await admin.PATCH(
    request("/api/public/inquiry", "PATCH", {
      id: created.id,
      reply: "배송 안내 첫 답변",
    }),
  );
  check(r.status === 200, "최고관리자 답변 저장");
  await admin.PATCH(
    request("/api/public/inquiry", "PATCH", {
      id: created.id,
      reply: "추가 안내",
    }),
  );
  r = await api.GET(
    request("/api/mall/inquiries?id=" + created.id, "GET", null, {
      "x-inquiry-receipt": created.receiptToken,
    }),
  );
  own = (await r.json()).inquiries[0];
  check(
    own.status === "replied" &&
      own.reply.includes("첫 답변") &&
      own.reply.includes("추가 안내"),
    "고객에게 누적 답변과 완료 상태 표시",
  );
  check(
    !("email" in own) && !("receiptHash" in own) && !("userId" in own),
    "고객 답변 조회의 최소 필드",
  );
  check(
    (await repo.read()).some(
      (i) => i.id === "legacy" && i.message === "기존 내역",
    ),
    "기존 1:1 문의 보존",
  );
  const nav = load("src/lib/mall/live-types.ts");
  check(nav.nextLiveIndex(0, -1, 3) === 2, "PC 이전 라이브 순환");
  check(nav.nextLiveIndex(2, 1, 3) === 0, "PC 다음 라이브 순환");
  check(nav.nextLiveIndex(0, 1, 0) === 0, "빈 라이브 목록 처리");
  check(
    nav.swipeLiveDirection({ x: 0, y: 200 }, { x: 5, y: 80 }) === 1,
    "모바일 위로 넘겨 다음 방송",
  );
  check(
    nav.swipeLiveDirection({ x: 0, y: 80 }, { x: 5, y: 200 }) === -1,
    "모바일 아래로 넘겨 이전 방송",
  );
  check(
    nav.swipeLiveDirection({ x: 0, y: 0 }, { x: 150, y: 100 }) === 0,
    "수평 드래그를 방송 전환에서 제외",
  );
  check(
    nav.swipeLiveDirection({ x: 0, y: 0 }, { x: 0, y: 40 }) === 0,
    "짧은 터치를 방송 전환에서 제외",
  );
  let query;
  const row = {
    id: "live-one",
    shareCode: "code-one",
    title: "자체 송출 테스트",
    description: "설명",
    thumbnailImage: null,
    startedAt: new Date(),
    viewerCount: 2,
    _count: { products: 1 },
    streamKey: "SYNTHETIC_DO_NOT_EXPOSE",
    rtmpUrl: "SYNTHETIC_PRIVATE_INGEST",
    seller: {
      shopName: "테스트 셀러",
      slug: "test",
      shopLogo: null,
      shopBanner: null,
      category: "뷰티",
      ivsPlaybackUrl: "https://example.invalid/ivs.m3u8",
      user: { avatar: null },
    },
    products: [
      {
        livePrice: 12000,
        product: {
          id: "p1",
          name: "테스트 상품",
          thumbnail: null,
          basePrice: 15000,
        },
      },
    ],
  };
  const live = load("src/lib/mall/live.ts", {
    "@/lib/prisma": {
      prisma: {
        liveStream: {
          findMany: async (args) => {
            query = args;
            return [row];
          },
        },
      },
    },
    "@/lib/liveChannel": { channelLiveInfo: async () => new Map() },
    "./server": { mallCatalogDemo: async () => false },
    "@/lib/live/price": load("src/lib/live/price.ts", { "@/lib/shortform/pricing": load("src/lib/shortform/pricing.ts") }),
    "@/lib/hotCache": { hotCached: async (_key, _ttl, fn) => fn() },
    "@/lib/sellerLive": { sellerProfileImage: () => null },
    "@/lib/hq/readonly": { isReadonlyPreview: () => true },
    "@/lib/ivsRatesShared": { IVS_PLATFORM: "IVS" },
    // 미리보기 예시 라이브(Claude 추가)는 이 검사에서 끈다
    "./live-demo": { demoLives: () => [], isLiveDemoEnabled: () => false },
  });
  const feed = await live.getMallLiveFeed();
  check(
    query.where.platform === "IVS" && query.where.status === "LIVE",
    "자체 송출 중인 LIVE만 조회",
  );
  check(
    !query.select.streamKey &&
      !query.select.rtmpUrl &&
      !query.select.seller.select.ivsStreamKey,
    "송출 비밀값을 DB 조회에서 제외",
  );
  check(
    feed.lives.length === 1 && feed.lives[0].products[0].price === 12000,
    "공개 라이브와 방송 상품 가격 직렬화",
  );
  check(
    !JSON.stringify(feed).includes("SYNTHETIC"),
    "라이브 응답에서 송출 키·인제스트 정보 제외",
  );
  const Link = ({ href, children, ...props }) =>
    React.createElement("a", { ...props, href }, children);
  const hub = load("src/components/mall/MallLiveHub.tsx", {
    "@/lib/defaults": { pickSellerAvatar: (seed) => `/avatars/test-${String(seed).length}.webp` },
    "./MallLiveShortSwitch": () => React.createElement("nav", { className: "msf-switch" }),
    "next/link": Link,
    "@/components/live/IvsPlayer": {
      __esModule: true,
      default: () => React.createElement("video"),
    },
    "./MallLogo": () => React.createElement("img", { alt: "K 브랜드몰" }),
    "./ProductCard": () => React.createElement("article"),
    "./MallDemoVideo": {
      __esModule: true,
      default: () => React.createElement("video"),
      isDemoVideo: () => false,
    },
    "@/lib/mall/live-types": nav,
  });
  const two = {
    ...feed,
    lives: [
      feed.lives[0],
      {
        ...feed.lives[0],
        id: "live-two",
        code: "code-two",
        title: "두 번째 방송",
      },
    ],
  };
  const html = renderToStaticMarkup(
    React.createElement(hub.default, { initial: two }),
  );
  check(
    (html.match(/data-code=/g) || []).length === 2,
    "모바일 수직 피드에 모든 라이브 배치",
  );
  check(
    html.includes('aria-label="이전 라이브"') &&
      html.includes('aria-label="다음 라이브"'),
    "PC/모바일 이전·다음 전환 제어",
  );
  check(
    html.includes("/live/code-one/watch?from=mall"),
    "실제 채팅·상품 시청 페이지 연결",
  );
  const empty = renderToStaticMarkup(
    React.createElement(hub.default, { initial: { ...feed, lives: [] } }),
  );
  check(
    empty.includes("곧, 라이브에서 만나요.") && !empty.includes("data-code="),
    "실제 방송이 없을 때 가짜 방송 없이 대기 화면",
  );
  console.log("폐쇄몰 문의·라이브 회귀 검사 통과: " + checks + "항목");
  console.log(
    "검증 데이터는 app/tmp/mall-ui 아래에만 저장했습니다. 운영 DB/PG 호출 없음.",
  );
})().catch((e) => {
  console.error(e);
  process.exitCode = 1;
});
