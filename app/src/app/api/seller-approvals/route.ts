import { NextRequest, NextResponse } from "next/server";
import { z } from "zod";
import { auth } from "@/lib/auth";
import { listReviews, decideSeller } from "@/lib/sellerReviews";
import { ApplyError } from "@/lib/accountApply";
export const dynamic = "force-dynamic";
const schema = z
  .object({
    userId: z.string().min(1).max(191),
    key: z.string().regex(/^[0-9a-f]{64}$/),
    approve: z.boolean(),
    reason: z.string().max(500).optional(),
  })
  .strict();
async function handle(req: NextRequest, write: boolean) {
  const session = await auth();
  if (!session?.user?.id)
    return NextResponse.json(
      { error: "로그인이 필요합니다." },
      { status: 401 },
    );
  try {
    const viewer = {
      ...session.user,
      id: session.user.id,
      role: session.user.role || "",
    };
    if (
      write &&
      (!req.headers.get("content-type")?.includes("application/json") ||
        req.headers.get("sec-fetch-site") === "cross-site")
    )
      throw new ApplyError("요청을 확인해 주세요.", 403);
    const data = write
      ? await decideSeller(
          viewer,
          schema.parse(await req.json().catch(() => null)),
        )
      : await listReviews(viewer, req.nextUrl.searchParams);
    return NextResponse.json(data, {
      headers: { "Cache-Control": "private, no-store" },
    });
  } catch (e) {
    if (e instanceof ApplyError)
      return NextResponse.json({ error: e.message }, { status: e.status });
    if (e instanceof z.ZodError)
      return NextResponse.json(
        { error: "신청 정보와 사유를 확인해 주세요." },
        { status: 400 },
      );
    if (["P2002", "P2034"].includes((e as { code: string }).code))
      return NextResponse.json(
        { error: "이미 처리했거나 상태가 바뀌었습니다. 새로고침해 주세요." },
        { status: 409 },
      );
    return NextResponse.json(
      { error: "승인 정보를 확인할 수 없습니다. 잠시 후 다시 시도해 주세요." },
      { status: 503 },
    );
  }
}
export function GET(req: NextRequest) {
  return handle(req, false);
}
export function POST(req: NextRequest) {
  return handle(req, true);
}
