// 소속 구조(총판 → 파트너 → 바이어·셀러·인플루언서)·수수료 배정·실적 집계 (2026-11-23)
// - 최고관리자: 전체를 보고 소속·수수료·권한을 바꾼다
// - 총판·파트너: 자기 아래(하위 전체)만 보고, 바로 아래 계정의 수수료를 내 수수료 안에서 정한다
// - 수수료 배분은 차등 방식(accounts.ts spreadShares): 각 단계는 "내 % − 바로 아래 %"를 가져간다
import { prisma } from "@/lib/prisma";
import {
  ALLOWED_PARENT,
  TYPE_ROLE,
  accountTablesReady,
  isAccountType,
  isUplineType,
  newPartnerCode,
  toMallAccount,
  type AccountType,
} from "@/lib/mall/accounts";
import { loadMallRates } from "@/lib/mall/core";
import { resolveSellerRates, typeDefaultCommission } from "@/lib/mall/rates";
import { ApplyError } from "@/lib/accountApply";

type Db = any;
const n = (v: unknown) => (v == null ? 0 : Number(v));

export const SALES_STATUSES = ["PAID", "PREPARING", "SHIPPING", "DELIVERED", "CONFIRMED"] as const;
export const DISTRIBUTOR_MAX_RATE = 50;

export type NetNode = {
  userId: string;
  name: string;
  email: string | null;
  role: string;
  type: AccountType;
  isActive: boolean;
  hasProfile: boolean;
  parentUserId: string | null;
  /** 총판·파트너: 위에서 받은 수수료 / 셀러·인플루언서: 본인 판매 수익률(실제 적용값) */
  rate: number | null;
  /** 셀러·인플루언서 수익률이 개인 지정값인지(아니면 기본값) */
  rateIsCustom: boolean;
  partnerCode: string | null;
  canApprove: boolean;
  brandBasis: "SALES" | "SUPPLY" | null;
  brandRate: number | null;
  sellerdaEnabled: boolean;
  sellerRequested: boolean;
  isTest: boolean;
  sellerId: string | null;
  /** 본인 매출: 셀러·인플루언서 = 데려온 회원 구매액, 바이어 = 공급 상품 매출 */
  ownSales: number;
  orderCount: number;
  /** 본인 수익: 셀러·인플루언서 = 판매 적립, 총판·파트너 = 상위 수익(차등) */
  ownEarn: number;
  /** 하위 전체 매출(본인 포함) */
  treeSales: number;
  childCount: number;
  products?: { id: string; name: string; listPrice: number; supplyPrice: number }[];
};

function typeFromRole(role: string): AccountType | null {
  if (role === "NODE") return "DISTRIBUTOR";
  if (role === "MIDDLE_ADMIN") return "PARTNER";
  if (role === "BRAND_ADMIN") return "BUYER";
  if (role === "SELLER") return "SELLER";
  return null;
}

/**
 * 소속 구조 전체를 불러온다(기간을 주면 그 기간 매출·수익만).
 * 총판·파트너·바이어는 계정이 있으면 모두, 셀러·인플루언서는 모두(셀러 정보가 있는 계정) 포함한다.
 */
export async function loadNetwork(db: Db = prisma, opts: { from?: Date | null; to?: Date | null; withProducts?: boolean; skipStats?: boolean } = {}) {
  const nodes = new Map<string, NetNode>();
  if (!(await accountTablesReady())) return { nodes, children: new Map<string, string[]>(), roots: [] as string[] };
  const rates = await loadMallRates(db);
  const [profiles, users] = await Promise.all([
    db.mallAccountProfile.findMany(),
    db.user.findMany({
      where: { role: { in: ["NODE", "MIDDLE_ADMIN", "BRAND_ADMIN", "SELLER"] } },
      select: { id: true, name: true, email: true, role: true, isActive: true, sellerProfile: { select: { id: true, isApproved: true } } },
    }),
  ]);
  const pmap = new Map<string, any>(profiles.map((p: any) => [p.userId, p]));
  const testRows = await db.testAccount.findMany({ select: { userId: true } }).catch(() => []);
  const tests = new Set<string>(testRows.map((t: { userId: string }) => t.userId));
  const sellerIds = users.map((u: any) => u.sellerProfile?.id).filter(Boolean);
  const overrides = sellerIds.length ? await db.mallSellerRate.findMany({ where: { sellerId: { in: sellerIds } } }) : [];
  const omap = new Map<string, any>(overrides.map((o: any) => [o.sellerId, o]));

  for (const u of users) {
    const p = toMallAccount(pmap.get(u.id));
    const derived = typeFromRole(u.role);
    const type: AccountType | null = p && TYPE_ROLE[p.type] === u.role ? p.type : derived;
    if (!type) continue;
    // 바이어 계정의 숨은 셀러 정보 등 셀러가 아닌 역할에 붙은 셀러 정보는 셀러로 보지 않는다
    const sellerId = u.role === "SELLER" ? u.sellerProfile?.id ?? null : null;
    let rate: number | null = null;
    let rateIsCustom = false;
    if (type === "SELLER" || type === "INFLUENCER") {
      const o = sellerId ? omap.get(sellerId) : null;
      rateIsCustom = o?.commissionRate != null;
      rate = resolveSellerRates(rates, { commissionRate: o?.commissionRate == null ? null : Number(o.commissionRate), accountType: type === "INFLUENCER" ? "INFLUENCER" : null }).commissionRate;
    } else if (isUplineType(type)) {
      rate = p?.commissionRate ?? 0;
      rateIsCustom = p?.commissionRate != null;
    }
    nodes.set(u.id, {
      userId: u.id,
      name: u.name ?? "",
      email: u.email ?? null,
      role: u.role,
      type,
      isActive: Boolean(u.isActive),
      hasProfile: Boolean(p),
      parentUserId: p?.parentUserId ?? null,
      rate,
      rateIsCustom,
      partnerCode: p?.partnerCode ?? null,
      canApprove: type === "DISTRIBUTOR" ? p?.canApprove ?? true : Boolean(p?.canApprove),
      brandBasis: p?.brandBasis ?? (type === "BUYER" ? "SUPPLY" : null),
      brandRate: p?.brandRate ?? null,
      sellerdaEnabled: Boolean(p?.sellerdaEnabled),
      sellerRequested: Boolean(p?.sellerRequestedAt),
      isTest: tests.has(u.id),
      sellerId,
      ownSales: 0,
      orderCount: 0,
      ownEarn: 0,
      treeSales: 0,
      childCount: 0,
    });
  }
  // 위 계정이 없어졌거나 허용되지 않는 관계면 직속으로 본다
  for (const node of nodes.values()) {
    const par = node.parentUserId ? nodes.get(node.parentUserId) : null;
    if (!par || !ALLOWED_PARENT[node.type].includes(par.type)) node.parentUserId = null;
  }

  // ── 실적 ─────────────────────────────
  // 소속·수수료를 바꿀 때(setParent·setRate)는 실적이 필요 없어 건너뛴다(2026-11-24 속도)
  if (!opts.skipStats) {
  const dateWhere = opts.from || opts.to ? { paidAt: { ...(opts.from ? { gte: opts.from } : {}), ...(opts.to ? { lt: opts.to } : {}) } } : {};
  const bySeller = new Map<string, string>();
  for (const node of nodes.values()) if (node.sellerId) bySeller.set(node.sellerId, node.userId);
  if (bySeller.size) {
    const g = await db.mallOrder.groupBy({
      by: ["captainSellerId"],
      where: { captainSellerId: { in: [...bySeller.keys()] }, status: { in: [...SALES_STATUSES] }, ...dateWhere },
      _sum: { itemAmount: true },
      _count: true,
    });
    for (const r of g) {
      const node = nodes.get(bySeller.get(r.captainSellerId) ?? "");
      if (node) {
        node.ownSales += n(r._sum.itemAmount);
        node.orderCount += r._count;
      }
    }
    const rw = await db.mallReward.groupBy({
      by: ["sellerId"],
      where: { sellerId: { in: [...bySeller.keys()] }, type: "CAPTAIN_COMMISSION", status: { in: ["PENDING", "CONFIRMED"] }, ...(opts.from || opts.to ? { createdAt: dateWhere.paidAt } : {}) },
      _sum: { amount: true },
    });
    for (const r of rw) {
      const node = nodes.get(bySeller.get(r.sellerId) ?? "");
      if (node) node.ownEarn += n(r._sum.amount);
    }
  }
  // 바이어(브랜드사) 공급 상품 매출
  const links = await db.mallProductBrand.findMany();
  const brandOf = new Map<string, string>(links.map((l: any) => [l.productId, l.brandUserId]));
  if (brandOf.size) {
    // 상품별 합계만 DB 에서 계산해 가져온다(주문 상품 줄을 모두 읽지 않게)
    const items = await db.mallOrderItem.groupBy({
      by: ["productId"],
      where: { productId: { in: [...brandOf.keys()] }, order: { status: { in: [...SALES_STATUSES] }, ...dateWhere } },
      _sum: { lineAmount: true },
    });
    for (const it of items) {
      const node = nodes.get(brandOf.get(it.productId) ?? "");
      if (node) node.ownSales += n(it._sum?.lineAmount);
    }
    if (opts.withProducts) {
      const prods = await db.mallProduct.findMany({ where: { id: { in: [...brandOf.keys()] } }, select: { id: true, name: true, listPrice: true, supplyPrice: true } });
      for (const pr of prods) {
        const node = nodes.get(brandOf.get(pr.id) ?? "");
        if (!node) continue;
        (node.products ??= []).push({ id: pr.id, name: pr.name, listPrice: n(pr.listPrice), supplyPrice: n(pr.supplyPrice) });
      }
    }
  }
  // 총판·파트너 상위 수익
  const up = await db.mallPartnerReward.groupBy({
    by: ["partnerUserId"],
    where: { status: { in: ["PENDING", "CONFIRMED"] }, ...(opts.from || opts.to ? { createdAt: dateWhere.paidAt } : {}) },
    _sum: { amount: true },
  });
  for (const r of up) {
    const node = nodes.get(r.partnerUserId);
    if (node) node.ownEarn += n(r._sum.amount);
  }

  }

  // ── 트리 ─────────────────────────────
  const children = new Map<string, string[]>();
  const roots: string[] = [];
  for (const node of nodes.values()) {
    if (node.parentUserId) {
      const arr = children.get(node.parentUserId) ?? [];
      arr.push(node.userId);
      children.set(node.parentUserId, arr);
    } else roots.push(node.userId);
  }
  const visit = (id: string, depth: number): number => {
    const node = nodes.get(id)!;
    const kids = children.get(id) ?? [];
    node.childCount = kids.length;
    let total = node.ownSales;
    if (depth < 8) for (const k of kids) total += visit(k, depth + 1);
    node.treeSales = total;
    return total;
  };
  for (const r of roots) visit(r, 0);
  return { nodes, children, roots };
}

/** id 아래 전체(본인 제외) */
export function descendants(children: Map<string, string[]>, id: string): string[] {
  const out: string[] = [];
  const stack = [...(children.get(id) ?? [])];
  const seen = new Set<string>();
  while (stack.length && out.length < 5000) {
    const x = stack.pop()!;
    if (seen.has(x)) continue;
    seen.add(x);
    out.push(x);
    stack.push(...(children.get(x) ?? []));
  }
  return out;
}

/** a 가 b 의 위(조상)인지 */
export function isAncestor(nodes: Map<string, NetNode>, ancestorId: string, id: string): boolean {
  let cur = nodes.get(id)?.parentUserId ?? null;
  let guard = 0;
  while (cur && guard++ < 10) {
    if (cur === ancestorId) return true;
    cur = nodes.get(cur)?.parentUserId ?? null;
  }
  return false;
}

async function uniqueCode(db: Db) {
  for (let i = 0; i < 30; i++) {
    const code = newPartnerCode();
    if (!(await db.mallAccountProfile.findUnique({ where: { partnerCode: code }, select: { userId: true } }))) return code;
  }
  throw new ApplyError("소속 코드를 만들지 못했어요. 다시 시도해 주세요.", 500);
}

/** 계정 프로필이 없으면 역할에 맞춰 만든다(총판·파트너는 소속 코드도 함께) */
export async function ensureProfile(db: Db, userId: string) {
  const cur = await db.mallAccountProfile.findUnique({ where: { userId } });
  const u = await db.user.findUnique({ where: { id: userId }, select: { role: true } });
  if (!u) throw new ApplyError("회원을 찾을 수 없어요.", 404);
  const derived = typeFromRole(u.role);
  if (cur && isAccountType(cur.type) && TYPE_ROLE[cur.type as AccountType] === u.role) {
    if (isUplineType(cur.type) && !cur.partnerCode) return db.mallAccountProfile.update({ where: { userId }, data: { partnerCode: await uniqueCode(db) } });
    return cur;
  }
  if (!derived) throw new ApplyError("소속 구조에 넣을 수 없는 계정이에요.");
  const data: any = { type: derived };
  if (isUplineType(derived)) {
    data.partnerCode = cur?.partnerCode ?? (await uniqueCode(db));
    if (derived === "DISTRIBUTOR") data.canApprove = true;
  }
  if (derived === "BUYER") data.brandBasis = cur?.brandBasis ?? "SUPPLY";
  return db.mallAccountProfile.upsert({ where: { userId }, create: { userId, ...data }, update: data });
}

/** 위 계정 바꾸기(최고관리자). null = 직속 */
export async function setParent(db: Db, userId: string, parentUserId: string | null) {
  const net = await loadNetwork(db, { skipStats: true });
  const node = net.nodes.get(userId);
  if (!node) throw new ApplyError("소속 구조에 없는 계정이에요.", 404);
  if (parentUserId) {
    const par = net.nodes.get(parentUserId);
    if (!par) throw new ApplyError("위 계정을 찾을 수 없어요.", 404);
    if (!ALLOWED_PARENT[node.type].includes(par.type)) throw new ApplyError("이 계정은 그 위 계정 아래에 붙일 수 없어요. (총판 아래: 파트너·바이어·셀러·인플루언서 / 파트너 아래: 파트너·바이어·셀러·인플루언서)");
    if (parentUserId === userId || isAncestor(net.nodes, userId, parentUserId)) throw new ApplyError("자기 아래 계정 밑으로는 옮길 수 없어요.");
    // 수수료 역전 방지(2026-11-24): 옮길 계정의 수수료가 새 위 계정보다 높으면 위 계정 몫이 0원이 된다
    if (node.rate != null && par.rate != null && isUplineType(par.type) && node.rate > par.rate)
      throw new ApplyError(`이 계정 수수료(${node.rate}%)가 새 위 계정 수수료(${par.rate}%)보다 높아요. 수수료를 먼저 ${par.rate}% 이하로 낮춘 뒤 옮겨 주세요.`);
  }
  await ensureProfile(db, userId);
  if (parentUserId) await ensureProfile(db, parentUserId);
  await db.mallAccountProfile.update({ where: { userId }, data: { parentUserId } });
  return { ok: true };
}

/**
 * 수수료 정하기.
 * - 총판: 최고관리자만(0~50%)
 * - 그 밖: 최고관리자 또는 바로 위 계정. 위 계정이 있으면 위 계정 수수료를 넘을 수 없다
 * - 셀러·인플루언서: 본인 판매 수익률(폐쇄몰 셀러별 적립률)에 저장. null = 기본값으로
 */
export async function setRate(db: Db, actor: { id: string; role: string }, userId: string, raw: unknown) {
  const net = await loadNetwork(db, { skipStats: true });
  const node = net.nodes.get(userId);
  if (!node) throw new ApplyError("소속 구조에 없는 계정이에요.", 404);
  if (node.type === "BUYER") throw new ApplyError("바이어(브랜드사)는 정산 기준·수수료를 따로 정해요.");
  const isAdmin = actor.role === "SUPER_ADMIN";
  if (!isAdmin) {
    if (node.type === "DISTRIBUTOR") throw new ApplyError("총판 수수료는 최고관리자만 정할 수 있어요.", 403);
    if (node.parentUserId !== actor.id) throw new ApplyError("바로 아래 계정의 수수료만 정할 수 있어요.", 403);
  }
  let rate: number | null = null;
  if (raw !== null && raw !== "" && raw !== undefined) {
    rate = Number(raw);
    if (!Number.isFinite(rate) || rate < 0) throw new ApplyError("수수료는 0 이상 숫자로 입력해 주세요.");
    rate = Math.round(rate * 100) / 100;
  }
  if (rate == null && !(node.type === "SELLER" || node.type === "INFLUENCER")) throw new ApplyError("수수료를 입력해 주세요.");
  const limit = node.type === "DISTRIBUTOR" ? DISTRIBUTOR_MAX_RATE : node.parentUserId ? net.nodes.get(node.parentUserId)?.rate ?? 0 : 90;
  if (rate != null && rate > limit)
    throw new ApplyError(node.parentUserId ? `위 계정 수수료(${limit}%)보다 높게 줄 수 없어요.` : `최대 ${limit}%까지 정할 수 있어요.`);
  // 수수료 역전 방지(2026-11-24): 총판·파트너 수수료를 바로 아래 계정보다 낮게 내릴 수 없다
  if (rate != null && isUplineType(node.type)) {
    const higher = (net.children.get(userId) ?? [])
      .map((id) => net.nodes.get(id))
      .filter((c): c is NetNode => !!c && c.type !== "BUYER" && c.rate != null && c.rate > rate!);
    if (higher.length) {
      const top = Math.max(...higher.map((c) => c.rate ?? 0));
      throw new ApplyError(`바로 아래 계정 ${higher.length}곳의 수수료가 ${rate}%보다 높아요(최고 ${top}%). 아래 계정 수수료를 먼저 낮춰 주세요. (${higher.slice(0, 3).map((c) => `${c.name} ${c.rate}%`).join(", ")})`);
    }
  }
  if (node.type === "SELLER" || node.type === "INFLUENCER") {
    if (!node.sellerId) throw new ApplyError("셀러 정보가 없는 계정이에요.");
    if (rate == null && node.parentUserId) {
      // 기본값으로 되돌릴 때도 위 계정 수수료를 넘으면 안 된다
      const rates = await loadMallRates(db);
      const def = typeDefaultCommission(rates, node.type === "INFLUENCER" ? "INFLUENCER" : null);
      if (def > limit) throw new ApplyError(`기본값(${def}%)이 위 계정 수수료(${limit}%)보다 높아요. 숫자로 정해 주세요.`);
    }
    await ensureProfile(db, userId);
    const cur = await db.mallSellerRate.findUnique({ where: { sellerId: node.sellerId } });
    if (!cur && rate === null) return { ok: true, rate };
    await db.mallSellerRate.upsert({ where: { sellerId: node.sellerId }, create: { sellerId: node.sellerId, commissionRate: rate }, update: { commissionRate: rate } });
    return { ok: true, rate };
  }
  await ensureProfile(db, userId);
  await db.mallAccountProfile.update({ where: { userId }, data: { commissionRate: rate } });
  return { ok: true, rate };
}

/** 바이어(브랜드사) 정산 기준(최고관리자) */
export async function setBrandBasis(db: Db, userId: string, basis: unknown, rateRaw: unknown) {
  if (basis !== "SALES" && basis !== "SUPPLY") throw new ApplyError("정산 기준을 골라 주세요.");
  let rate: number | null = null;
  if (basis === "SALES") {
    rate = Number(rateRaw);
    if (!Number.isFinite(rate) || rate < 0 || rate > 90) throw new ApplyError("매출 기준 수수료는 0~90% 사이로 입력해 주세요.");
    rate = Math.round(rate * 100) / 100;
  }
  const u = await db.user.findUnique({ where: { id: userId }, select: { role: true } });
  if (u?.role !== "BRAND_ADMIN") throw new ApplyError("바이어(브랜드사) 계정이 아니에요.");
  await ensureProfile(db, userId);
  await db.mallAccountProfile.update({ where: { userId }, data: { brandBasis: basis, brandRate: rate } });
  return { ok: true, basis, rate };
}

/** 실적 요약을 수익률별로 묶는다(총판·파트너 화면) */
export function groupByRate(list: NetNode[]) {
  const g = new Map<string, { rate: number | null; count: number; sales: number; earn: number }>();
  for (const x of list) {
    const key = x.type === "BUYER" ? "BUYER" : String(x.rate ?? "-");
    const cur = g.get(key) ?? { rate: x.type === "BUYER" ? null : x.rate, count: 0, sales: 0, earn: 0 };
    cur.count += 1;
    cur.sales += x.treeSales;
    cur.earn += x.ownEarn;
    g.set(key, cur);
  }
  return [...g.entries()].map(([key, v]) => ({ key, ...v })).sort((a, b) => (b.rate ?? -1) - (a.rate ?? -1));
}

/** 바이어(브랜드사) 본인 화면: 공급 상품별 판매·정산 예정액 (정산 기준: 매출 기준 = 판매액×(1−수수료%), 공급가 기준 = 공급가×수량) */
export async function brandMallSummary(db: Db, brandUserId: string, opts: { from?: Date; to?: Date } = {}) {
  const prof = await db.mallAccountProfile.findUnique({ where: { userId: brandUserId } });
  const basis: "SALES" | "SUPPLY" = prof?.brandBasis === "SALES" ? "SALES" : "SUPPLY";
  const brandRate = prof?.brandRate == null ? 0 : Number(prof.brandRate);
  const links = await db.mallProductBrand.findMany({ where: { brandUserId }, select: { productId: true } });
  const ids = links.map((l: any) => l.productId);
  const prods = ids.length
    ? await db.mallProduct.findMany({ where: { id: { in: ids } }, select: { id: true, name: true, listPrice: true, supplyPrice: true, isActive: true } })
    : [];
  const paidAt: Record<string, Date> = {};
  if (opts.from) paidAt.gte = opts.from;
  if (opts.to) paidAt.lt = opts.to;
  const items = ids.length
    ? await db.mallOrderItem.findMany({
        where: { productId: { in: ids }, order: { status: { in: [...SALES_STATUSES] }, ...(opts.from || opts.to ? { paidAt } : {}) } },
        select: { productId: true, lineAmount: true, unitSupply: true, quantity: true, order: { select: { status: true } } },
      })
    : [];
  const by = new Map<string, { qty: number; sales: number; payout: number; confirmed: number }>();
  for (const it of items) {
    const line = n(it.lineAmount);
    const pay = basis === "SALES" ? line * (1 - brandRate / 100) : n(it.unitSupply) * it.quantity;
    const row = by.get(it.productId) ?? { qty: 0, sales: 0, payout: 0, confirmed: 0 };
    row.qty += it.quantity;
    row.sales += line;
    row.payout += Math.floor(pay);
    if (it.order?.status === "CONFIRMED") row.confirmed += Math.floor(pay);
    by.set(it.productId, row);
  }
  const products = prods.map((p: any) => ({ id: p.id, name: p.name, isActive: !!p.isActive, listPrice: n(p.listPrice), supplyPrice: n(p.supplyPrice), ...(by.get(p.id) ?? { qty: 0, sales: 0, payout: 0, confirmed: 0 }) }));
  const total = products.reduce((a: any, p: any) => ({ qty: a.qty + p.qty, sales: a.sales + p.sales, payout: a.payout + p.payout, confirmed: a.confirmed + p.confirmed }), { qty: 0, sales: 0, payout: 0, confirmed: 0 });
  return { basis, brandRate, products, total, parentUserId: prof?.parentUserId ?? null };
}

/** 정산 정보(계좌) — 가입 때 받지 않고 승인 후 최고관리자가 등록 (2026-11-23)
 *  - 바이어(브랜드사): brand_profiles 계좌 / 파트너(중간관리자): middle_admin_profiles 계좌 / 그 밖: users 정산 계좌 */
export type Payout = { bankName: string; accountMasked: string; accountHolder: string } | null;
const mask = (v: string) => (v.length <= 4 ? v : `${"*".repeat(Math.min(6, v.length - 4))}${v.slice(-4)}`);
export async function payoutMap(db: Db, userIds: string[]): Promise<Map<string, Payout>> {
  const out = new Map<string, Payout>();
  if (!userIds.length) return out;
  const [users, brands, mids] = await Promise.all([
    db.user.findMany({ where: { id: { in: userIds } }, select: { id: true, bankName: true, bankAccount: true, bankHolder: true } }),
    db.brandProfile.findMany({ where: { userId: { in: userIds } }, select: { userId: true, bankName: true, accountNumber: true, accountHolder: true } }),
    db.middleAdminProfile.findMany({ where: { userId: { in: userIds } }, select: { userId: true, bankName: true, accountNumber: true, accountHolder: true } }),
  ]);
  const pick = (bank?: string | null, acct?: string | null, holder?: string | null): Payout => (bank && acct ? { bankName: bank, accountMasked: mask(acct), accountHolder: holder ?? "" } : null);
  for (const u of users) out.set(u.id, pick(u.bankName, u.bankAccount, u.bankHolder));
  for (const m of mids) if (m.accountNumber) out.set(m.userId, pick(m.bankName, m.accountNumber, m.accountHolder));
  for (const b of brands) if (b.accountNumber) out.set(b.userId, pick(b.bankName, b.accountNumber, b.accountHolder));
  return out;
}
export async function setPayout(db: Db, userId: string, raw: { bankName?: unknown; accountNumber?: unknown; accountHolder?: unknown }) {
  const bankName = String(raw.bankName ?? "").trim().slice(0, 30);
  const accountHolder = String(raw.accountHolder ?? "").trim().slice(0, 40);
  const accountNumber = String(raw.accountNumber ?? "").replace(/[^0-9]/g, "");
  if (!bankName) throw new ApplyError("은행을 적어 주세요.");
  if (!accountHolder) throw new ApplyError("예금주를 적어 주세요.");
  if (accountNumber.length < 8 || accountNumber.length > 20) throw new ApplyError("계좌번호를 확인해 주세요.");
  const u = await db.user.findUnique({ where: { id: userId }, select: { id: true, role: true } });
  if (!u || u.role === "SUPER_ADMIN" || u.role === "BUYER") throw new ApplyError("정산 정보를 등록할 수 없는 계정이에요.", 404);
  await db.user.update({ where: { id: userId }, data: { bankName, bankAccount: accountNumber, bankHolder: accountHolder } });
  if (u.role === "BRAND_ADMIN") await db.brandProfile.updateMany({ where: { userId }, data: { bankName, accountNumber, accountHolder } });
  if (u.role === "MIDDLE_ADMIN") await db.middleAdminProfile.updateMany({ where: { userId }, data: { bankName, accountNumber, accountHolder } });
  return { ok: true };
}
