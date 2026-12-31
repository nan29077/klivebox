// 몰 이메일 회원가입 (2026-11-22) — 소셜 로그인 없이 이메일로만 가입한다.
//  mode "buyer"   : 구매자. 쿠폰·추천 코드가 있어야만 가입된다(코드 없으면 초대 전용 안내). 가입 후 /mall/join 에서 휴대폰 확인 → 몰 회원 등록
//  mode "account" : 인플루언서·바이어(브랜드사) 가입 신청(총판·파트너는 최고관리자가 직접 생성). 계정을 만들고 신청서를 함께 접수 → 최고관리자 승인 대기
import { transactionWithRetry } from "@/lib/txRetry";
import { NextRequest, NextResponse } from "next/server";
import bcrypt from "bcryptjs";
import { prisma } from "@/lib/prisma";
import { ApplyError, submitApplication, validateApplication } from "@/lib/accountApply";
import { accountTablesReady } from "@/lib/mall/accounts";
import { lookupCode, normalizeCode } from "@/lib/mall/core";
import { mallReady } from "@/lib/mall/server";
import { INVITE_ONLY_MESSAGE } from "@/lib/accountLabels";
import { signupBlocked, signupSucceeded } from "@/lib/simpleRateLimit";

export const dynamic = "force-dynamic";

const str = (v: unknown, max = 200) => (typeof v === "string" ? v.trim().slice(0, max) : "");

export async function POST(req: NextRequest) {
  try {
    const limited = signupBlocked(req, "mall-signup");
    if (limited) return NextResponse.json({ error: limited }, { status: 429 });
    const b = await req.json().catch(() => ({}));
    const mode = b.mode === "account" ? "account" : "buyer";
    const email = str(b.email, 120).toLowerCase();
    const password = typeof b.password === "string" ? b.password : "";
    const name = str(b.name, 40);
    const phone = str(b.phone, 20).replace(/[^0-9]/g, "");

    if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email)) throw new ApplyError("이메일 형식을 확인해 주세요.");
    if (password.length < 8 || password.length > 72 || !/[A-Za-z]/.test(password) || !/[0-9]/.test(password))
      throw new ApplyError("비밀번호는 영문과 숫자를 섞어 8자 이상으로 정해 주세요.");
    if (!name) throw new ApplyError("이름을 입력해 주세요.");
    if (!/^01[016789][0-9]{7,8}$/.test(phone)) throw new ApplyError("휴대폰 번호를 확인해 주세요. (예: 01012345678)");
    if (b.agree !== true) throw new ApplyError("약관과 개인정보 수집·이용에 동의해 주세요.");

    // 유형별 확인을 계정 만들기 전에 끝낸다(실패하면 아무것도 안 만든다)
    let code = "";
    let application: ReturnType<typeof validateApplication> | null = null;
    if (mode === "buyer") {
      code = normalizeCode(str(b.code, 40));
      if (!code) throw new ApplyError(INVITE_ONLY_MESSAGE, 403);
      if (!(await mallReady())) throw new ApplyError("지금은 가입을 받을 수 없어요. 잠시 후 다시 시도해 주세요.", 503);
      const found = await lookupCode(prisma, code);
      if (found.kind === "INVALID") throw new ApplyError(`${found.reason} ${INVITE_ONLY_MESSAGE}`, 403);
    } else {
      if (!(await accountTablesReady())) throw new ApplyError("가입 신청 기능이 아직 준비 중이에요. 잠시 후 다시 시도해 주세요.", 503);
      application = validateApplication({ ...b, name, phone, email, agree: true });
    }

    if (await prisma.user.findUnique({ where: { email }, select: { id: true } }))
      throw new ApplyError("이미 가입된 이메일이에요. 로그인해 주세요.", 409);

    const hash = await bcrypt.hash(password, 12);
    await transactionWithRetry(prisma, async (tx: any) => {
      const user = await tx.user.create({
        data: { email, name, password: hash, role: "BUYER", phone, isActive: true },
        select: { id: true },
      });
      if (application) await submitApplication(tx, user.id, application);
    });

    signupSucceeded(req, "mall-signup");
    return NextResponse.json({
      ok: true,
      next: mode === "buyer" ? `/mall/join?code=${encodeURIComponent(code)}` : "/mall/apply",
    });
  } catch (e) {
    if (e instanceof ApplyError) return NextResponse.json({ error: e.message }, { status: e.status });
    if ((e as any)?.code === "P2002") return NextResponse.json({ error: "이미 가입된 이메일이에요. 로그인해 주세요." }, { status: 409 });
    console.error("[mall/signup]", e);
    return NextResponse.json({ error: "가입 처리 중 오류가 발생했어요." }, { status: 500 });
  }
}
