import { NextResponse } from "next/server";
import { auth } from "@/lib/auth";
import { prisma } from "@/lib/prisma";
import { mallLoginAllowed } from "@/lib/mall/loginScope";

export const dynamic = "force-dynamic";

// GET /api/mall/login-check — 방금 로그인한 계정이 폐쇄몰 로그인 대상인지(2026-11-23)
export async function GET() {
  const session = await auth();
  const user = session?.user as { id?: string; role?: string } | undefined;
  if (!user?.id) return NextResponse.json({ allowed: false, loggedIn: false });
  const allowed = await mallLoginAllowed(prisma, { id: user.id, role: user.role ?? "BUYER" }).catch(() => true);
  return NextResponse.json({ allowed, loggedIn: true, role: user.role ?? "BUYER" });
}
