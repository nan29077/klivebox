// 예전 주소 호환: 최고관리자 전용으로 /api/network 와 같은 기능 (총판·파트너는 /api/network 를 쓴다)
import { NextRequest, NextResponse } from "next/server";
import { auth } from "@/lib/auth";
import { GET as netGET, POST as netPOST } from "@/app/api/network/route";

export const dynamic = "force-dynamic";

async function adminOnly() {
  const session = await auth();
  return (session?.user as { role?: string } | undefined)?.role === "SUPER_ADMIN";
}
const deny = () => NextResponse.json({ error: "권한이 없습니다." }, { status: 403 });

export async function GET(req: NextRequest) {
  return (await adminOnly()) ? netGET(req) : deny();
}
export async function POST(req: NextRequest) {
  return (await adminOnly()) ? netPOST(req) : deny();
}
export const PATCH = POST;
