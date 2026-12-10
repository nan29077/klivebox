import "server-only";
import { prisma } from "@/lib/prisma";
import { schemas, SETTING_KEYS, type Section } from "./config";
import { isLocalPreview } from "./settings";
import { writeLocalSetting } from "./local-store";

export type SaveResult =
  | { ok: true; value: unknown; version: string }
  | { ok: false; status: number; error: string };

/**
 * 본사 설정 한 섹션을 저장한다. /api/admin/izbeau PUT 과 같은 규칙:
 * 스키마 검증 → 용량 제한 → 원문 버전이 같을 때만 갱신(다른 관리자가 먼저 바꿨으면 409).
 * 개발 미리보기에서는 운영 DB 대신 로컬 설정 파일에 저장한다.
 */
export async function saveSection(section: Section, value: unknown, version: string | null): Promise<SaveResult> {
  const parsed = schemas[section].safeParse(value);
  if (!parsed.success) return { ok: false, status: 400, error: parsed.error.issues[0]?.message ?? "입력값을 확인하세요." };
  const key = SETTING_KEYS[section];
  const raw = JSON.stringify(parsed.data);
  if (Buffer.byteLength(raw, "utf8") > 60000) return { ok: false, status: 400, error: "콘텐츠가 너무 큽니다." };
  const conflict = { ok: false as const, status: 409, error: "다른 관리자가 먼저 수정했습니다. 새로고침 후 다시 시도하세요." };
  try {
    if (isLocalPreview()) {
      if (!(await writeLocalSetting(key, raw, version))) return conflict;
    } else if (version === null) {
      await prisma.setting.create({ data: { key, value: raw } });
    } else {
      const updated = await prisma.$executeRaw`
        UPDATE settings
        SET value = ${raw}, updatedAt = CURRENT_TIMESTAMP(3)
        WHERE \`key\` = ${key} AND BINARY value = BINARY ${version}
      `;
      if (!updated) return conflict;
    }
    return { ok: true, value: parsed.data, version: raw };
  } catch (error) {
    if ((error as { code?: string }).code === "P2002") return conflict;
    console.error("본사 설정 저장 실패");
    return { ok: false, status: 500, error: "저장에 실패했습니다. 잠시 후 다시 시도하세요." };
  }
}
