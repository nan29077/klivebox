import { NextRequest, NextResponse } from "next/server";
import { auth } from "@/lib/auth";
import { prisma } from "@/lib/prisma";
import { schemas, SETTING_KEYS, type Section } from "@/lib/izbeau/config";
import { getIzbeauSettings, isLocalPreview } from "@/lib/izbeau/settings";
import { writeLocalSetting } from "@/lib/izbeau/local-store";

export const dynamic = "force-dynamic";
export async function GET() {
  const session = await auth();
  if (session?.user?.role !== "SUPER_ADMIN")
    return NextResponse.json({ error: "권한이 없습니다." }, { status: 403 });
  return NextResponse.json(await getIzbeauSettings(), {
    headers: { "Cache-Control": "no-store" },
  });
}
export async function PUT(request: NextRequest) {
  const session = await auth();
  if (session?.user?.role !== "SUPER_ADMIN")
    return NextResponse.json({ error: "권한이 없습니다." }, { status: 403 });
  const body = await request.json().catch(() => null);
  if (
    !body ||
    typeof body.section !== "string" ||
    !Object.hasOwn(SETTING_KEYS, body.section) ||
    !(typeof body.version === "string" || body.version === null)
  ) {
    return NextResponse.json(
      { error: "설정과 저장 버전을 확인하세요." },
      { status: 400 },
    );
  }
  const section = body.section as Section;
  const parsed = schemas[section].safeParse(body.value);
  if (!parsed.success)
    return NextResponse.json(
      { error: parsed.error.issues[0]?.message ?? "입력값을 확인하세요." },
      { status: 400 },
    );
  const key = SETTING_KEYS[section];
  const value = JSON.stringify(parsed.data);
  // MySQL Setting.value TEXT 용량 안에서 저장한다.
  if (Buffer.byteLength(value, "utf8") > 60000)
    return NextResponse.json(
      { error: "콘텐츠가 너무 큽니다." },
      { status: 400 },
    );
  try {
    if (isLocalPreview()) {
      if (!(await writeLocalSetting(key, value, body.version)))
        return NextResponse.json(
          { error: "다른 탭에서 먼저 수정했습니다. 새로고침해 주세요." },
          { status: 409 },
        );
    } else if (body.version === null) {
      await prisma.setting.create({ data: { key, value } });
    } else {
      // MySQL의 기본 collation은 대소문자를 무시하므로 원문 버전을 BINARY로 비교한다.
      const updated = await prisma.$executeRaw`
        UPDATE settings
        SET value = ${value}, updatedAt = CURRENT_TIMESTAMP(3)
        WHERE \`key\` = ${key} AND BINARY value = BINARY ${body.version}
      `;
      if (!updated)
        return NextResponse.json(
          {
            error:
              "다른 관리자가 먼저 수정했습니다. 새로고침 후 다시 편집하세요.",
          },
          { status: 409 },
        );
    }
    return NextResponse.json(
      { value: parsed.data, version: value },
      { headers: { "Cache-Control": "no-store" } },
    );
  } catch (error) {
    if ((error as { code?: string }).code === "P2002")
      return NextResponse.json(
        { error: "다른 관리자가 먼저 저장했습니다. 새로고침해 주세요." },
        { status: 409 },
      );
    console.error("본사 설정 저장 실패");
    return NextResponse.json(
      { error: "저장에 실패했습니다. 잠시 후 다시 시도하세요." },
      { status: 500 },
    );
  }
}
