import { NextResponse } from "next/server";
import { getMallLiveFeed } from "@/lib/mall/live";
export const dynamic = "force-dynamic";
export async function GET() {
  const data = await getMallLiveFeed();
  return NextResponse.json(data, {
    status: data.unavailable ? 503 : 200,
    headers: { "Cache-Control": "no-store" },
  });
}
