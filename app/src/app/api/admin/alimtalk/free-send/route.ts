import { NextRequest, NextResponse } from "next/server";
import { auth } from "@/lib/auth";
import { prisma } from "@/lib/prisma";
import { normalizePhone } from "@/lib/aligo";
import { getAligoTemplates, sendFreeAlimtalk, templateVariables } from "@/lib/alimtalkEngine";

export const dynamic = "force-dynamic";

// 수신 대상 종류
//  - MANUAL : 관리자가 번호를 직접 입력
//  - SELLERS: 승인된 라이브 셀러 전체 (셀러 계정 전화번호)
//  - BUYERS : 구매자 전체 중 알림 수신 동의(notifyOrder) 회원
type Audience = "MANUAL" | "SELLERS" | "BUYERS";
const AUDIENCES: Audience[] = ["MANUAL", "SELLERS", "BUYERS"];
const MAX_MANUAL = 500;

type Recipient = { phone: string; name: string | null };

async function requireSuperAdmin() {
  const session = await auth();
  if ((session?.user as any)?.role !== "SUPER_ADMIN") return null;
  return session!.user as any;
}

function dedupe(list: Recipient[]): Recipient[] {
  const seen = new Set<string>();
  const out: Recipient[] = [];
  for (const r of list) {
    if (seen.has(r.phone)) continue;
    seen.add(r.phone);
    out.push(r);
  }
  return out;
}

async function resolveAudience(audience: Audience, manualPhones: string[]): Promise<Recipient[]> {
  if (audience === "MANUAL") {
    return dedupe(
      manualPhones
        .slice(0, MAX_MANUAL)
        .map((p) => normalizePhone(p))
        .filter((p): p is string => Boolean(p))
        .map((phone) => ({ phone, name: null })),
    );
  }
  if (audience === "SELLERS") {
    const rows = await prisma.sellerProfile.findMany({
      where: { isApproved: true, user: { isActive: true } },
      select: { shopName: true, user: { select: { name: true, phone: true } } },
    });
    const out: Recipient[] = [];
    for (const r of rows) {
      const phone = normalizePhone(r.user.phone);
      if (phone) out.push({ phone, name: r.user.name || r.shopName });
    }
    return dedupe(out);
  }
  const rows = await prisma.buyerProfile.findMany({
    where: { notifyOrder: true, user: { isActive: true, role: "BUYER" } },
    select: { user: { select: { name: true, phone: true } } },
  });
  const out: Recipient[] = [];
  for (const r of rows) {
    const phone = normalizePhone(r.user.phone);
    if (phone) out.push({ phone, name: r.user.name });
  }
  return dedupe(out);
}

// GET ?audience=SELLERS|BUYERS → 발송 가능 인원 수 (미리보기), ?tplCode=... → 템플릿 변수 목록
export async function GET(req: NextRequest) {
  if (!(await requireSuperAdmin())) return NextResponse.json({ error: "권한이 없습니다." }, { status: 403 });
  const sp = req.nextUrl.searchParams;
  const out: any = {};
  const audience = sp.get("audience") as Audience | null;
  if (audience && audience !== "MANUAL" && AUDIENCES.includes(audience)) {
    out.count = (await resolveAudience(audience, [])).length;
  }
  const tplCode = sp.get("tplCode");
  if (tplCode) {
    const tpl = (await getAligoTemplates()).find((t) => t.templtCode === tplCode);
    out.variables = tpl ? templateVariables(tpl) : [];
    out.approved = tpl?.inspStatus === "APR";
  }
  return NextResponse.json(out);
}

// POST { tplCode, variables: {변수: 값}, audience, phones?: string[] , note? }
export async function POST(req: NextRequest) {
  const admin = await requireSuperAdmin();
  if (!admin) return NextResponse.json({ error: "권한이 없습니다." }, { status: 403 });

  try {
    const body = await req.json().catch(() => ({}));
    const tplCode = String(body?.tplCode || "").trim();
    if (!tplCode) return NextResponse.json({ error: "템플릿을 선택해 주세요." }, { status: 400 });
    const audience = String(body?.audience || "MANUAL") as Audience;
    if (!AUDIENCES.includes(audience)) return NextResponse.json({ error: "수신 대상이 올바르지 않습니다." }, { status: 400 });

    const variables: Record<string, string> = {};
    if (body?.variables && typeof body.variables === "object") {
      for (const [k, v] of Object.entries(body.variables)) variables[String(k).trim()] = String(v ?? "").trim();
    }
    const phones: string[] = Array.isArray(body?.phones) ? body.phones.map((p: unknown) => String(p)) : [];

    const recipients = await resolveAudience(audience, phones);
    if (recipients.length === 0) {
      return NextResponse.json({ error: "보낼 수 있는 수신자가 없습니다 (전화번호 형식을 확인하세요)." }, { status: 400 });
    }

    const result = await sendFreeAlimtalk({
      tplCode,
      variables,
      recipients,
      note: `관리자 자유 발송 (${admin.email || admin.id}) · 대상 ${audience}`,
    });

    if (!result.ok && result.attempted === 0) {
      return NextResponse.json({ error: result.reason || "발송에 실패했습니다.", missingVariables: result.missingVariables }, { status: 400 });
    }
    return NextResponse.json({
      success: result.ok,
      attempted: result.attempted,
      successCount: result.successCount,
      failCount: result.failCount,
      message:
        result.failCount === 0
          ? `${result.successCount.toLocaleString("ko-KR")}건 접수되었습니다.`
          : `${result.successCount.toLocaleString("ko-KR")}건 접수, ${result.failCount.toLocaleString("ko-KR")}건 실패${result.reason ? ` (${result.reason})` : ""}`,
    });
  } catch (e: any) {
    console.error("[alimtalk free-send]", e?.message || e);
    return NextResponse.json({ error: "발송 처리 중 오류가 발생했습니다." }, { status: 500 });
  }
}
