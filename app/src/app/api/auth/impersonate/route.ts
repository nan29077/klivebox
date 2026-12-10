import { NextRequest, NextResponse } from "next/server";
import { verifyImpersonationToken } from "@/lib/impersonation";

export const dynamic = "force-dynamic";

// 예전 링크도 동일한 인증 화면으로 보낸다.
export async function GET(req: NextRequest) {
  const token = req.nextUrl.searchParams.get("token");
  const grant = token ? verifyImpersonationToken(token) : null;
  const fragment = token && grant ? new URLSearchParams({ token, userId: grant.userId }) : null;
  return new NextResponse(null, {
    status: 303,
    headers: {
      Location: fragment ? `/impersonate#${fragment.toString()}` : "/impersonate",
      "Cache-Control": "no-store",
      "Referrer-Policy": "no-referrer",
    },
  });
}
