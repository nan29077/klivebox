import { NextResponse } from "next/server";
import { auth } from "@/lib/auth";
import { prisma } from "@/lib/prisma";
import { accountTablesReady } from "@/lib/mall/accounts";
import { ApplyError, requestSeller } from "@/lib/accountApply";

export const dynamic = "force-dynamic";

// 인플루언서 → 셀러 신청 (2026-11-23). 승인되면 같은 아이디로 셀러 기능(라이브·셀러샵)이 열린다.
//  GET: 내 신청 상태 / POST: 신청
async function me() {
  const session = await auth();
  const u = session?.user as { id?: string; role?: string } | undefined;
  if (!u?.id) return { error: NextResponse.json({ error: "로그인이 필요해요." }, { status: 401 }) };
  if (u.role !== "SELLER") return { error: NextResponse.json({ error: "인플루언서 계정만 이용할 수 있어요." }, { status: 403 }) };
  return { userId: u.id };
}

export async function GET() {
  const m = await me();
  if ("error" in m) return m.error;
  if (!(await accountTablesReady())) return NextResponse.json({ influencer: false, status: "NONE" });
  const p = await (prisma as any).mallAccountProfile.findUnique({ where: { userId: m.userId } });
  if (!p || p.type !== "INFLUENCER") return NextResponse.json({ influencer: false, status: "NONE" });
  const status = p.kliveboxEnabled ? "APPROVED" : p.sellerRequestedAt ? "PENDING" : "NONE";
  return NextResponse.json({ influencer: true, status, requestedAt: p.sellerRequestedAt });
}

export async function POST() {
  const m = await me();
  if ("error" in m) return m.error;
  try {
    return NextResponse.json(await requestSeller(m.userId));
  } catch (e) {
    if (e instanceof ApplyError) return NextResponse.json({ error: e.message }, { status: e.status });
    console.error("[seller-request]", e);
    return NextResponse.json({ error: "신청하지 못했어요." }, { status: 500 });
  }
}
