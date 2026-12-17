import { writeNotifications } from "@/lib/notifications";
// 최고관리자 폐쇄몰 관리 API — /api/admin/mall/{rates|categories|products|banners|exhibitions|orders|cs|members|points|settlements|codes}
import { NextRequest, NextResponse } from "next/server";
import { prisma } from "@/lib/prisma";
import { setSettings } from "@/lib/settings";
import { rememberHeadOfficeMallVisibility } from "@/lib/mall/linkedProduct";
import { setMemberBenefit, advanceOrder, adjustPoints, captainSettlementSummary, confirmOrder, MallError, parseOptions, partnerMallSettlementSummary, settleCaptain, settlePartnerMall } from "@/lib/mall/core";
import { resolveSellerRates, validateSellerOverride } from "@/lib/mall/rates";
import { cancelWithPg } from "@/lib/mall/pgCancel";
import { ratesToSettingEntries, validateMallRates } from "@/lib/mall/rates";
import { effectiveDiscountRate, type MallEntry } from "@/lib/mall/pricing";
import { worstCaseMargin } from "@/lib/mall/pricing";
import { getMallRates, mallErrorResponse, requireSuperAdmin } from "@/lib/mall/server";
import { serializeOrder } from "@/lib/mall/orderView";
import { adminOrderWhere, groupShopNames } from "@/lib/mall/adminOrders";
import { mallPayoutReady, mallSellerBalance } from "@/lib/mall/payout";
import { discountedUnitPrice, livePriceProblem } from "@/lib/mall/pricing";
import { marketMap, marketPriceIssue } from "@/lib/mall/marketPrice";
import { accountTablesReady, livePriceMap, productBrandMap } from "@/lib/mall/accounts";
import { livePriceViolations, parseLivePrice, rateExtremes, saveLivePrice } from "@/lib/mall/livePrice";

export const dynamic = "force-dynamic";
type Ctx = { params: { resource: string } };
const CS_STATUSES = ["RECEIVED", "REQUESTED", "DONE", "REJECTED"] as const;
const n = (v: unknown) => Number(v ?? 0);
const str = (v: unknown, max = 200) => (typeof v === "string" ? v.trim().slice(0, max) : "");
const optStr = (v: unknown, max = 2000) => (typeof v === "string" && v.trim() ? v.trim().slice(0, max) : null);
const int = (v: unknown, d = 0) => (Number.isFinite(Number(v)) ? Math.floor(Number(v)) : d);
const date = (v: unknown) => (typeof v === "string" && v ? new Date(v) : null);
const money = (v: unknown, label: string) => {
  const x = Number(v);
  if (!Number.isFinite(x) || x < 0 || x > 100_000_000) throw new MallError(`${label}을(를) 확인해 주세요.`);
  return Math.floor(x);
};
const ids = (v: unknown) => (Array.isArray(v) ? v.map(String).slice(0, 200) : []);
const dec = (v: unknown) => (v === null || v === undefined ? null : Number(v));

/** 셀러별 지정 비율 전체(맵) */
async function overrideMap() {
  const rows = await prisma.mallSellerRate.findMany();
  return new Map(rows.map((r) => [r.sellerId, { discountRate: dec(r.discountRate), commissionRate: dec(r.commissionRate), selfDiscountRate: dec(r.selfDiscountRate) }]));
}

function productData(b: any) {
  const name = str(b.name, 200);
  if (!name) throw new MallError("상품명을 입력해 주세요.");
  const listPrice = money(b.listPrice, "정상가");
  const supplyPrice = money(b.supplyPrice, "공급가");
  if (listPrice <= 0) throw new MallError("정상가를 입력해 주세요.");
  if (supplyPrice > listPrice) throw new MallError(`공급가(${supplyPrice.toLocaleString()}원)가 정상가(${listPrice.toLocaleString()}원)보다 클 수 없어요.`);
  const options = Array.isArray(b.options) ? JSON.stringify(parseOptions(JSON.stringify(b.options))) : null;
  return {
    name,
    brandName: optStr(b.brandName, 100),
    categoryId: optStr(b.categoryId, 40),
    thumbnail: optStr(b.thumbnail, 2000),
    images: JSON.stringify(ids(b.images)),
    description: optStr(b.description, 200000),
    options,
    listPrice,
    supplyPrice,
    shippingFee: money(b.shippingFee ?? 0, "배송비"),
    stock: b.stock === null || b.stock === "" || b.stock === undefined ? null : Math.max(0, int(b.stock)),
    isActive: b.isActive !== false,
    isSoldOut: Boolean(b.isSoldOut),
    sortOrder: int(b.sortOrder),
    sourceCategory: optStr(b.sourceCategory, 100),
  };
}

/** 상품 저장 전 라이브 특가 검사(폐쇄몰가 < 라이브 특가면 저장 막음). 저장할 라이브 특가를 돌려준다. */
/** 상품 ↔ 공급 바이어(브랜드사) 연결 저장 (2026-11-23). brandUserId 가 없으면(undefined) 그대로 둔다, 빈 값이면 연결 해제 */
async function saveProductBrand(productId: string, raw: unknown) {
  if (raw === undefined || !(await accountTablesReady())) return;
  const d = prisma as any;
  const brandUserId = typeof raw === "string" ? raw.trim() : "";
  if (!brandUserId) {
    await d.mallProductBrand.deleteMany({ where: { productId } });
    return;
  }
  const u = await prisma.user.findUnique({ where: { id: brandUserId }, select: { role: true } });
  if (u?.role !== "BRAND_ADMIN") throw new MallError("공급 브랜드는 바이어(브랜드사) 계정만 고를 수 있어요.");
  await d.mallProductBrand.upsert({ where: { productId }, create: { productId, brandUserId }, update: { brandUserId } });
}

async function checkProductLivePrice(b: any, data: { name: string; listPrice: number }, productId?: string): Promise<number | null | undefined> {
  const parsed = parseLivePrice(b.livePrice);
  if (parsed.error) throw new MallError(parsed.error);
  // 화면이 라이브 특가를 보내지 않으면 저장된 값 그대로 검사
  const live = b.livePrice === undefined ? (productId ? (await livePriceMap(prisma, [productId])).get(productId) ?? null : null) : parsed.value;
  if (live != null) {
    const problem = livePriceProblem(data.name, data.listPrice, live, await getMallRates(), await rateExtremes(prisma));
    if (problem) throw new MallError(problem, 400);
  }
  return b.livePrice === undefined ? undefined : parsed.value;
}

export async function GET(req: NextRequest, { params }: Ctx) {
  try {
    await requireSuperAdmin();
    const sp = req.nextUrl.searchParams;
    const page = Math.max(1, int(sp.get("page"), 1));
    const take = 30;
    const q = sp.get("q")?.trim() || "";
    switch (params.resource) {
      case "rates":
        return NextResponse.json({ rates: await getMallRates() });
      case "categories": {
        const rows = await prisma.mallCategory.findMany({ orderBy: [{ sortOrder: "asc" }, { name: "asc" }], include: { _count: { select: { products: true } } } });
        return NextResponse.json({ categories: rows.map((c) => ({ id: c.id, parentId: c.parentId, name: c.name, imageUrl: c.imageUrl, sortOrder: c.sortOrder, isActive: c.isActive, sourceKeys: JSON.parse(c.sourceKeys || "[]"), productCount: c._count.products })) });
      }
      case "products": {
        const rates = await getMallRates();
        const ov = [...(await overrideMap()).values()];
        const extremes = {
          maxDiscount: Math.max(0, ...ov.map((o) => o.discountRate ?? 0)),
          maxCommission: Math.max(0, ...ov.map((o) => o.commissionRate ?? 0)),
          maxSelfDiscount: Math.max(0, ...ov.map((o) => o.selfDiscountRate ?? 0)),
        };
        const where = {
          ...(q ? { OR: [{ name: { contains: q } }, { brandName: { contains: q } }, { externalId: { contains: q } }] } : {}),
          ...(sp.get("cat") ? { categoryId: sp.get("cat")! } : {}),
          ...(sp.get("unmapped") === "1" ? { categoryId: null } : {}),
        };
        const [total, rows] = await Promise.all([
          prisma.mallProduct.count({ where }),
          prisma.mallProduct.findMany({ where, orderBy: [{ sortOrder: "asc" }, { createdAt: "desc" }], skip: (page - 1) * take, take }),
        ]);
        const lives = await livePriceMap(prisma, rows.map((p) => p.id));
        const brands = await productBrandMap(prisma, rows.map((p) => p.id));
        // 쿠팡·네이버 최저가(2026-11-23) — 기본 크루 회원가가 최저가보다 싸야 한다(라이브 특가 < 회원가 < 최저가)
        const markets = await marketMap(rows.map((p) => p.id), { withPending: true });
        return NextResponse.json({
          total, page, take,
          products: rows.map((p) => ({
            id: p.id, source: p.source, externalId: p.externalId, sourceCategory: p.sourceCategory, categoryId: p.categoryId,
            name: p.name, brandName: p.brandName, thumbnail: p.thumbnail, images: JSON.parse(p.images || "[]"), description: p.description,
            options: parseOptions(p.options), listPrice: n(p.listPrice), supplyPrice: n(p.supplyPrice), shippingFee: n(p.shippingFee),
            stock: p.stock, isActive: p.isActive, isSoldOut: p.isSoldOut, sortOrder: p.sortOrder,
            margin: worstCaseMargin(n(p.listPrice), n(p.supplyPrice), rates, extremes),
            livePrice: lives.get(p.id) ?? null,
            brandUserId: brands.get(p.id) ?? null,
            liveIssue: livePriceProblem(p.name, n(p.listPrice), lives.get(p.id) ?? null, rates, extremes),
            market: markets.get(p.id) ?? null,
            memberPrice: discountedUnitPrice(n(p.listPrice), resolveSellerRates(rates).discountRate),
            marketIssue: marketPriceIssue(discountedUnitPrice(n(p.listPrice), resolveSellerRates(rates).discountRate), markets.get(p.id)),
          })),
        });
      }
      case "brands": {
        // 상품에 연결할 공급 바이어(브랜드사) 목록 (2026-11-23)
        const rows = await prisma.user.findMany({ where: { role: "BRAND_ADMIN", isActive: true }, select: { id: true, name: true, email: true, brandProfile: { select: { brandName: true } } }, orderBy: { createdAt: "asc" }, take: 500 });
        return NextResponse.json({ brands: rows.map((u) => ({ userId: u.id, name: u.brandProfile?.brandName || u.name || u.email })) });
      }
      case "banners":
        return NextResponse.json({ banners: await prisma.mallBanner.findMany({ orderBy: [{ position: "asc" }, { sortOrder: "asc" }] }) });
      case "exhibitions": {
        const rows = await prisma.mallExhibition.findMany({ orderBy: { sortOrder: "asc" } });
        return NextResponse.json({ exhibitions: rows.map((e) => ({ ...e, productIds: JSON.parse(e.productIds || "[]") })) });
      }
      case "orders": {
        // 검색: 상태·기간·주문번호·받는 분·연락처·상품명·구매자 이름·이메일 (2026-11-25, 엑셀 내려받기와 같은 조건)
        const where = await adminOrderWhere(prisma, sp);
        const [total, rows, counts] = await Promise.all([
          prisma.mallOrder.count({ where }),
          prisma.mallOrder.findMany({ where, orderBy: { createdAt: "desc" }, skip: (page - 1) * take, take, include: { items: true } }),
          prisma.mallOrder.groupBy({ by: ["status"], _count: true }),
        ]);
        const users = await prisma.user.findMany({ where: { id: { in: [...new Set(rows.map((r) => r.userId))] } }, select: { id: true, name: true, email: true } });
        const um = new Map(users.map((u) => [u.id, u]));
        const shops = await groupShopNames(prisma, rows);
        return NextResponse.json({
          total, page, take,
          counts: Object.fromEntries(counts.map((c) => [c.status, c._count])),
          orders: rows.map((o) => ({ ...serializeOrder(o), buyer: um.get(o.userId) ?? null, pgTid: o.pgTid, pgProvider: o.pgProvider, groupShop: o.groupSellerId ? shops.get(o.groupSellerId) ?? null : null })),
        });
      }
      case "cs": {
        const status = sp.get("status") || undefined;
        const rows = await prisma.mallCsRequest.findMany({ where: status ? { status: status as any } : {}, orderBy: { createdAt: "desc" }, take: 100, include: { order: { select: { orderNumber: true, status: true, externalOrderNo: true } } } });
        const users = await prisma.user.findMany({ where: { id: { in: [...new Set(rows.map((r) => r.userId))] } }, select: { id: true, name: true, phone: true } });
        const um = new Map(users.map((u) => [u.id, u]));
        return NextResponse.json({ requests: rows.map((r) => ({ ...r, user: um.get(r.userId) ?? null })) });
      }
      case "members": {
        const type = sp.get("type") || undefined;
        let userFilter: string[] | undefined;
        if (q) userFilter = (await prisma.user.findMany({ where: { OR: [{ name: { contains: q } }, { email: { contains: q } }, { phone: { contains: q } }] }, select: { id: true }, take: 200 })).map((u) => u.id);
        const where = { ...(type ? { entryType: type as any } : {}), ...(userFilter ? { OR: [{ userId: { in: userFilter } }, { inviteCode: q.toUpperCase() }] } : {}) };
        const [total, rows] = await Promise.all([
          prisma.mallMember.count({ where }),
          prisma.mallMember.findMany({ where, orderBy: { joinedAt: "desc" }, skip: (page - 1) * take, take }),
        ]);
        const uids = [...new Set(rows.flatMap((r) => [r.userId, r.inviterUserId].filter(Boolean) as string[]))];
        const [users, sellers, crewCounts] = await Promise.all([
          prisma.user.findMany({ where: { id: { in: uids } }, select: { id: true, name: true, email: true } }),
          prisma.sellerProfile.findMany({ where: { id: { in: rows.map((r) => r.captainSellerId).filter(Boolean) as string[] } }, select: { id: true, shopName: true } }),
          prisma.mallMember.groupBy({ by: ["inviterUserId"], where: { inviterUserId: { in: rows.map((r) => r.userId) } }, _count: true }),
        ]);
        const um = new Map(users.map((u) => [u.id, u]));
        const sm = new Map(sellers.map((s) => [s.id, s.shopName]));
        const cm = new Map(crewCounts.map((c) => [c.inviterUserId, c._count]));
        const [mrates, ovm] = await Promise.all([getMallRates(), overrideMap()]);
        return NextResponse.json({
          total, page, take,
          members: rows.map((m) => ({
            userId: m.userId, user: um.get(m.userId) ?? null, entryType: m.entryType, captainShopName: m.captainSellerId ? sm.get(m.captainSellerId) ?? null : null,
            inviter: m.inviterUserId ? um.get(m.inviterUserId) ?? null : null, inviteCode: m.inviteCode, discountRate: effectiveDiscountRate({ entryType: m.entryType as MallEntry, benefitRevokedAt: m.benefitRevokedAt }, mrates, m.captainSellerId ? ovm.get(m.captainSellerId) : null),
            pointBalance: n(m.pointBalance), invitedCount: cm.get(m.userId) ?? 0, joinedAt: m.joinedAt,
            phone: m.phone ? m.phone.replace(/^(\d{3})(\d+)(\d{4})$/, "$1-****-$3") : null, phoneSource: m.phoneSource,
            benefitRevokedAt: m.benefitRevokedAt, benefitRevokeReason: m.benefitRevokeReason,
          })),
        });
      }
      case "points": {
        const userId = sp.get("userId") || undefined;
        const rows = await prisma.mallPointLedger.findMany({ where: userId ? { userId } : {}, orderBy: { createdAt: "desc" }, take: 200 });
        const users = await prisma.user.findMany({ where: { id: { in: [...new Set(rows.map((r) => r.userId))] } }, select: { id: true, name: true } });
        const um = new Map(users.map((u) => [u.id, u.name]));
        const agg = await prisma.mallMember.aggregate({ _sum: { pointBalance: true } });
        return NextResponse.json({ outstanding: n(agg._sum.pointBalance), ledger: rows.map((r) => ({ ...r, delta: n(r.delta), balanceAfter: n(r.balanceAfter), userName: um.get(r.userId) ?? "" })) });
      }
      case "settlements": {
        const summary = await captainSettlementSummary(prisma);
        const sellers = await prisma.sellerProfile.findMany({ where: { id: { in: summary.map((s) => s.sellerId) } }, select: { id: true, shopName: true, user: { select: { name: true } } } });
        const sm = new Map(sellers.map((s) => [s.id, s]));
        const crew = await prisma.mallMember.groupBy({ by: ["captainSellerId"], where: { entryType: "SELLER", captainSellerId: { in: summary.map((s) => s.sellerId) } }, _count: true });
        const cm = new Map(crew.map((c) => [c.captainSellerId, c._count]));
        // 계정 유형(인플루언서·셀러) 표시용
        const owners = await prisma.sellerProfile.findMany({ where: { id: { in: summary.map((s) => s.sellerId) } }, select: { id: true, userId: true } });
        const accRows = await (prisma as any).mallAccountProfile?.findMany({ where: { userId: { in: owners.map((o) => o.userId) } }, select: { userId: true, type: true } }).catch(() => []) ?? [];
        const accMap = new Map<string, string>(accRows.map((a: any) => [a.userId, a.type]));
        const typeOf = new Map(owners.map((o) => [o.id, accMap.get(o.userId) ?? "SELLER"]));
        // 상위 수익(총판·파트너 — 하위 셀러·인플루언서 판매, 하위 바이어 공급 매출의 차등 비율)
        const psum = await partnerMallSettlementSummary(prisma);
        const pusers = await prisma.user.findMany({ where: { id: { in: psum.map((p) => p.partnerUserId) } }, select: { id: true, name: true, email: true } });
        const pm = new Map(pusers.map((u) => [u.id, u]));
        // 셀러 출금(2026-11-25): 출금 가능·진행 중·지급 누적·차감 예정
        const bal = new Map<string, Awaited<ReturnType<typeof mallSellerBalance>>>();
        for (const s of summary) bal.set(s.sellerId, await mallSellerBalance(prisma, s.sellerId));
        return NextResponse.json({
          payoutMode: await mallPayoutReady(),
          sellers: summary.map((s) => ({ ...s, shopName: sm.get(s.sellerId)?.shopName ?? "-", ownerName: sm.get(s.sellerId)?.user.name ?? "", crewCount: cm.get(s.sellerId) ?? 0, accountType: typeOf.get(s.sellerId) ?? "SELLER", balance: bal.get(s.sellerId) })),
          partners: psum.map((p) => ({ ...p, name: pm.get(p.partnerUserId)?.name ?? pm.get(p.partnerUserId)?.email ?? "-" })),
        });
      }
      case "codes": {
        const rows = await prisma.mallSellerCode.findMany({ orderBy: { createdAt: "desc" }, take: 300 });
        const sellers = await prisma.sellerProfile.findMany({ where: { id: { in: [...new Set(rows.map((r) => r.sellerId))] } }, select: { id: true, shopName: true } });
        const sm = new Map(sellers.map((s) => [s.id, s.shopName]));
        const [crates, covm] = await Promise.all([getMallRates(), overrideMap()]);
        return NextResponse.json({ codes: rows.map((c) => ({ ...c, discountRate: resolveSellerRates(crates, covm.get(c.sellerId)).discountRate, shopName: sm.get(c.sellerId) ?? "-" })) });
      }
      case "seller-rates": {
        // 셀러 목록 + 셀러별 지정값(빈 값 = 공통값) + 실제 적용값
        const [srates, sovm] = await Promise.all([getMallRates(), overrideMap()]);
        const onlySet = sp.get("onlySet") === "1";
        const where = {
          ...(q ? { OR: [{ shopName: { contains: q } }, { slug: { contains: q } }, { user: { name: { contains: q } } }] } : {}),
          ...(onlySet ? { id: { in: [...sovm.keys()] } } : {}),
        };
        const [total, sellers] = await Promise.all([
          prisma.sellerProfile.count({ where }),
          prisma.sellerProfile.findMany({ where, orderBy: { shopName: "asc" }, skip: (page - 1) * take, take, select: { id: true, shopName: true, slug: true, user: { select: { name: true } } } }),
        ]);
        const crew = await prisma.mallMember.groupBy({ by: ["captainSellerId"], where: { entryType: "SELLER", captainSellerId: { in: sellers.map((x) => x.id) } }, _count: true });
        const crewMap = new Map(crew.map((c) => [c.captainSellerId, c._count]));
        return NextResponse.json({
          total, page, take,
          common: { discountRate: srates.captainDiscountRate, commissionRate: srates.captainCommissionRate, selfDiscountRate: srates.sellerSelfDiscountRate },
          sellers: sellers.map((x) => {
            const o = sovm.get(x.id) ?? null;
            return { sellerId: x.id, shopName: x.shopName, slug: x.slug, ownerName: x.user?.name ?? "", crewCount: crewMap.get(x.id) ?? 0, override: o, effective: resolveSellerRates(srates, o) };
          }),
        });
      }
    }
    return NextResponse.json({ error: "알 수 없는 메뉴입니다." }, { status: 404 });
  } catch (e) {
    return mallErrorResponse(e);
  }
}

export async function POST(req: NextRequest, { params }: Ctx) {
  try {
    await requireSuperAdmin();
    const b = await req.json().catch(() => ({}));
    switch (params.resource) {
      case "categories": {
        const name = str(b.name, 50);
        if (!name) throw new MallError("카테고리 이름을 입력해 주세요.");
        const c = await prisma.mallCategory.create({ data: { name, parentId: optStr(b.parentId, 40), sortOrder: int(b.sortOrder), imageUrl: optStr(b.imageUrl), sourceKeys: JSON.stringify(ids(b.sourceKeys)) } });
        return NextResponse.json({ id: c.id });
      }
      case "products": {
        const data = productData(b);
        const live = await checkProductLivePrice(b, data);
        const p = await prisma.mallProduct.create({ data: { ...data, source: "MANUAL" } });
        if (live !== undefined) await saveLivePrice(prisma, p.id, live);
        await saveProductBrand(p.id, b.brandUserId);
        return NextResponse.json({ id: p.id });
      }
      case "banners": {
        const title = str(b.title, 100);
        const imageUrl = str(b.imageUrl, 2000);
        if (!title || !imageUrl) throw new MallError("제목과 이미지를 넣어 주세요.");
        const x = await prisma.mallBanner.create({ data: { title, imageUrl, position: ["MAIN", "STRIP", "CATEGORY"].includes(b.position) ? b.position : "MAIN", subtitle: optStr(b.subtitle, 200), mobileImageUrl: optStr(b.mobileImageUrl), linkUrl: optStr(b.linkUrl), sortOrder: int(b.sortOrder), isActive: b.isActive !== false, startAt: date(b.startAt), endAt: date(b.endAt) } });
        return NextResponse.json({ id: x.id });
      }
      case "exhibitions": {
        const title = str(b.title, 100);
        if (!title) throw new MallError("기획전 제목을 입력해 주세요.");
        const x = await prisma.mallExhibition.create({ data: { title, subtitle: optStr(b.subtitle, 200), bannerUrl: optStr(b.bannerUrl), productIds: JSON.stringify(ids(b.productIds)), sortOrder: int(b.sortOrder), isActive: b.isActive !== false } });
        return NextResponse.json({ id: x.id });
      }
      case "points": {
        const delta = int(b.delta);
        const memo = str(b.memo, 100);
        if (!memo) throw new MallError("조정 사유를 적어 주세요.");
        await adjustPoints(prisma, String(b.userId), delta, `[관리자] ${memo}`);
        return NextResponse.json({ ok: true });
      }
      case "settlements": {
        // 상위 수익(총판·파트너) 정산(partnerUserId) / 캡틴 수익 정산(sellerId)
        if (b.partnerUserId) return NextResponse.json({ ok: true, summary: await settlePartnerMall(prisma, String(b.partnerUserId)) });
        // 셀러 수익은 2026-11-25부터 셀러가 직접 출금 신청 → 정산관리에서 승인·지급한다(두 길로 이중 지급되지 않게 막음)
        if (await mallPayoutReady()) throw new MallError("셀러 수익은 셀러가 출금 신청하면 '정산 관리 > 몰 셀러 출금 신청'에서 처리해요.", 409);
        const summary = await settleCaptain(prisma, String(b.sellerId));
        return NextResponse.json({ ok: true, summary });
      }
    }
    return NextResponse.json({ error: "지원하지 않는 요청입니다." }, { status: 400 });
  } catch (e) {
    return mallErrorResponse(e);
  }
}

export async function PUT(req: NextRequest, { params }: Ctx) {
  try {
    await requireSuperAdmin();
    if (params.resource === "seller-rates") {
      const b = await req.json().catch(() => ({}));
      const sellerId = String(b.sellerId ?? "");
      const seller = await prisma.sellerProfile.findUnique({ where: { id: sellerId }, select: { id: true } });
      if (!seller) throw new MallError("셀러를 찾을 수 없습니다.", 404);
      const { value, errors } = validateSellerOverride(b);
      if (errors.length) return NextResponse.json({ error: errors.join("\n") }, { status: 400 });
      // 할인율을 바꾸면 라이브 특가보다 회원가가 낮아지는 상품이 없는지 먼저 확인(있으면 저장 막음)
      const sellerViolations = await livePriceViolations(prisma, await getMallRates(), await rateExtremes(prisma, { sellerId, discountRate: value.discountRate, selfDiscountRate: value.selfDiscountRate }));
      if (sellerViolations.length) return NextResponse.json({ error: sellerViolations.join("\n"), livePriceBlocked: true }, { status: 400 });
      if (value.discountRate === null && value.commissionRate === null && value.selfDiscountRate === null)
        await prisma.mallSellerRate.deleteMany({ where: { sellerId } }); // 모두 비우면 공통값으로 돌아간다
      else
        await prisma.mallSellerRate.upsert({ where: { sellerId }, create: { sellerId, ...value, memo: optStr(b.memo, 100) }, update: { ...value, memo: optStr(b.memo, 100) } });
      return NextResponse.json({ ok: true, effective: resolveSellerRates(await getMallRates(), value) });
    }
    if (params.resource !== "rates") return NextResponse.json({ error: "지원하지 않는 요청입니다." }, { status: 400 });
    const { rates, errors } = validateMallRates(await req.json().catch(() => ({})));
    if (errors.length) return NextResponse.json({ error: errors.join("\n") }, { status: 400 });
    const rateViolations = await livePriceViolations(prisma, rates, await rateExtremes(prisma));
    if (rateViolations.length) return NextResponse.json({ error: rateViolations.join("\n"), livePriceBlocked: true }, { status: 400 });
    await setSettings(ratesToSettingEntries(rates));
    return NextResponse.json({ rates });
  } catch (e) {
    return mallErrorResponse(e);
  }
}

export async function PATCH(req: NextRequest, { params }: Ctx) {
  try {
    const admin = await requireSuperAdmin();
    const b = await req.json().catch(() => ({}));
    const id = String(b.id ?? "");
    if (!id) throw new MallError("대상을 찾을 수 없습니다.");
    switch (params.resource) {
      case "categories": {
        if (b.parentId === id) throw new MallError("자기 자신을 상위 카테고리로 둘 수 없습니다.");
        await prisma.mallCategory.update({ where: { id }, data: { ...(b.name !== undefined ? { name: str(b.name, 50) } : {}), ...(b.parentId !== undefined ? { parentId: optStr(b.parentId, 40) } : {}), ...(b.sortOrder !== undefined ? { sortOrder: int(b.sortOrder) } : {}), ...(b.isActive !== undefined ? { isActive: Boolean(b.isActive) } : {}), ...(b.imageUrl !== undefined ? { imageUrl: optStr(b.imageUrl) } : {}), ...(b.sourceKeys !== undefined ? { sourceKeys: JSON.stringify(ids(b.sourceKeys)) } : {}) } });
        break;
      }
      case "products": {
        if (b.quick) {
          // 목록에서 바로 바꾸는 값(진열·품절·카테고리·순서)
          await prisma.mallProduct.update({ where: { id }, data: { ...(b.isActive !== undefined ? { isActive: Boolean(b.isActive) } : {}), ...(b.isSoldOut !== undefined ? { isSoldOut: Boolean(b.isSoldOut) } : {}), ...(b.categoryId !== undefined ? { categoryId: optStr(b.categoryId, 40) } : {}), ...(b.sortOrder !== undefined ? { sortOrder: int(b.sortOrder) } : {}) } });
          if (b.isActive !== undefined) await rememberHeadOfficeMallVisibility(id, Boolean(b.isActive));
        } else {
          const data = productData(b);
          const live = await checkProductLivePrice(b, data, id);
          await prisma.mallProduct.update({ where: { id }, data });
          await rememberHeadOfficeMallVisibility(id, data.isActive);
          if (live !== undefined) await saveLivePrice(prisma, id, live, admin.id);
          await saveProductBrand(id, b.brandUserId);
        }
        break;
      }
      case "banners":
        await prisma.mallBanner.update({ where: { id }, data: { title: str(b.title, 100), subtitle: optStr(b.subtitle, 200), imageUrl: str(b.imageUrl, 2000), mobileImageUrl: optStr(b.mobileImageUrl), linkUrl: optStr(b.linkUrl), position: ["MAIN", "STRIP", "CATEGORY"].includes(b.position) ? b.position : "MAIN", sortOrder: int(b.sortOrder), isActive: b.isActive !== false, startAt: date(b.startAt), endAt: date(b.endAt) } });
        break;
      case "exhibitions":
        await prisma.mallExhibition.update({ where: { id }, data: { title: str(b.title, 100), subtitle: optStr(b.subtitle, 200), bannerUrl: optStr(b.bannerUrl), productIds: JSON.stringify(ids(b.productIds)), sortOrder: int(b.sortOrder), isActive: b.isActive !== false } });
        break;
      case "orders": {
        const action = String(b.action ?? "");
        if (action === "PREPARING" || action === "SHIPPING" || action === "DELIVERED")
          await advanceOrder(prisma, id, action, { externalOrderNo: optStr(b.externalOrderNo, 60) ?? undefined, courier: optStr(b.courier, 40) ?? undefined, trackingNo: optStr(b.trackingNo, 60) ?? undefined });
        else if (action === "CONFIRMED") await confirmOrder(prisma, id);
        else if (action === "CANCEL") await cancelWithPg(id, str(b.reason, 100) || "관리자 취소");
        else throw new MallError("알 수 없는 처리입니다.");
        break;
      }
      case "cs": {
        const status = CS_STATUSES.find((value) => value === b.status);
        await prisma.$transaction(async (tx) => {
          await tx.$queryRaw`SELECT id FROM mall_cs_requests WHERE id = ${id} FOR UPDATE`;
          const before = await tx.mallCsRequest.findUnique({ where: { id } });
          const terminal = status === "DONE" || status === "REJECTED";
          const changed = Boolean(status && before?.status !== status);
          const note = b.adminMemo !== undefined ? optStr(b.adminMemo, 4000) : undefined;
          const updated = await tx.mallCsRequest.update({ where: { id }, data: {
            ...(status ? { status } : {}),
            ...(note !== undefined ? { adminMemo: note } : {}),
            ...(b.hqRef !== undefined ? { hqRef: optStr(b.hqRef, 60) } : {}),
            ...(terminal && changed ? { answeredAt: new Date() } : {}),
          } });
          if (terminal && changed) await writeNotifications(tx, [{
            userId: updated.userId,
            title: status === "DONE" ? "몰 고객지원 요청 처리 완료" : "몰 고객지원 요청 반려",
            message: `“${updated.title}” 요청에 대한 처리 결과를 문의 내역에서 확인해 주세요.`,
            type: "system", linkUrl: "/mall/my?tab=cs",
            eventKey: `mall-cs:${id}:${status}:${updated.answeredAt?.toISOString()}`,
          }]);
        });
        break;
      }
      case "codes":
        await prisma.mallSellerCode.update({ where: { id }, data: { isActive: Boolean(b.isActive) } });
        break;
      case "members": {
        // 회원가 해제/복구(⑤) — id = 회원 userId
        if (b.action !== "revoke" && b.action !== "restore") throw new MallError("알 수 없는 처리입니다.");
        await setMemberBenefit(prisma, { memberUserId: id, actorUserId: admin.id, revoke: b.action === "revoke", reason: optStr(b.reason, 200) });
        break;
      }
      default:
        return NextResponse.json({ error: "지원하지 않는 요청입니다." }, { status: 400 });
    }
    return NextResponse.json({ ok: true });
  } catch (e) {
    return mallErrorResponse(e);
  }
}

export async function DELETE(req: NextRequest, { params }: Ctx) {
  try {
    await requireSuperAdmin();
    const id = req.nextUrl.searchParams.get("id") ?? "";
    switch (params.resource) {
      case "categories": {
        const [kids, prods] = await Promise.all([prisma.mallCategory.count({ where: { parentId: id } }), prisma.mallProduct.count({ where: { categoryId: id } })]);
        if (kids || prods) throw new MallError("하위 카테고리나 상품이 있는 카테고리는 지울 수 없어요. 숨김으로 바꿔 주세요.");
        await prisma.mallCategory.delete({ where: { id } });
        break;
      }
      case "products": {
        // 주문 이력이 있으면 지우지 않고 판매 중지만 한다.
        const used = await prisma.mallOrderItem.count({ where: { productId: id } });
        if (used) await prisma.mallProduct.update({ where: { id }, data: { isActive: false } });
        else await prisma.mallProduct.delete({ where: { id } });
        return NextResponse.json({ ok: true, deactivated: used > 0 });
      }
      case "banners":
        await prisma.mallBanner.delete({ where: { id } });
        break;
      case "exhibitions":
        await prisma.mallExhibition.delete({ where: { id } });
        break;
      default:
        return NextResponse.json({ error: "지원하지 않는 요청입니다." }, { status: 400 });
    }
    return NextResponse.json({ ok: true });
  } catch (e) {
    return mallErrorResponse(e);
  }
}
