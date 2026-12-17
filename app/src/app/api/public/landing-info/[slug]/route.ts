import { NextResponse } from "next/server";
import { infoLinks } from "@/lib/klivebox/landingInfo";
import { readLandingInfo } from "@/lib/klivebox/readLandingInfo";

export const dynamic = "force-dynamic";

export async function GET(_request: Request, { params }: { params: { slug: string } }) {
  const link = infoLinks.find((item) => item.slug === params.slug);
  if (!link) return NextResponse.json({ error: "없는 안내 항목입니다." }, { status: 404 });
  return NextResponse.json(await readLandingInfo(link.slug), { headers: { "Cache-Control": "no-store" } });
}
