import { NextRequest, NextResponse } from "next/server";
import { auth } from "@/lib/auth";
import { prisma } from "@/lib/prisma";
import { ALIMTALK_PURPOSES, getAligoTemplates } from "@/lib/alimtalkEngine";
import { registerAligoTemplate, requestAligoTemplateInspection } from "@/lib/aligo";
import { ALIMTALK_TEMPLATE_DRAFTS } from "@/lib/alimtalkTemplateDrafts";

export const dynamic = "force-dynamic";

// GET: 용도별 템플릿 초안 (신청 화면 기본값)
export async function GET() {
  const session = await auth();
  const role = (session?.user as any)?.role;
  if (role !== "SUPER_ADMIN") {
    return NextResponse.json({ error: "권한이 없습니다." }, { status: 403 });
  }
  return NextResponse.json({ drafts: ALIMTALK_TEMPLATE_DRAFTS });
}

/** 본문·버튼에 쓰인 #{변수} 목록 */
function collectVariables(texts: string[]): string[] {
  const found = new Set<string>();
  for (const t of texts) {
    for (const m of (t || "").matchAll(/#\{([^}]+)\}/g)) found.add(m[1].trim());
  }
  return Array.from(found);
}

// POST: 알리고에 템플릿 등록 + (선택) 검수 요청 + (선택) 용도에 연결
// body: { purpose, name, content, buttons: [{name, linkMo, linkPc}], requestInspection?: boolean, mapToPurpose?: boolean }
// 최고관리자 전용 — 카카오 검수 요청은 외부에 영향을 주는 행동이라 파트너에게는 열지 않는다.
export async function POST(req: NextRequest) {
  const session = await auth();
  if ((session?.user as any)?.role !== "SUPER_ADMIN") {
    return NextResponse.json({ error: "최고관리자만 템플릿을 신청할 수 있습니다." }, { status: 403 });
  }

  try {
    const body = await req.json().catch(() => ({}));
    const purpose = String(body?.purpose || "");
    // "FREE" = 자유형식: 용도에 묶이지 않는 템플릿. 변수 제한 없이 등록하고 관리자 자유 발송에서 쓴다.
    const isFree = purpose === "FREE";
    const def = isFree ? null : ALIMTALK_PURPOSES[purpose];
    if (!isFree && !def) return NextResponse.json({ error: "알 수 없는 용도입니다." }, { status: 400 });

    const name = String(body?.name || "").trim();
    const content = String(body?.content || "").trim();
    if (!name) return NextResponse.json({ error: "템플릿명을 입력해 주세요." }, { status: 400 });
    if (!content) return NextResponse.json({ error: "템플릿 본문을 입력해 주세요." }, { status: 400 });
    if (content.length > 1000) {
      return NextResponse.json({ error: "본문은 1,000자 이내여야 합니다." }, { status: 400 });
    }

    const buttons = (Array.isArray(body?.buttons) ? body.buttons : [])
      .map((b: any) => ({
        name: String(b?.name || "").trim(),
        linkMo: String(b?.linkMo || "").trim(),
        linkPc: String(b?.linkPc || "").trim(),
      }))
      .filter((b: any) => b.name)
      .slice(0, 5);
    for (const b of buttons) {
      if (!b.linkMo && !b.linkPc) {
        return NextResponse.json({ error: `버튼 "${b.name}" 의 링크 URL 이 없습니다.` }, { status: 400 });
      }
      for (const url of [b.linkMo, b.linkPc]) {
        if (url && !/^https?:\/\//i.test(url)) {
          return NextResponse.json({ error: `버튼 "${b.name}" 의 URL 은 http(s):// 로 시작해야 합니다.` }, { status: 400 });
        }
      }
    }

    // 코드가 공급하지 않는 변수가 있으면 승인돼도 발송이 안 된다 — 등록 전에 막는다 (자유형식은 제한 없음)
    const used = collectVariables([content, ...buttons.flatMap((b: any) => [b.linkMo, b.linkPc])]);
    const provided = new Set(def?.variables ?? []);
    const unknown = def ? used.filter((v) => !provided.has(v)) : [];
    if (def && unknown.length > 0) {
      return NextResponse.json(
        {
          error: `이 용도에서 쓸 수 없는 변수가 있습니다: ${unknown.join(", ")}. 사용 가능: ${def.variables.map((v) => `#{${v}}`).join(", ")}`,
        },
        { status: 400 },
      );
    }

    // 1) 알리고에 등록 (REG)
    const reg = await registerAligoTemplate({
      name,
      content,
      buttons: buttons.map((b: any) => ({ name: b.name, linkType: "WL" as const, linkMo: b.linkMo || undefined, linkPc: b.linkPc || undefined })),
    });
    if (!reg.ok || !reg.templtCode) {
      return NextResponse.json({ error: reg.error || "알리고 템플릿 등록에 실패했습니다." }, { status: 502 });
    }

    // 2) 검수 요청 (REQ) — 실패해도 등록은 된 상태라 코드와 함께 알려준다
    let inspection: { requested: boolean; error?: string } = { requested: false };
    if (body?.requestInspection !== false) {
      const r = await requestAligoTemplateInspection(reg.templtCode);
      inspection = { requested: r.ok, error: r.ok ? undefined : r.error };
    }

    // 3) 용도에 연결 (승인 전이라 비활성으로 저장 — 승인 후 관리자가 활성화)
    let mapped = false;
    if (!isFree && body?.mapToPurpose !== false) {
      await prisma.alimtalkTemplateSetting.upsert({
        where: { purpose },
        update: { tplCode: reg.templtCode, enabled: false },
        create: { purpose, tplCode: reg.templtCode, enabled: false },
      });
      mapped = true;
    }

    // 목록 캐시 갱신 (화면에 바로 보이게)
    await getAligoTemplates(true).catch(() => []);

    return NextResponse.json({
      success: true,
      tplCode: reg.templtCode,
      tplName: reg.templtName || name,
      inspStatus: inspection.requested ? "REQ" : reg.inspStatus || "REG",
      inspection,
      mapped,
      message: inspection.requested
        ? `템플릿이 등록되고 카카오 검수가 요청되었습니다 (${reg.templtCode}). 승인까지 보통 4~5일 걸립니다.`
        : `템플릿이 등록되었습니다 (${reg.templtCode}).${inspection.error ? ` 검수 요청은 실패했습니다: ${inspection.error}` : ""}`,
    });
  } catch (e: any) {
    console.error("[alimtalk template register]", e?.message || e);
    return NextResponse.json({ error: "템플릿 신청 처리 중 오류가 발생했습니다." }, { status: 500 });
  }
}
