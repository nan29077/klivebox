// 셀러 고르기 목록 (2026-11-28) — GET ?q=&category=&live=1&offset=&take=&ref=
// 구매 회원 가입 단계·메인 셀러 바꾸기에서 쓴다. 공개 정보(샵 이름·사진·소개·구독자 수·라이브 여부)만.
import { NextRequest, NextResponse } from "next/server";
import { pickableSellerByRef, pickableSellers } from "@/lib/sellerPicker";

export const dynamic = "force-dynamic";

export async function GET(req: NextRequest) {
  try {
    const p = req.nextUrl.searchParams;
    const ref = p.get("ref");
    const [list, selected] = await Promise.all([
      pickableSellers({ q: p.get("q") ?? "", category: p.get("category") ?? "", liveOnly: p.get("live") === "1", offset: Number(p.get("offset") ?? 0) || 0, take: Number(p.get("take") ?? 30) || 30 }),
      ref ? pickableSellerByRef(ref) : Promise.resolve(null),
    ]);
    return NextResponse.json({ ...list, selected });
  } catch (e) {
    console.error("[sellers/pickable]", e);
    return NextResponse.json({ total: 0, liveCount: 0, categories: [], items: [], nextOffset: null, selected: null, error: "셀러 목록을 불러오지 못했어요." }, { status: 500 });
  }
}
