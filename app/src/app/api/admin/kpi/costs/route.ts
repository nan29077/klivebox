import { NextResponse } from "next/server";
import { auth } from "@/lib/auth";
import { prisma } from "@/lib/prisma";
import { invalidateAdminKpi } from "@/lib/adminKpi/compute";
import { parseKpiNumber } from "@/lib/adminKpi/shared";

export const dynamic = "force-dynamic";

// 본사 원가 입력(최고관리자) — 2026-12-06
//  대상: 본사 공급 상품 = 상품관리 상품 중 파트너 상품·셀러 직접 상품이 아닌 것 + K 브랜드몰 전용 상품(상품관리와 연결 안 된 것)
//  GET  ?q=검색어&missing=1(원가 미입력만)&page=1&size=50  /  ?all=1 (엑셀 내려받기용, 최대 5000개)
//  PUT  { items: [{ kind: "product" | "mall", id, cost: 숫자 | null(지우기) }] } — 한 번에 최대 2000개
const db = prisma as any;
const MAX_COST = 100_000_000;

async function guard() {
  const session = await auth();
  return session?.user?.role === "SUPER_ADMIN";
}

const COLUMN_MISSING = "원가 칸이 아직 DB 에 없어요. 안내된 SQL(DB 반영)을 먼저 실행해 주세요.";

export async function GET(req: Request) {
  if (!(await guard())) return NextResponse.json({ error: "권한이 없습니다." }, { status: 403 });
  const sp = new URL(req.url).searchParams;
  const q = (sp.get("q") ?? "").trim().slice(0, 100);
  const missing = sp.get("missing") === "1";
  const all = sp.get("all") === "1";
  const size = all ? 5000 : Math.min(200, Math.max(10, Number(sp.get("size")) || 50));
  const page = all ? 1 : Math.max(1, Number(sp.get("page")) || 1);
  try {
    const pWhere: any = { middleAdminId: null, sellerId: null, ...(q ? { name: { contains: q } } : {}), ...(missing ? { izbeauCostPrice: null } : {}) };
    const mWhere: any = { linkedProductId: null, ...(q ? { name: { contains: q } } : {}), ...(missing ? { izbeauCostPrice: null } : {}) };
    const [pCount, mCount] = await Promise.all([db.product.count({ where: pWhere }), db.mallProduct.count({ where: mWhere })]);
    // 상품관리 → 몰 전용 순서로 이어 붙여 페이지를 나눈다
    const skip = (page - 1) * size;
    const pSkip = Math.min(skip, pCount);
    const pTake = Math.max(0, Math.min(size, pCount - pSkip));
    const mSkip = Math.max(0, skip - pCount);
    const mTake = size - pTake;
    const [ps, ms] = await Promise.all([
      pTake > 0 ? db.product.findMany({ where: pWhere, select: { id: true, name: true, basePrice: true, supplyPrice: true, izbeauCostPrice: true, isActive: true }, orderBy: [{ isActive: "desc" }, { createdAt: "desc" }], skip: pSkip, take: pTake }) : [],
      mTake > 0 ? db.mallProduct.findMany({ where: mWhere, select: { id: true, name: true, listPrice: true, supplyPrice: true, izbeauCostPrice: true, isActive: true }, orderBy: [{ isActive: "desc" }, { createdAt: "desc" }], skip: mSkip, take: mTake }) : [],
    ]);
    const num = (v: unknown) => (v == null ? null : Number(v));
    const rows = [
      ...ps.map((p: any) => ({ kind: "product", id: p.id, name: p.name, price: num(p.basePrice), supply: num(p.supplyPrice), cost: num(p.izbeauCostPrice), isActive: !!p.isActive })),
      ...ms.map((p: any) => ({ kind: "mall", id: p.id, name: p.name, price: num(p.listPrice), supply: num(p.supplyPrice), cost: num(p.izbeauCostPrice), isActive: !!p.isActive })),
    ];
    return NextResponse.json({ rows, total: pCount + mCount, page, size });
  } catch (e) {
    const msg = String((e as Error)?.message ?? "");
    if (msg.includes("izbeauCostPrice")) return NextResponse.json({ error: COLUMN_MISSING }, { status: 503 });
    console.error("[admin/kpi/costs GET]", e);
    return NextResponse.json({ error: "상품 목록을 불러오지 못했어요." }, { status: 500 });
  }
}

export async function PUT(req: Request) {
  if (!(await guard())) return NextResponse.json({ error: "권한이 없습니다." }, { status: 403 });
  const body = await req.json().catch(() => null);
  const items: any[] = Array.isArray(body?.items) ? body.items : [];
  if (!items.length) return NextResponse.json({ error: "저장할 원가가 없어요." }, { status: 400 });
  if (items.length > 2000) return NextResponse.json({ error: "한 번에 2,000개까지 저장할 수 있어요." }, { status: 400 });
  const clean: { kind: "product" | "mall"; id: string; cost: number | null }[] = [];
  for (const [i, it] of items.entries()) {
    const kind = it?.kind === "mall" ? "mall" : it?.kind === "product" ? "product" : null;
    const id = typeof it?.id === "string" ? it.id.trim().slice(0, 191) : "";
    if (!kind || !id) return NextResponse.json({ error: `${i + 1}번째 줄: 구분·상품 ID 를 확인해 주세요.` }, { status: 400 });
    let cost: number | null = null;
    if (it.cost !== null && it.cost !== undefined && it.cost !== "") {
      const v = parseKpiNumber(it.cost);
      if (v === null || v < 0 || v > MAX_COST) return NextResponse.json({ error: `${i + 1}번째 줄: 원가는 0 ~ ${MAX_COST.toLocaleString()}원 사이 숫자로 넣어 주세요.` }, { status: 400 });
      cost = Math.round(v);
    }
    clean.push({ kind, id, cost });
  }
  try {
    // 본사 공급 상품만 바꾼다(파트너·셀러 상품, 연결된 몰 상품은 건드리지 않음)
    const pIds = clean.filter((c) => c.kind === "product").map((c) => c.id);
    const mIds = clean.filter((c) => c.kind === "mall").map((c) => c.id);
    const [okP, okM] = await Promise.all([
      pIds.length ? db.product.findMany({ where: { id: { in: pIds }, middleAdminId: null, sellerId: null }, select: { id: true } }) : [],
      mIds.length ? db.mallProduct.findMany({ where: { id: { in: mIds }, linkedProductId: null }, select: { id: true } }) : [],
    ]);
    const okSet = new Set([...okP.map((x: any) => `product:${x.id}`), ...okM.map((x: any) => `mall:${x.id}`)]);
    const valid = clean.filter((c) => okSet.has(`${c.kind}:${c.id}`));
    await prisma.$transaction(
      valid.map((c) =>
        c.kind === "product"
          ? db.product.update({ where: { id: c.id }, data: { izbeauCostPrice: c.cost } })
          : db.mallProduct.update({ where: { id: c.id }, data: { izbeauCostPrice: c.cost } }),
      ),
    );
    invalidateAdminKpi();
    return NextResponse.json({ ok: true, saved: valid.length, skipped: clean.length - valid.length });
  } catch (e) {
    const msg = String((e as Error)?.message ?? "");
    if (msg.includes("izbeauCostPrice")) return NextResponse.json({ error: COLUMN_MISSING }, { status: 503 });
    console.error("[admin/kpi/costs PUT]", e);
    return NextResponse.json({ error: "원가를 저장하지 못했어요." }, { status: 500 });
  }
}
