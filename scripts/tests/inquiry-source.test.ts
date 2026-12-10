/**
 * 문의 접수 경로 · 도입문의 상세 검사
 *
 *   cd app && npx tsx ../scripts/tests/inquiry-source.test.ts
 *
 * 1:1 문의에 "어느 쇼핑몰(셀러샵)을 통해 문의했는지"를 남기고,
 * 도입문의에 문의 내용(선택 입력)과 접수 위치를 남겨 최고관리자가 펼쳐 본다.
 * 이상한 값이 들어와도 접수가 막히거나 엉뚱한 셀러 이름이 남으면 안 된다.
 */

import * as fs from "fs";
import * as path from "path";
import {
  INTRO_SOURCE_LABEL,
  INTRO_MESSAGE_MAX,
  cleanIntroSource,
  cleanPagePath,
  cleanShopSlug,
  cleanIntroMessage,
  inquiryViaInfo,
  introSourceInfo,
} from "../../app/src/lib/inquirySource";

const APP = path.resolve(__dirname, "../../app");
const read = (p: string) => fs.readFileSync(path.join(APP, p), "utf-8");

let pass = 0;
let fail = 0;
function ok(label: string, cond: boolean, detail?: string) {
  if (cond) pass++;
  else { fail++; console.log(`  ✗ ${label}${detail ? `\n      ${detail}` : ""}`); }
}
function eq(label: string, a: unknown, b: unknown) {
  ok(label, JSON.stringify(a) === JSON.stringify(b), `받은 값 ${JSON.stringify(a)} / 기대 ${JSON.stringify(b)}`);
}

function main() {
  console.log("\n── 값 정리 ───────────────────────────────────");
  eq("버튼 위치: 하단", cleanIntroSource("FOOTER"), "FOOTER");
  eq("버튼 위치: 메인 배너", cleanIntroSource(" HERO_BANNER "), "HERO_BANNER");
  eq("버튼 위치: 셀러샵 하단", cleanIntroSource("SHOP_FOOTER"), "SHOP_FOOTER");
  eq("버튼 위치: 모르는 값은 버림", cleanIntroSource("HACK"), null);
  eq("버튼 위치: 객체 속성 이름은 버림", cleanIntroSource("toString"), null);
  eq("버튼 위치: 숫자는 버림", cleanIntroSource(3), null);

  eq("화면 경로: 정상", cleanPagePath("/products/abc"), "/products/abc");
  eq("화면 경로: 물음표 뒤 버림", cleanPagePath("/pay/form/x?token=secret"), "/pay/form/x");
  eq("화면 경로: # 뒤 버림", cleanPagePath("/shop/a#top"), "/shop/a");
  eq("화면 경로: 바깥 주소 버림", cleanPagePath("https://evil.com/x"), null);
  eq("화면 경로: // 시작 버림", cleanPagePath("//evil.com"), null);
  eq("화면 경로: 꺾쇠 버림", cleanPagePath("/a<script>"), null);
  eq("화면 경로: 255자로 자름", cleanPagePath("/" + "a".repeat(400))?.length, 255);
  eq("화면 경로: 없으면 null", cleanPagePath(undefined), null);

  eq("셀러샵 주소: 정상", cleanShopSlug("chunsongi"), "chunsongi");
  eq("셀러샵 주소: 앞뒤 공백 정리", cleanShopSlug("  abc "), "abc");
  eq("셀러샵 주소: 슬래시 버림", cleanShopSlug("a/b"), null);
  eq("셀러샵 주소: 빈 값", cleanShopSlug(""), null);
  eq("셀러샵 주소: 너무 김", cleanShopSlug("a".repeat(192)), null);
  eq("셀러샵 주소: 문자열 아님", cleanShopSlug({ slug: "x" }), null);

  eq("문의 내용: 빈칸이면 null", cleanIntroMessage("   "), null);
  eq("문의 내용: 앞뒤 공백 정리", cleanIntroMessage("  안녕하세요 \r\n 문의 "), "안녕하세요 \n 문의");
  eq("문의 내용: 최대 길이로 자름", cleanIntroMessage("가".repeat(INTRO_MESSAGE_MAX + 50))?.length, INTRO_MESSAGE_MAX);
  eq("문의 내용: 문자열 아님", cleanIntroMessage(123), null);

  console.log("\n── 1:1 문의 접수 경로 표시 ─────────────────────");
  eq("셀러샵 통해", inquiryViaInfo({ via: "SHOP", shopName: "천송이쇼핑" }), { kind: "SHOP", label: "천송이쇼핑 통해 문의" });
  eq("본사이트", inquiryViaInfo({ via: "MAIN", shopName: null }), { kind: "MAIN", label: "SELLER:DA 본사이트" });
  eq("SHOP 인데 이름 없음 → 본사이트로", inquiryViaInfo({ via: "SHOP", shopName: null }).kind, "MAIN");
  eq("기능 이전 문의", inquiryViaInfo({}), { kind: "UNKNOWN", label: "경로 기록 없음" });

  console.log("\n── 도입문의 접수 위치 표시 ─────────────────────");
  eq("하단", introSourceInfo({ source: "FOOTER" }), { kind: "MAIN", label: INTRO_SOURCE_LABEL.FOOTER });
  eq("메인 배너", introSourceInfo({ source: "HERO_BANNER" }).label, "메인 배너");
  eq("셀러샵 하단", introSourceInfo({ source: "SHOP_FOOTER", shopName: "천송이쇼핑" }), { kind: "SHOP", label: "천송이쇼핑 셀러샵 하단" });
  eq("셀러샵 서브화면 하단", introSourceInfo({ source: "FOOTER", shopName: "천송이쇼핑" }).label, "천송이쇼핑 통해 · SELLER:DA 하단");
  eq("기능 이전 문의", introSourceInfo({ source: null }), { kind: "UNKNOWN", label: "경로 기록 없음" });

  console.log("\n── 연결 상태 (코드) ───────────────────────────");
  const fb = read("src/components/shared/FloatingButtons.tsx");
  ok("1:1 문의 버튼이 현재 셀러샵을 함께 보낸다", /shopSlug:\s*currentShop\?\.slug/.test(fb) && fb.includes("useShopChrome()"));
  ok("1:1 문의 버튼이 문의한 화면 경로를 보낸다", /pagePath:\s*pathname/.test(fb));

  const pub = read("src/app/api/public/inquiry/route.ts");
  ok("1:1 접수 API가 셀러를 DB로 확인한다", pub.includes("sellerProfile.findUnique") && pub.includes("resolveShop(cleanShopSlug(body.shopSlug))"));
  ok("1:1 접수 API가 확인된 셀러 이름만 저장한다", /shopName:\s*shop\?\.shopName \?\? null/.test(pub) && !/shopName:\s*body\./.test(pub));
  ok("1:1 접수 API 필수값 검사는 그대로", pub.includes("이름, 이메일, 문의 내용을 모두 입력해 주세요"));

  const intro = read("src/app/api/inquiries/route.ts");
  ok("도입문의 API가 셀러를 DB로 확인한다", intro.includes("sellerProfile.findUnique") && intro.includes("resolveShop(cleanShopSlug(body.shopSlug))"));
  ok("도입문의 API가 문의 내용·위치를 저장한다", ["message,", "source,", "pagePath,", "shopSlug: shop?.slug ?? null", "shopName: shop?.shopName ?? null"].every((k) => intro.includes(k)));
  ok("도입문의 필수값 검사는 그대로", ["if (!name)", "digits.length < 9", "if (!channelUrl)", "body.privacyAgreed !== true"].every(k => intro.includes(k)));
  ok("도입문의 목록은 최고관리자만", intro.includes(`role !== "SUPER_ADMIN"`));

  const modal = read("src/components/shared/InquiryModal.tsx");
  ok("도입문의 양식에 문의 내용(선택) 칸", modal.includes("문의 내용") && modal.includes("(선택)") && modal.includes("<textarea"));
  ok("문의 내용은 필수 검사에 넣지 않았다", !/errs\.message/.test(modal));
  ok("도입문의 양식이 버튼 위치·셀러샵·화면을 보낸다", modal.includes("source: source ?? null") && modal.includes("const slug = shopSlug || shop?.slug || null") && modal.includes("shopSlug: slug") && modal.includes("pagePath: pathname || null"));

  ok("SELLER:DA 하단 버튼 → FOOTER", read("src/components/layout/Footer.tsx").includes(`<InquiryModal source="FOOTER"`));
  ok("메인 배너 버튼 → HERO_BANNER", read("src/components/shared/HeroBannerSlider.tsx").includes(`<InquiryModal source="HERO_BANNER"`));
  ok("셀러샵 하단 버튼 → SHOP_FOOTER + 셀러샵 주소", /<InquiryModal\s+source="SHOP_FOOTER"\s+shopSlug={sellerInfo.slug}/.test(read("src/components/shared/SellerShopFooter.tsx")));
  ok("셀러샵 화면이 셀러 주소를 하단에 넘긴다", read("src/app/(public)/shop/[slug]/page.tsx").includes("slug: seller.slug,"));

  const schema = read("prisma/schema.prisma");
  const model = schema.slice(schema.indexOf("model Inquiry {"), schema.indexOf("}", schema.indexOf("model Inquiry {")));
  ok("스키마: 새 칸은 모두 비워둘 수 있음(기존 행 안전)", ["message", "source", "pagePath", "shopSlug", "shopName"]
    .every((field) => new RegExp(`^\\s*${field}\\s+String\\?(?:\\s|$)`, "m").test(model)));

  const admin = read("src/app/(dashboard)/admin/inquiries/page.tsx");
  ok("관리자 1:1 목록에 경로 배지", admin.includes("inquiryViaInfo(inquiry)"));
  ok("관리자 1:1 경로 필터", admin.includes("viaFilter") && admin.includes("셀러샵 전체"));
  const consult = read("src/components/admin/AdminSignupConsults.tsx");
  ok("관리자 도입문의 펼쳐 보기", admin.includes("<AdminSignupConsults") && consult.includes("aria-expanded={open}") && consult.includes("introSourceInfo(c)"));
  ok("이전 양식 문의 안내", consult.includes("이전 양식으로 접수"));
  // 셀러 대시보드 쪽 화면에는 경로 표시를 넣지 않았다 (우선 최고관리자만)
  const sellerDir = path.join(APP, "src/app/(dashboard)/seller");
  const walk = (d: string): string[] => fs.readdirSync(d, { withFileTypes: true }).flatMap((e) =>
    e.isDirectory() ? walk(path.join(d, e.name)) : /\.tsx?$/.test(e.name) ? [path.join(d, e.name)] : []);
  ok("셀러 대시보드에는 넣지 않았다(최고관리자만)", walk(sellerDir).every((f) => !fs.readFileSync(f, "utf-8").includes("inquirySource")));
  console.log("\n──────────────────────────────────────────────");
  console.log(`결과: 통과 ${pass} / 실패 ${fail}\n`);
  if (fail > 0) process.exit(1);
}

main();
