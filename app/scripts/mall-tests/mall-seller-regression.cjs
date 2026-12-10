// 운영 DB·결제·발송 없이 셀러 탐색/채널 연결과 현재 몰 계산 규칙을 검증한다.
const fs = require("node:fs"),
  path = require("node:path"),
  vm = require("node:vm"),
  assert = require("node:assert/strict");
const ts = require("typescript"),
  React = require("react"),
  { renderToStaticMarkup: render } = require("react-dom/server"),
  postcss = require("postcss");
const root = path.resolve(__dirname, "../..");
let checks = 0;
function ok(value, label) {
  assert.ok(value, label);
  checks++;
}
function load(file, mocks = {}, runtime = {}) {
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
      process: runtime.process ?? process,
      console: { ...console, error: () => {} },
      URL,
      setTimeout,
      clearTimeout,
    },
    { filename: file },
  );
  return module.exports;
}
const Link = ({ href, children, ...props }) =>
  React.createElement("a", { href, ...props }, children);
(async () => {
  const pure = load("src/lib/mall/seller-types.ts");
  const sellers = [
    {
      id: "a",
      slug: "sky",
      name: "하늘 Pick",
      description: "매일의 스킨케어",
      category: "뷰티",
      mood: "차분한",
      portrait: null,
      banner: null,
      followers: 12,
      liveCode: "native-live",
    },
    {
      id: "b",
      slug: "tea",
      name: "티룸",
      description: "제주 차 한 잔",
      category: "푸드",
      mood: "편안함",
      portrait: null,
      banner: null,
      followers: 5,
      liveCode: null,
    },
  ];
  ok(pure.filterMallSellers(sellers, "", "", false).length === 2, "전체 셀러");
  ok(
    pure.filterMallSellers(sellers, " PICK ", "", false)[0].id === "a",
    "공백·대소문자 검색",
  );
  ok(
    pure.filterMallSellers(sellers, "제주", "", false)[0].id === "b",
    "소개 검색",
  );
  ok(
    pure.filterMallSellers(sellers, "", "스킨케어", false)[0].id === "a",
    "카테고리 필터",
  );
  ok(
    pure.filterMallSellers(sellers, "", "", true).length === 1,
    "실제 자체 송출 중 필터",
  );
  ok(
    pure.filterMallSellers(sellers, "", "푸드", true).length === 0,
    "복합 필터 빈 상태",
  );
  ok(
    pure.filterMallSellers(sellers, "없는셀러", "", false).length === 0,
    "검색 빈 상태",
  );
  ok(
    pure.sellerChannelHref(sellers[0]) === "/live/native-live",
    "셀러 선택 시 시청 화면이 아닌 라이브 커머스 채널",
  );
  ok(
    // 2026-11-24 결정: 방송 중이 아니면 셀러 라이브 대문(/shop/셀러)으로 보내 구독을 유도한다
    pure.sellerChannelHref(sellers[1]) === "/shop/tea",
    "방송 중이 아니어도 채널 연결 경로",
  );
  ok(
    pure.sellerChannelHref({ slug: "a/b", liveCode: null }) ===
      "/shop/a%2Fb",
    "슬러그 경로 인코딩",
  );
  const avatars = load("src/lib/sellerAvatars.ts");
  const accounts = load("src/lib/accountAvatars.ts", {
    "./sellerAvatars": avatars,
  });
  const defaults = load("src/lib/defaults.ts", {
    "./sellerAvatars": avatars,
    "./accountAvatars": accounts,
  });
  const portrait = load("src/lib/mall/seller-portrait.ts", {
    "@/lib/defaults": defaults,
  });
  ok(
    portrait.mallSellerPortrait("a", "/uploads/owner.webp") ===
      "/uploads/owner.webp",
    "직접 등록한 프로필 보존",
  );
  ok(
    portrait.mallSellerPortrait(
      "a",
      null,
      "https://cdn.example.test/me.jpg",
    ) === "https://cdn.example.test/me.jpg",
    "직접 선택한 계정 프로필 보존",
  );
  ok(
    portrait
      .mallSellerPortrait("a", "/avatars/accounts/v2/account-01.webp")
      .startsWith("/avatars/sellers/v2/"),
    "일반 회원 기본 이미지를 셀러 캐릭터로 대체",
  );
  ok(
    portrait
      .mallSellerPortrait("a", "/avatars/라이브셀러_1.png")
      .startsWith("/avatars/sellers/v2/"),
    "과거 기본 이미지를 셀러 캐릭터로 대체",
  );
  ok(
    portrait
      .mallSellerPortrait("a", "/no-image.png")
      .startsWith("/avatars/sellers/v2/"),
    "노이미지 셀러 캐릭터",
  );
  ok(
    portrait.mallSellerPortrait("a") === portrait.mallSellerPortrait("a"),
    "새로고침 간 캐릭터 유지",
  );
  ok(
    new Set(
      Array.from({ length: 30 }, (_, i) =>
        portrait.mallSellerPortrait("seller-" + i),
      ),
    ).size > 10,
    "캐릭터를 셀러마다 다양하게 배정",
  );
  ok(
    portrait
      .mallSellerPortrait("a", "javascript:bad")
      .startsWith("/avatars/sellers/v2/"),
    "잘못된 이미지 주소 방어",
  );
  ok(
    pure.MALL_SELLER_CATEGORIES.length === 11 &&
      pure.MALL_SELLER_CATEGORIES.includes("기타"),
    "전체 포함 12개 카테고리",
  );
  ok(
    pure.mallSellerCategory("가구 인테리어") === "리빙·주방",
    "리빙 카테고리 묶음",
  );
  ok(
    pure.mallSellerCategory("새로운 분야") === "기타",
    "미분류 카테고리도 기타에서 탐색",
  );
  ok(
    portrait.mallSellerPortrait(
      "a",
      "/avatars/accounts/v2/account-01.webp",
      "/uploads/owner.webp",
    ) === "/uploads/owner.webp",
    "기본 이미지가 직접 등록 사진을 가리지 않음",
  );
  const calls = [],
    queries = [];
  let missing = false,
    fail = false;
  const db = {
    sellerProfile: {
      findMany: async (q) => {
        calls.push(q);
        if (fail) throw Error("offline");
        return [
          {
            id: "a",
            slug: "sky",
            shopName: "하늘 Pick",
            shopDescription: "소개",
            shopLogo: null,
            shopBanner: null,
            category: "뷰티",
            mood: null,
            user: { avatar: null },
            _count: { followers: 12 },
            liveStreams: [{ shareCode: "native-live" }],
          },
        ];
      },
      findFirst: async (q) => {
        queries.push(q);
        return missing ? null : { id: "a", slug: "sky", shopName: "하늘 Pick" };
      },
    },
    liveStream: {
      findFirst: async (q) => {
        queries.push(q);
        return q.where.status === "LIVE"
          ? { shareCode: "active" }
          : q.where.status === "SCHEDULED"
            ? { shareCode: "soon" }
            : { shareCode: "old" };
      },
    },
  };
  const server = load("src/lib/mall/sellers.ts", {
    "@/lib/prisma": { prisma: db },
    "@/lib/hotCache": { hotCached: async (k, t, fn) => fn() },
    "./seller-portrait": portrait,
    "@/lib/ivsRatesShared": { IVS_PLATFORM: "IVS" },
    "./accounts": { influencerOnlyUserIds: async () => [] },
  });
  const feed = await server.getMallSellers();
  ok(feed.sellers.length === 1 && !feed.unavailable, "공개 프로필 조회 직렬화");
  ok(
    calls[0].where.isApproved && calls[0].where.user.isActive,
    "승인·활성 셀러만 공개",
  );
  ok(
    calls[0].select.liveStreams.where.platform === "IVS" &&
      calls[0].select.liveStreams.where.status === "LIVE",
    "자체 송출 실제 상태",
  );
  ok(
    !/ivsStreamKey|ivsIngest|youtubeAccessToken|email|phone/.test(
      JSON.stringify(calls),
    ),
    "비공개 키·연락처 미조회",
  );
  ok(
    !/streamKey|refreshToken|email/.test(JSON.stringify(feed)),
    "공개 DTO 비밀 필드 없음",
  );
  ok(
    feed.sellers[0].followers === 12 && feed.sellers[0].category === "뷰티",
    "실제 공개 수치 보존",
  );
  ok(
    (await server.getMallSellerChannel("sky")).code === "active",
    "진행 중 방송 우선 연결",
  );
  ok(
    queries.filter((q) => q.where.sellerId).length === 3,
    "진행·예정·지난 채널 조회",
  );
  ok(
    queries.every((q) => q.where.status !== "CANCELLED"),
    "취소 방송 제외",
  );
  db.liveStream.findFirst = async (q) =>
    q.where.status === "LIVE"
      ? null
      : q.where.status === "SCHEDULED"
        ? { shareCode: "soon" }
        : { shareCode: "old" };
  ok(
    (await server.getMallSellerChannel("sky")).code === "soon",
    "진행 중 방송 없으면 예정 채널",
  );
  db.liveStream.findFirst = async (q) =>
    q.where.status === "ENDED" ? { shareCode: "old" } : null;
  ok(
    (await server.getMallSellerChannel("sky")).code === "old",
    "예정 방송도 없으면 기존 채널",
  );
  db.liveStream.findFirst = async () => null;
  ok(
    (await server.getMallSellerChannel("sky")).code === null,
    "첫 방송 전에는 준비 상태",
  );
  missing = true;
  ok((await server.getMallSellerChannel("bad")) === null, "없는 셀러 경로");
  fail = true;
  ok(
    (await server.getMallSellers()).unavailable,
    "DB 오류와 실제 빈 목록 구분",
  );
  const navMocks = {
    "next/navigation": {
      usePathname: () => "/mall/sellers",
      useRouter: () => ({ refresh() {}, push() {} }),
      useSearchParams: () => new URLSearchParams(),
    },
    "next/link": Link,
  };
  // 방송 알림 받기 버튼(2026-11-23) — 비로그인 상태로 렌더링
  navMocks["@/components/mall/MallViewerContext"] = {
    useMallViewer: () => ({ loggedIn: false, canBuy: false }),
  };
  navMocks["@/components/mall/MallLiveAlertButton"] = load(
    "src/components/mall/MallLiveAlertButton.tsx",
    { "next/navigation": navMocks["next/navigation"] },
  );
  const directory = load("src/components/mall/MallSellerDirectory.tsx", {
    ...navMocks,
    "@/lib/mall/seller-types": pure,
    "@/lib/mall/seller-portrait": portrait,
  });
  const html = render(
    React.createElement(directory.default, {
      initial: { sellers, unavailable: false },
    }),
  );
  ok(html.includes('data-view="cards"'), "기본 카드 보기");
  ok(
    (html.match(/class="mall-seller-card"/g) || []).length === 2,
    "셀러 카드 렌더링",
  );
  ok(
    (html.match(/data-testid="mall-live-alert"/g) || []).length === 2 &&
      html.includes("방송 알림 받기") &&
      (html.match(/class="mall-seller-card-wrap"/g) || []).length === 2,
    "셀러 카드마다 방송 알림 받기 버튼(카드 링크 밖)",
  );
  ok(
    html.includes('href="/live/native-live"') &&
      html.includes('href="/shop/tea"'), // 2026-11-24 셀러 라이브 대문으로
    "각 셀러의 라이브샵 링크",
  );
  ok(
    html.includes("리스트 보기") && html.includes("카드 보기"),
    "보기 전환 버튼",
  );
  ok(
    html.includes('aria-pressed="true"') &&
      html.includes('aria-pressed="false"'),
    "선택 상태 접근성",
  );
  const listReact = {
    ...React,
    useState: (initial) =>
      React.useState(initial === "cards" ? "list" : initial),
  };
  const listModule = load("src/components/mall/MallSellerDirectory.tsx", {
    ...navMocks,
    react: listReact,
    "@/lib/mall/seller-types": pure,
    "@/lib/mall/seller-portrait": portrait,
  });
  const listHtml = render(
    React.createElement(listModule.default, {
      initial: { sellers, unavailable: false },
    }),
  );
  ok(
    listHtml.includes('data-view="list"') &&
      (listHtml.match(/class="mall-seller-card"/g) || []).length === 2,
    "리스트 모드에서도 같은 셀러 유지",
  );
  ok(
    (html.match(/ON AIR/g) || []).length === 1,
    "자체 송출 중인 셀러 카드에만 ON AIR",
  );
  ok(
    (listHtml.match(/ON AIR/g) || []).length === 1,
    "행 리스트에서도 자체 송출 ON AIR 표시",
  );
  const liveOnlyReact = {
    ...React,
    useState: (initial) => React.useState(initial === false ? true : initial),
  };
  const liveOnlyModule = load("src/components/mall/MallSellerDirectory.tsx", {
    ...navMocks,
    react: liveOnlyReact,
    "@/lib/mall/seller-types": pure,
    "@/lib/mall/seller-portrait": portrait,
  });
  const onlyHtml = render(
    React.createElement(liveOnlyModule.default, {
      initial: { sellers, unavailable: false },
    }),
  );
  ok(
    (onlyHtml.match(/class="mall-seller-card"/g) || []).length === 1 &&
      onlyHtml.includes('href="/live/native-live"'),
    "방송 중 필터가 현재 자체 송출 셀러만 남김",
  );
  ok(
    !onlyHtml.includes('href="/mall/sellers/tea"'),
    "방송하지 않는 셀러를 필터에서 제외",
  );
  const sellerApi = load("src/app/api/mall/sellers/route.ts", {
    "@/lib/mall/sellers": {
      getMallSellers: async () => ({ sellers, unavailable: false }),
    },
  });
  const response = await sellerApi.GET(),
    data = await response.json();
  ok(
    response.status === 200 && data.sellers.length === 2,
    "공개 셀러 갱신 API 정상 응답",
  );
  ok(
    response.headers.get("Cache-Control") === "no-store",
    "방송 상태 응답 캐시 방지",
  );
  ok(
    !/ivsStreamKey|youtubeAccessToken|email|phone/.test(JSON.stringify(data)),
    "갱신 API 비밀 필드 없음",
  );
  const errorApi = load("src/app/api/mall/sellers/route.ts", {
    "@/lib/mall/sellers": {
      getMallSellers: async () => ({ sellers: [], unavailable: true }),
    },
  });
  ok(
    (await errorApi.GET()).status === 503,
    "갱신 API 목록 조회 오류를 빈 정상 결과와 구분",
  );
  const brand = load("src/lib/mall/brand-photos.ts");
  ok(
    brand.mallBrandCampaign("토리든") === "/mall/brands/torriden.webp",
    "토리든 연출컷 정확 매칭",
  );
  ok(
    brand.mallBrandCampaign("롬앤") === "/mall/brands/romand.webp",
    "롬앤 연출컷 정확 매칭",
  );
  ok(
    brand.mallBrandCampaign("오설록") === "/mall/brands/osulloc.webp",
    "오설록 연출컷 정확 매칭",
  );
  ok(
    brand.mallBrandCampaign("다른 브랜드") === null,
    "다른 브랜드에 잘못된 연출컷 사용하지 않음",
  );
  const empty = render(
    React.createElement(directory.default, {
      initial: { sellers: [], unavailable: false },
    }),
  );
  ok(
    empty.includes("새로운 만남을 준비하고 있어요") &&
      !empty.includes('class="mall-seller-card"'),
    "더미 셀러 없이 실제 빈 상태",
  );
  const unavailable = render(
    React.createElement(directory.default, {
      initial: { sellers: [], unavailable: true },
    }),
  );
  ok(unavailable.includes("목록을 잠시 불러오지 못했어요"), "연결 오류 안내");
  const header = load("src/components/mall/MallHeader.tsx", {
    "./MallLogoutButton": () => null,
    "@/components/shared/NotificationBell": () => null,
    ...navMocks,
    "@/lib/mall/cart": { useMallCart: () => ({ count: 0 }) },
    "@/components/mall/MallLogo": () => null,
    "./MallCategoryIcon": () => null,
  });
  const headerHtml = render(
    React.createElement(header.default, {
      categories: [],
      loggedIn: false,
      memberLabel: null,
      discountRate: 0,
      demo: false,
    }),
  );
  const menu = headerHtml.match(
    /<nav class="mall-container mall-nav mall-nav-2row"[^>]*>([\s\S]*?)<\/nav>/,
  )[1];
  const labels = [...menu.matchAll(/<a[^>]*>([^<]*)<\/a>/g)]
    .slice(0, 9)
    .map((x) => x[1]);
  ok(
    labels.join("|") ===
      "홈|전체 상품|에디터 추천|브랜드 셀렉션|숏폼|크루 혜택",
    "K 브랜드몰 상단 탐색 메뉴 순서",
  );
  ok(
    !menu.includes("<button") && !menu.includes("전체 카테고리"),
    "상단 카테고리 메뉴 제거",
  );
  ok(
    headerHtml.includes('aria-label="카테고리 열기"'),
    "기존 별도 카테고리 접근 유지",
  );
  const css = postcss.parse(
    fs.readFileSync(
      path.join(root, "src/components/mall/mall-sellers.css"),
      "utf8",
    ),
  );
  function cols(width) {
    let value = "";
    css.walkRules(".mall-sellers-grid", (rule) => {
      const media = rule.parent.type === "atrule" ? rule.parent.params : null;
      if (media && width > Number(media.match(/max-width:\s*(\d+)/)[1])) return;
      rule.walkDecls("grid-template-columns", (d) => (value = d.value));
    });
    return value;
  }
  ok(cols(320).includes("repeat(2"), "320px 2개");
  ok(cols(393).includes("repeat(2"), "393px 2개");
  ok(cols(767).includes("repeat(2"), "767px 2개");
  ok(cols(1024).includes("repeat(5"), "1024px 5개");
  ok(cols(1440).includes("repeat(5"), "1440px 5개");
  let rowList = false;
  css.walkRules(/^\.mall-sellers-grid\[data-view="?list"?\]$/, (rule) =>
    rule.walkDecls("flex-direction", (d) => {
      if (d.value === "column") rowList = true;
    }),
  );
  ok(rowList, "리스트 모드는 격자 카드가 아닌 세로 행 목록");
  let categoryColumns = 0;
  css.walkRules(".mall-sellers-categories", (rule) =>
    rule.walkDecls("grid-template-columns", (d) => {
      if (d.value.includes("repeat(4")) categoryColumns = 4;
    }),
  );
  ok(categoryColumns === 4, "모바일 카테고리 12개를 4개씩 세 줄로 표시");
  const rates = load("src/lib/mall/rates.ts");
  const pricing = load("src/lib/mall/pricing.ts", { "./rates": rates });
  const base = rates.MALL_RATE_DEFAULTS;
  ok(
    pricing.effectiveDiscountRate({ entryType: "SELLER" }, base) === 10,
    "셀러 단계 공통 할인",
  );
  ok(
    pricing.effectiveDiscountRate({ entryType: "SELLER" }, base, {
      discountRate: 15,
    }) === 15,
    "Claude 셀러별 할인 우선",
  );
  ok(
    pricing.effectiveDiscountRate({ entryType: "SELF" }, base, {
      selfDiscountRate: 25,
    }) === 25,
    "Claude 셀러 본인 할인",
  );
  ok(
    pricing.effectiveDiscountRate({ entryType: "CREW" }, base, {
      discountRate: 55,
    }) === 0,
    "크루 초대 철회 — 크루 회원 할인 없음",
  );
  ok(pricing.effectiveDiscountRate(null, base) === 0, "비회원 할인 없음");
  ok(
    pricing.effectiveDiscountRate(
      { entryType: "SELLER", benefitRevokedAt: new Date() },
      base,
    ) === 0,
    "회원가 해제된 회원 할인 없음",
  );
  ok(
    pricing.computeRewards({
      buyerUserId: "s",
      entryType: "SELF",
      captainUserId: "s",
      itemAmount: 10000,
      rates: base,
    }).length === 0,
    "본인 구매 적립 없음",
  );
  const reward = pricing.computeRewards({
    buyerUserId: "a",
    entryType: "SELLER",
    captainUserId: "s",
    itemAmount: 25500,
    rates: base,
    rate: 12,
  });
  ok(
    reward.length === 1 &&
      reward[0].amount === 3060 &&
      reward[0].beneficiaryUserId === "s",
    "현재 셀러 지정 적립률과 1단계 적립",
  );
  ok(
    pricing.computeRewards({
      buyerUserId: "a",
      entryType: "CREW",
      inviterUserId: "a",
      itemAmount: 10000,
      rates: base,
    }).length === 0,
    "크루 초대 적립 없음(철회)",
  );
  const order = pricing.computeOrder({
    lines: [
      {
        productId: "p",
        name: "상품",
        quantity: 2,
        unitListPrice: 30000,
        unitSupply: 15000,
      },
    ],
    discountRate: 15,
    pointBalance: 3000,
    pointRequested: 5000,
    rates: base,
  });
  ok(
    order.itemAmount === 51000 &&
      order.shippingFee === 0 &&
      order.pointUsed === 3000 &&
      order.finalAmount === 48000,
    "할인→무료배송→보유 포인트 한도 계산",
  );
  ok(
    pricing.worstCaseMargin(30000, 15000, base).margin === 9300,
    "기본 마진 보존",
  );
  ok(
    pricing.worstCaseMargin(30000, 15000, base, {
      maxDiscount: 15,
      maxCommission: 12,
    }).margin === 7440,
    "셀러별 비율 마진 반영",
  );
  ok(
    rates.validateSellerOverride({ discountRate: "", commissionRate: 12 }).value
      .discountRate === null,
    "빈 셀러 지정값은 공통값 사용",
  );
  ok(
    rates.validateSellerOverride({ discountRate: 95 }).errors.length === 1,
    "할인율 상한 검사",
  );
  const demoMock = { "./demo": { DEMO_PRODUCTS: [] }, "./demo-media.json": JSON.parse(fs.readFileSync(path.join(root, "src/lib/mall/demo-media.json"), "utf8")) };
  const prodDemo = load("src/lib/mall/live-demo.ts", demoMock, {
    process: { env: { NODE_ENV: "production", KLIVEBOX_LOCAL_PREVIEW: "1" } },
  });
  ok(
    prodDemo.isLiveDemoEnabled() === false,
    "운영에서는 미리보기 플래그가 있어도 예시 방송 차단",
  );
  const noFlagDemo = load("src/lib/mall/live-demo.ts", demoMock, {
    process: { env: { NODE_ENV: "development" } },
  });
  ok(
    noFlagDemo.isLiveDemoEnabled() === false,
    "개발 모드만으로 예시 방송 노출하지 않음",
  );
  const localDemo = load("src/lib/mall/live-demo.ts", demoMock, {
    process: { env: { NODE_ENV: "development", KLIVEBOX_LOCAL_PREVIEW: "1" } },
  });
  ok(
    localDemo.isLiveDemoEnabled() === true,
    "명시적인 로컬 미리보기에서만 Claude 예시 방송 사용",
  );
  console.log(
    "셀러 탐색·메뉴·반응형·Claude 계산 시뮬레이션 통과: " + checks + "항목",
  );
  console.log("운영 DB·PG·외부 발송을 호출하지 않았습니다.");
})().catch((e) => {
  console.error(e);
  process.exitCode = 1;
});
