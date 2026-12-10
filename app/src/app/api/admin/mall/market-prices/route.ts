import { NextRequest, NextResponse } from "next/server";
import { mallErrorResponse, requireSuperAdmin } from "@/lib/mall/server";
import { confirmedSource, lookupProduct, MarketError, marketStatus, rawMarketRows, refreshMany, saveCoupangKeys, saveMarket, saveNaverShopKeys, saveOutlierRatio, toMarketView } from "@/lib/mall/marketPrice";

export const dynamic = "force-dynamic";

// 최고관리자 — 폐쇄몰 상품별 쿠팡·네이버 최저가 (2026-11-23)
const fail = (e: unknown) =>
  e instanceof MarketError ? NextResponse.json({ error: e.message }, { status: e.status }) : mallErrorResponse(e);

// GET ?ids=a,b — 저장된 최저가 + 연결 상태(네이버 API·OpenAI)
export async function GET(req: NextRequest) {
  try {
    await requireSuperAdmin();
    const ids = (req.nextUrl.searchParams.get("ids") ?? "").split(",").map((s) => s.trim()).filter(Boolean).slice(0, 200);
    const rows = await rawMarketRows(ids);
    return NextResponse.json({
      status: await marketStatus(),
      prices: Object.fromEntries([...rows.entries()].map(([id, r]) => [id, { ...toMarketView(r, { withPending: true }), searchKeyword: r.searchKeyword }])),
    });
  } catch (e) {
    return fail(e);
  }
}

// POST { action: "lookup", productId, target: "naver"|"coupang", via: "api"|"ai" } — 후보만 돌려준다(저장 안 함)
// POST { action: "refresh", ids: [...] } — 최대 5개 조회해서 가장 낮은 후보를 '확인 대기'로 저장(관리자 확인 후 노출)
// POST { action: "naverKeys", clientId, clientSecret } — 네이버 쇼핑 검색 API 키 저장(암호화)
export async function POST(req: NextRequest) {
  try {
    const u = await requireSuperAdmin();
    const b = await req.json().catch(() => ({}));
    if (b.action === "lookup") {
      const target = b.target === "coupang" ? "coupang" : "naver";
      // 2026-11-24: 쿠팡도 파트너스 API 키가 있으면 api 로 조회할 수 있다
      const via = b.via === "ai" ? "ai" : "api";
      return NextResponse.json(await lookupProduct(String(b.productId ?? ""), target, via));
    }
    if (b.action === "refresh") {
      const ids = Array.isArray(b.ids) ? b.ids.map(String) : [];
      if (!ids.length) return NextResponse.json({ error: "조회할 상품을 골라 주세요." }, { status: 400 });
      return NextResponse.json({ results: await refreshMany(ids, u.id) });
    }
    if (b.action === "coupangKeys") {
      await saveCoupangKeys(String(b.accessKey ?? ""), String(b.secretKey ?? ""));
      return NextResponse.json({ ok: true, status: await marketStatus() });
    }
    if (b.action === "outlierRatio") {
      await saveOutlierRatio(b.ratio);
      return NextResponse.json({ ok: true, status: await marketStatus() });
    }
    if (b.action === "naverKeys") {
      await saveNaverShopKeys(String(b.clientId ?? ""), String(b.clientSecret ?? ""));
      return NextResponse.json({ ok: true, status: await marketStatus() });
    }
    return NextResponse.json({ error: "알 수 없는 요청이에요." }, { status: 400 });
  } catch (e) {
    return fail(e);
  }
}

// PUT { productId, searchKeyword?, coupang?: {price,url,title,source}|null, naver?: {...}|null } — 직접 입력·수정·지우기
export async function PUT(req: NextRequest) {
  try {
    const u = await requireSuperAdmin();
    const b = await req.json().catch(() => ({}));
    // 관리자가 창에서 저장하면 확인한 것으로 본다 — 확인 대기(PENDING_API·PENDING_AI)는 확인된 값(API·AI)으로 바뀌어 고객에게 보인다
    const src = (s: unknown) => { const c = confirmedSource(typeof s === "string" ? s : null); return c && ["API", "AI", "MANUAL"].includes(c) ? c : "MANUAL"; };
    const pick = (v: any) => (v === null ? null : v && typeof v === "object" ? { price: v.price, url: v.url, title: v.title, mallName: v.mallName, source: src(v.source) } : undefined);
    const market = await saveMarket(String(b.productId ?? ""), { searchKeyword: b.searchKeyword, coupang: pick(b.coupang), naver: pick(b.naver) }, u.id);
    return NextResponse.json({ ok: true, market });
  } catch (e) {
    return fail(e);
  }
}
