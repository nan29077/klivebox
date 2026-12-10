import { NextResponse } from "next/server";
import { getMallSellers } from "@/lib/mall/sellers";
export const dynamic = "force-dynamic";
export async function GET() {
  const feed = await getMallSellers();
  return NextResponse.json(feed, {
    status: feed.unavailable ? 503 : 200,
    headers: { "Cache-Control": "no-store" },
  });
}
