// @ts-nocheck — 개발용 시뮬레이션 스크립트(빌드 타입 검사 제외).
// 숏폼 커머스 시뮬레이션: 편집 검증 → 실제 ffmpeg 렌더(로컬 작업자) → 상품 연결·할인 상한 → 주문 단가 → 성과 집계
//   → 셀러샵 탭 스위치 → 몰 노출 신청·승인·재심사 → YouTube 쿼터 단계 → AI 추천 구간
// 별도 로컬 DB(mariadb)에서만 실행한다. 실행:
//   KLIVEBOX_DATABASE_URL=mysql://…@localhost/… SHORTFORM_WORKER=local SHORTFORM_TRANSCRIBE=fake \
//   npx tsx --conditions=react-server --tsconfig tsconfig.json scripts/shortform-tests/shortform-sim.ts
import "../klivebox-sim-guard.cjs";
import { execFileSync } from "child_process";
import { existsSync } from "fs";
import { join } from "path";
import { prisma as db } from "@/lib/prisma";
import { discountedPrice, maxShortformDiscount, feeMultiplier } from "@/lib/shortform/pricing";
import { validateEditSpec, defaultEditSpec, mapTranscriptToOutput, totalDuration } from "@/lib/shortform/types";
import { buildFfmpegPlan } from "@/lib/shortform/ffmpeg";
import { findHighlights } from "@/lib/shortform/highlights";
import { createShortForm, saveShortFormDraft, requestRender, setShortFormProducts, setPublished, requestMall, completeRender } from "@/lib/shortform/service";
import { resolveLinkedProducts, listShopShortForms, listMallShortForms, recordShortFormEvent, getShortFormByCode, ShortformError } from "@/lib/shortform/server";
import { shortformUnitPrice, recordShortformOrders } from "@/lib/shortform/order";
import { loadShopShortForms } from "@/lib/shortform/shop";
import { recordYoutubeQuota, chatPollIntervalMs, youtubeQuotaUsedToday, pacificDate, quotaSnapshot } from "@/lib/youtube/quota";

const url = process.env.KLIVEBOX_DATABASE_URL || "";
if (!/localhost|127\.0\.0\.1/.test(url)) throw new Error("시뮬레이션은 로컬 DB에서만 실행합니다.");

let pass = 0, fail = 0;
const ok = (cond: boolean, label: string, detail?: unknown) => {
  if (cond) { pass++; console.log("  ✔", label); }
  else { fail++; console.log("  ✘", label, detail ?? ""); }
};
async function expectErr(p: Promise<unknown>, label: string, contains?: string) {
  try { await p; ok(false, label, "오류가 나야 하는데 성공함"); }
  catch (e) { ok(e instanceof ShortformError && (!contains || e.message.includes(contains)), label, (e as Error).message); }
}
const sleep = (ms: number) => new Promise((r) => setTimeout(r, ms));
const probe = (f: string) => Number(execFileSync("ffprobe", ["-v", "error", "-show_entries", "format=duration", "-of", "csv=p=0", f]).toString().trim());
const probeSize = (f: string) => execFileSync("ffprobe", ["-v", "error", "-select_streams", "v:0", "-show_entries", "stream=width,height", "-of", "csv=p=0", f]).toString().trim();
const hasAudio = (f: string) => execFileSync("ffprobe", ["-v", "error", "-select_streams", "a", "-show_entries", "stream=index", "-of", "csv=p=0", f]).toString().trim().length > 0;
const TAG = "SFSIM";

async function cleanup() {
  const sfs = await db.shortForm.findMany({ where: { title: { startsWith: TAG } }, select: { id: true } });
  const ids = sfs.map((s) => s.id);
  await db.shortFormOrder.deleteMany({ where: { shortFormId: { in: ids } } });
  await db.shortFormStatDaily.deleteMany({ where: { shortFormId: { in: ids } } });
  await db.shortFormLike.deleteMany({ where: { shortFormId: { in: ids } } });
  await db.shortFormProduct.deleteMany({ where: { shortFormId: { in: ids } } });
  await db.shortForm.deleteMany({ where: { id: { in: ids } } });
  await db.shortFormMedia.deleteMany({ where: { title: { startsWith: TAG } } });
  await db.shortFormMusic.deleteMany({ where: { title: { startsWith: TAG } } });
  await db.sellerShopProduct.deleteMany({ where: { product: { slug: { startsWith: "sfsim-" } } } });
  await db.product.deleteMany({ where: { slug: { startsWith: "sfsim-" } } });
  await db.directProduct.deleteMany({ where: { name: { startsWith: TAG } } });
  await db.youtubeQuotaUsage.deleteMany({ where: { date: pacificDate() } });
}

async function main() {
  await cleanup();
  const seller = await db.sellerProfile.findFirst({ select: { id: true, commissionRate: true } });
  if (!seller) throw new Error("셀러가 없어요(시드 먼저)");
  const other = { sellerId: "not-mine" };
  const owner = { sellerId: seller.id };
  const mallProduct = await db.mallProduct.findFirst({ where: { isActive: true } });

  console.log("\n[1] 할인 상한(마진) 계산");
  {
    const s = maxShortformDiscount({ model: "SUPPLY", price: 10000, supplyPrice: 7000 });
    ok(s.max === 30, "공급가 상품: (10000-7000)/10000 = 최대 30%", s);
    const c = maxShortformDiscount({ model: "COMMISSION", price: 10000 });
    ok(c.max === 0 && !!c.reason, "수수료 상품: 할인 불가", c);
    const o = maxShortformDiscount({ model: "SELLER_OWN", price: 10000, costPrice: null, feeRate: 10 });
    ok(o.max === 0 && /원가/.test(o.reason ?? ""), "내 상품 원가 미입력: 할인 불가(원가 입력 안내)", o);
    const o2 = maxShortformDiscount({ model: "SELLER_OWN", price: 10000, costPrice: 6000, feeRate: 10 });
    const expect = Math.floor((1 - 6000 / (10000 * feeMultiplier(10))) * 1000) / 10;
    ok(Math.abs(o2.max - expect) < 0.2 && o2.max > 0, `내 상품 원가 6000·수수료 10%: 최대 약 ${expect}%`, o2);
    const loss = maxShortformDiscount({ model: "SELLER_OWN", price: 10000, costPrice: 9500, feeRate: 10 });
    ok(loss.max === 0, "원가가 판매가×(1-수수료)보다 크면 할인 불가", loss);
    ok(discountedPrice(9990, 10) === 8991, "할인가: 9990원 10% → 8991원(할인액 내림)", discountedPrice(9990, 10));
    ok(maxShortformDiscount({ model: "SUPPLY", price: 10000, supplyPrice: 0 }).max <= 90, "할인 상한은 90%를 넘지 않음");
  }

  console.log("\n[2] 편집 내용 검증");
  {
    const spec = defaultEditSpec(40);
    ok(validateEditSpec(spec, 40).ok, "기본 편집 내용 통과");
    ok(!validateEditSpec({ ...spec, segments: [{ start: 0, end: 120 }] }, 200).ok, "90초 초과 거부");
    ok(!validateEditSpec({ ...spec, segments: [{ start: 35, end: 45 }] }, 40).ok, "원본 길이를 넘는 구간 거부");
    ok(!validateEditSpec({ ...spec, segments: [{ start: 0, end: 1 }] }, 40).ok, "3초 미만 거부");
    ok(!validateEditSpec({ ...spec, segments: Array.from({ length: 11 }, (_, i) => ({ start: i * 3, end: i * 3 + 1 })) }, 40).ok, "11개 구간 거부");
    const segs = [{ start: 5, end: 10 }, { start: 20, end: 25 }];
    ok(totalDuration(segs) === 10, "완성 길이 = 구간 합(10초)");
    const mapped = mapTranscriptToOutput(segs, [{ start: 6, end: 8, text: "안녕하세요" }, { start: 12, end: 14, text: "버려짐" }, { start: 21, end: 23, text: "두번째" }]);
    ok(mapped.length === 2 && mapped[0].start === 1 && mapped[1].start === 6, "자막이 완성 영상 시간으로 옮겨짐(구간 밖 자막 제외)", mapped);
    const plan = buildFfmpegPlan({ spec: { ...spec, segments: segs, texts: [{ id: "a", text: "100% 특가 🔥", start: 0, end: 3, x: 0.5, y: 0.2, size: 60, color: "#FFFFFF", bg: null, bold: true }] }, sourceUrl: "/x.mp4", musicUrl: null, hasAudio: true });
    const txt = plan.files.map((f) => f.content).join("|");
    ok(!txt.includes("🔥") && txt.includes("100% 특가"), "텍스트: 이모지 제거, % 그대로");
  }

  console.log("\n[3] 업로드 영상 → 숏폼 만들기 → 실제 렌더(로컬 ffmpeg)");
  const music = await db.shortFormMusic.create({ data: { title: `${TAG} 배경음악`, url: "/uploads/sfsim-bgm.mp3", durationSec: 30 } });
  const media = await db.shortFormMedia.create({ data: { sellerId: seller.id, title: `${TAG} 원본`, url: "/uploads/sfsim-src.mp4", durationSec: 40, status: "READY" } });
  await expectErr(createShortForm(other, { source: { type: "UPLOAD", id: media.id } }), "남의 영상으로는 만들 수 없음");
  const sf = await createShortForm(owner, { source: { type: "UPLOAD", id: media.id }, title: `${TAG} 숏폼 1` });
  ok(sf.status === "DRAFT" && !!sf.shareCode, "숏폼 초안 생성");
  await expectErr(saveShortFormDraft(sf.id, other, { title: "x" }), "남의 숏폼 수정 불가");
  const spec = {
    ...defaultEditSpec(40),
    segments: [{ start: 2, end: 7 }, { start: 15, end: 20 }],
    fit: "cover",
    texts: [{ id: "t1", text: "오늘만 특가 30%", start: 0, end: 4, x: 0.5, y: 0.2, size: 72, color: "#FFFFFF", bg: "#0050C8", bold: true }],
    subtitles: { enabled: true, size: 52, color: "#FFFFFF", bg: null, position: "bottom", items: [{ start: 0.5, end: 3, text: "안녕하세요 셀러입니다" }] },
    music: { id: music.id, volume: 0.3 },
    sourceVolume: 0.8,
    coverAt: 1,
  };
  await saveShortFormDraft(sf.id, owner, { title: `${TAG} 숏폼 1`, description: "설명", editSpec: spec });
  await db.shortFormMusic.update({ where: { id: music.id }, data: { isActive: false } });
  await expectErr(saveShortFormDraft(sf.id, owner, { editSpec: spec }), "숨긴 음악은 고를 수 없음", "음악");
  await db.shortFormMusic.update({ where: { id: music.id }, data: { isActive: true } });
  await expectErr(setPublished(sf.id, owner, true), "완성 전에는 공개 불가");
  await requestRender(sf.id, owner);
  await expectErr(requestRender(sf.id, owner), "만드는 중 중복 요청 거부", "이미");
  await expectErr(saveShortFormDraft(sf.id, owner, { title: "x" }), "만드는 중 수정 거부");
  let r = await db.shortForm.findUnique({ where: { id: sf.id } });
  for (let i = 0; i < 90 && r.status === "PROCESSING"; i++) { await sleep(1000); r = await db.shortForm.findUnique({ where: { id: sf.id } }); }
  ok(r.status === "READY", "렌더 완료(READY)", r.renderError);
  if (r.status === "READY") {
    const file = join(process.cwd(), "public", r.videoUrl);
    ok(existsSync(file), "완성 영상 파일 생성", r.videoUrl);
    const d = probe(file);
    ok(Math.abs(d - 10) < 0.6, `완성 길이 ≈ 10초 (${d.toFixed(2)}초)`);
    ok(probeSize(file) === "1080,1920", "세로 1080x1920", probeSize(file));
    ok(hasAudio(file), "소리 포함(원본+배경음악)");
    ok(!!r.coverUrl && existsSync(join(process.cwd(), "public", r.coverUrl)), "표지 이미지 생성");
    ok(Math.abs((r.durationSec ?? 0) - 10) < 0.6, "DB 완성 길이 기록");
  }
  ok((await completeRender({ jobId: r.renderJobId, ok: true, videoUrl: "/x.mp4" })) === false, "같은 작업 완료 알림이 다시 와도 무시");

  console.log("\n[4] 상품 연결 · 숏폼 할인");
  const brandP = await db.product.create({ data: { name: `${TAG} 브랜드 상품`, slug: "sfsim-brand", basePrice: 20000, supplyPrice: 14000, priceModel: "SUPPLY", isActive: true, totalStock: 50 } });
  const commP = await db.product.create({ data: { name: `${TAG} 수수료 상품`, slug: "sfsim-comm", basePrice: 30000, priceModel: "COMMISSION", isActive: true, totalStock: 50 } });
  const notInShop = await db.product.create({ data: { name: `${TAG} 샵에 없는 상품`, slug: "sfsim-none", basePrice: 10000, supplyPrice: 5000, isActive: true, totalStock: 5 } });
  await db.sellerShopProduct.create({ data: { sellerId: seller.id, productId: brandP.id, isApproved: true, isActive: true } });
  await db.sellerShopProduct.create({ data: { sellerId: seller.id, productId: commP.id, isApproved: true, isActive: true } });
  const direct = await db.directProduct.create({ data: { sellerId: seller.id, name: `${TAG} 내 일반상품`, price: 10000, stock: 10, isActive: true } });
  await expectErr(setShortFormProducts(sf.id, owner, [{ kind: "PRODUCT", productId: notInShop.id }]), "샵에 승인되지 않은 상품 연결 거부", "승인된");
  const links = [
    { kind: "PRODUCT", productId: brandP.id, discountRate: 50, showAtSec: 2 },
    { kind: "PRODUCT", productId: commP.id, discountRate: 10 },
    { kind: "DIRECT", productId: direct.id, discountRate: 20, costPrice: 6000 },
    ...(mallProduct ? [{ kind: "MALL", productId: mallProduct.id }] : []),
  ];
  const saved = await setShortFormProducts(sf.id, owner, links);
  const views = await resolveLinkedProducts(seller.id, saved);
  const vb = views.find((v) => v.productId === brandP.id);
  const vc = views.find((v) => v.productId === commP.id);
  const vd = views.find((v) => v.productId === direct.id);
  ok(vb?.discountRate === 30 && vb.salePrice === 14000, "공급가 상품: 50% 요청 → 마진 상한 30%로 맞춤(14,000원)", vb);
  ok(vc?.discountRate === 0, "수수료 상품: 할인 0%", vc);
  const capD = maxShortformDiscount({ model: "SELLER_OWN", price: 10000, costPrice: 6000, feeRate: seller.commissionRate != null ? Number(seller.commissionRate) : 0 }).max;
  ok(vd?.discountRate === Math.min(20, capD), `내 일반상품: 원가 기준 상한(${capD}%) 안에서 20% 적용`, vd);
  ok(vb?.showAtSec === 2, "상품 강조 시점 저장");

  console.log("\n[5] 주문 단가(위조 방지)");
  const link = await db.shortFormProduct.findFirst({ where: { shortFormId: sf.id, productId: brandP.id } });
  let price = await shortformUnitPrice({ sellerId: seller.id, itemType: "PRODUCT", productId: brandP.id, unitPrice: 20000, shortFormItemId: link.id });
  ok(price === null, "비공개 숏폼은 할인 없음(평소 가격)", price);
  await setPublished(sf.id, owner, true);
  price = await shortformUnitPrice({ sellerId: seller.id, itemType: "PRODUCT", productId: brandP.id, unitPrice: 20000, shortFormItemId: link.id });
  ok(price?.price === 14000 && price.rate === 30, "공개 후: 14,000원(30%)", price);
  ok((await shortformUnitPrice({ sellerId: "other", itemType: "PRODUCT", productId: brandP.id, unitPrice: 20000, shortFormItemId: link.id })) === null, "다른 셀러샵 주문에는 할인 안 됨");
  ok((await shortformUnitPrice({ sellerId: seller.id, itemType: "PRODUCT", productId: commP.id, unitPrice: 30000, shortFormItemId: link.id })) === null, "다른 상품에 링크 붙이면 무시");
  ok((await shortformUnitPrice({ sellerId: seller.id, itemType: "DIRECT", productId: brandP.id, unitPrice: 20000, shortFormItemId: link.id })) === null, "상품 종류 위조 무시");
  ok((await shortformUnitPrice({ sellerId: seller.id, itemType: "PRODUCT", productId: brandP.id, unitPrice: 20000, shortFormItemId: "fake" })) === null, "없는 링크 무시");
  const opt = await shortformUnitPrice({ sellerId: seller.id, itemType: "PRODUCT", productId: brandP.id, unitPrice: 16000, shortFormItemId: link.id });
  ok(opt === null || (opt.rate <= 12.5 && opt.price >= 14000), "옵션가가 달라도 공급가 아래로 팔리지 않음", opt);
  await db.product.update({ where: { id: brandP.id }, data: { supplyPrice: 19000 } });
  price = await shortformUnitPrice({ sellerId: seller.id, itemType: "PRODUCT", productId: brandP.id, unitPrice: 20000, shortFormItemId: link.id });
  ok(price?.rate === 5 && price.price === 19000, "공급가가 오르면 저장된 30%가 아니라 지금 상한(5%)으로", price);
  await db.product.update({ where: { id: brandP.id }, data: { supplyPrice: 14000 } });
  await db.product.update({ where: { id: brandP.id }, data: { isActive: false } });
  ok((await shortformUnitPrice({ sellerId: seller.id, itemType: "PRODUCT", productId: brandP.id, unitPrice: 20000, shortFormItemId: link.id })) === null, "판매 중지 상품은 할인 없음");
  await db.product.update({ where: { id: brandP.id }, data: { isActive: true } });

  console.log("\n[6] 성과 집계");
  for (const t of ["view", "view", "complete", "click", "like"]) await recordShortFormEvent(sf.id, { type: t });
  await recordShortFormEvent(sf.id, { type: "watch", watchSeconds: 9 });
  await recordShortFormEvent(sf.id, { type: "unlike" });
  await recordShortFormEvent(sf.id, { type: "unlike" });
  await recordShortformOrders({ id: "sim-order", sellerId: seller.id, items: [{ id: "oi1", productId: brandP.id, itemType: "PRODUCT" }] }, [{ shortFormId: sf.id, shortFormItemId: link.id, rate: 30, price: 14000, productId: brandP.id, itemType: "PRODUCT", listPrice: 20000, quantity: 2 }]);
  const after = await db.shortForm.findUnique({ where: { id: sf.id } });
  ok(after.viewCount === 2 && after.completeCount === 1 && after.clickCount === 1 && after.orderCount === 1 && after.watchSeconds === 9, "조회 2·완주 1·클릭 1·구매 1·시청 9초", after);
  ok(after.likeCount === 0, "좋아요 취소가 더 많아도 0 아래로 안 내려감", after.likeCount);
  const daily = await db.shortFormStatDaily.findFirst({ where: { shortFormId: sf.id } });
  ok(daily?.views === 2 && daily.orders === 1, "일별 통계 기록", daily);
  ok((await db.shortFormOrder.count({ where: { shortFormId: sf.id } })) === 1, "숏폼 구매 기록 저장");

  console.log("\n[7] 셀러샵 숏폼 탭 스위치");
  await db.sellerShortformSetting.deleteMany({ where: { sellerId: seller.id } });
  ok((await loadShopShortForms(seller.id)).length === 0, "스위치 꺼짐: 셀러샵 탭 비어 있음");
  await db.sellerShortformSetting.create({ data: { sellerId: seller.id, tabEnabled: true } });
  const shop = await loadShopShortForms(seller.id);
  ok(shop.length === 1 && shop[0].id === sf.id, "스위치 켜짐: 공개 숏폼 노출");
  ok(shop[0].products.every((p) => p.kind !== "MALL"), "셀러샵에는 몰 상품을 보여 주지 않음", shop[0].products.map((p) => p.kind));
  ok(!!(await getShortFormByCode(sf.shareCode)), "공유 코드로 찾기");
  await setPublished(sf.id, owner, false);
  ok((await listShopShortForms(seller.id)).length === 0 && !(await getShortFormByCode(sf.shareCode)), "비공개로 바꾸면 셀러샵·공유 링크에서 사라짐");
  await setPublished(sf.id, owner, true);

  console.log("\n[8] 몰 노출 신청 · 승인 · 재심사");
  ok((await listMallShortForms()).every((c) => c.id !== sf.id), "승인 전에는 몰에 없음");
  if (mallProduct) {
    await requestMall(sf.id, owner);
    ok((await db.shortForm.findUnique({ where: { id: sf.id } })).mallStatus === "PENDING", "몰 노출 신청 → 승인 대기");
    await db.shortForm.update({ where: { id: sf.id }, data: { mallStatus: "APPROVED", mallReviewedAt: new Date() } });
    const mall = await listMallShortForms();
    const card = mall.find((c) => c.id === sf.id);
    ok(!!card && card.products.every((p) => p.kind === "MALL") && card.products.length === 1, "승인 후 몰에 노출 · 몰 상품만 보임", card?.products);
    await requestRender(sf.id, owner);
    let r2 = await db.shortForm.findUnique({ where: { id: sf.id } });
    for (let i = 0; i < 90 && r2.status === "PROCESSING"; i++) { await sleep(1000); r2 = await db.shortForm.findUnique({ where: { id: sf.id } }); }
    ok(r2.status === "READY" && r2.mallStatus === "PENDING", "승인 후 영상을 다시 만들면 재심사(승인 대기)로", { status: r2.status, mall: r2.mallStatus });
    ok((await listMallShortForms()).every((c) => c.id !== sf.id), "재심사 중에는 몰에서 내려감");
  } else {
    console.log("  (몰 상품이 없어 몰 단계 건너뜀)");
  }
  const noMall = await createShortForm(owner, { source: { type: "UPLOAD", id: media.id }, title: `${TAG} 숏폼 2` });
  await expectErr(requestMall(noMall.id, owner), "완성·공개 전에는 몰 신청 불가");

  console.log("\n[9] 관리자 몰 숏폼");
  const adminSf = await createShortForm({ sellerId: null }, { source: { type: "UPLOAD", id: (await db.shortFormMedia.create({ data: { sellerId: null, title: `${TAG} 관리자 원본`, url: "/uploads/sfsim-src.mp4", durationSec: 40, status: "READY" } })).id }, title: `${TAG} 몰 숏폼` });
  await expectErr(setShortFormProducts(adminSf.id, { sellerId: null }, [{ kind: "DIRECT", productId: direct.id }]), "관리자 숏폼엔 셀러 상품 연결 불가", "몰 상품");
  await expectErr(saveShortFormDraft(adminSf.id, owner, { title: "x" }), "셀러는 관리자 숏폼을 고칠 수 없음");

  console.log("\n[10] YouTube 쿼터 단계(채팅 폴링 간격)");
  process.env.YOUTUBE_DAILY_QUOTA = "10000";
  process.env.YOUTUBE_CHAT_MIN_INTERVAL_MS = "6000";
  ok((await chatPollIntervalMs(2000)) === 6000, "사용 0%: 기본 6초");
  await recordYoutubeQuota(5200);
  await recordYoutubeQuota(5);
  ok((await youtubeQuotaUsedToday()) >= 5205, "사용량 기록", await youtubeQuotaUsedToday());
  ok((await chatPollIntervalMs(2000)) === 12000, "52%: 12초");
  await recordYoutubeQuota(2500);
  ok((await chatPollIntervalMs(null)) === 24000, "77%: 24초");
  await recordYoutubeQuota(1500);
  ok((await chatPollIntervalMs(null)) === 60000, "92%: 60초");
  await recordYoutubeQuota(600);
  ok((await chatPollIntervalMs(null)) === null, "98%: 폴링 멈춤");
  const row = await db.youtubeQuotaUsage.findUnique({ where: { date: pacificDate() } });
  ok(row?.units === 9805 && row.calls === 5, "DB 날짜별 기록(태평양 시간)", row);
  const snap = await quotaSnapshot();
  ok(snap.ratio >= 98 && snap.chatIntervalSec === null, "관리자 현황 값", snap);

  console.log("\n[11] AI 추천 구간");
  {
    const h = findHighlights({ durationSec: 1800, orders: [600, 610, 620, 630], chats: Array.from({ length: 40 }, (_, i) => 1200 + i), transcript: [], productNames: [] }, { count: 3, clipSec: 30 });
    ok(h.length === 3, "3개 추천");
    ok(h.some((c) => c.start <= 560 && c.end >= 560), "주문 몰린 구간(약 45초 전부터) 포함", h);
    ok(h.every((a, i) => h.every((b, j) => i === j || a.end <= b.start || b.end <= a.start)), "추천끼리 겹치지 않음");
    const empty = findHighlights({ durationSec: 300, orders: [], chats: [], transcript: [], productNames: [] }, { count: 3, clipSec: 30 });
    ok(empty.length === 3, "신호가 없어도 고르게 후보 제시");
  }

  await cleanup();
  console.log(`\n결과: 통과 ${pass} · 실패 ${fail}`);
  process.exit(fail ? 1 : 0);
}

main().catch(async (e) => {
  console.error(e);
  await cleanup().catch(() => {});
  process.exit(1);
});
