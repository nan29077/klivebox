// 몰 숏폼 목록(관리자 승인 + 공개). 미리보기에서는 예시 숏폼.
import { NextResponse } from "next/server";
import { getMallShortFeed } from "@/lib/shortform/feed";

export const dynamic = "force-dynamic";

export async function GET() {
  return NextResponse.json(await getMallShortFeed(), { headers: { "Cache-Control": "no-store" } });
}
