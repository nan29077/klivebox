// 인플루언서·바이어(브랜드사) 가입 신청 (2026-11-22, 2026-11-23) — GET 내 신청 상태 / POST 신청·다시 신청
import { transactionWithRetry } from "@/lib/txRetry";
import { NextRequest, NextResponse } from "next/server";
import { auth } from "@/lib/auth";
import { prisma } from "@/lib/prisma";
import { ApplyError, applyState, submitApplication, validateApplication } from "@/lib/accountApply";
import { getSocialPhone } from "@/lib/socialPhone";

export const dynamic = "force-dynamic";

function fail(e: unknown) {
  if (e instanceof ApplyError) return NextResponse.json({ error: e.message }, { status: e.status });
  console.error("[account/apply]", e);
  return NextResponse.json({ error: "처리 중 오류가 발생했습니다." }, { status: 500 });
}

export async function GET() {
  const session = await auth();
  if (!session?.user?.id) return NextResponse.json({ error: "로그인이 필요합니다." }, { status: 401 });
  try {
    const st = await applyState(prisma, session.user.id);
    const socialPhone = (await getSocialPhone(session.user.id).catch(() => null))?.phone ?? null;
    return NextResponse.json({
      ready: st.ready,
      existingRole: st.existingRole,
      prefill: { name: st.user.name ?? "", email: st.user.email?.endsWith("@no-email.local") ? "" : st.user.email ?? "", phone: socialPhone ?? st.user.phone ?? "" },
      application: st.app
        ? {
            type: st.app.type,
            status: st.app.status,
            name: st.app.name,
            phone: st.app.phone,
            email: st.app.email,
            partnerCode: st.app.partnerCode,
            data: JSON.parse(st.app.data || "{}"),
            rejectReason: st.app.rejectReason,
            submittedAt: st.app.submittedAt,
          }
        : null,
    });
  } catch (e) {
    return fail(e);
  }
}

export async function POST(req: NextRequest) {
  const session = await auth();
  if (!session?.user?.id) return NextResponse.json({ error: "로그인이 필요합니다." }, { status: 401 });
  try {
    // 이미 계정이 있거나 승인 대기 중이면 입력 검사보다 먼저 알려 준다
    const st = await applyState(prisma, session.user.id);
    if (st.existingRole) throw new ApplyError("이미 계정이 있어요. 해당 계정 화면에서 이용해 주세요.", 409);
    if (st.app?.status === "PENDING") throw new ApplyError("이미 가입 신청이 접수되어 승인을 기다리고 있어요.", 409);
    const input = validateApplication(await req.json().catch(() => ({})));
    const userId = session.user.id;
    const app = await transactionWithRetry(prisma, async (tx) => {
      await tx.$queryRaw`SELECT id FROM users WHERE id = ${userId} FOR UPDATE`;
      return submitApplication(tx, userId, input);
    });
    return NextResponse.json({ ok: true, status: app?.status });
  } catch (e) {
    return fail(e);
  }
}
