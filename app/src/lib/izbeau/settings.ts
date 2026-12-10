import "server-only";
import { cache } from "react";
import { prisma } from "@/lib/prisma";
import { decodeSettings, SETTING_KEYS, SECTIONS, type Section } from "./config";
import { readLocalSettings } from "./local-store";

export const isLocalPreview = () =>
  process.env.NODE_ENV !== "production" &&
  process.env.IZBEAU_LOCAL_PREVIEW === "1";
export const getIzbeauSettings = cache(async () => {
  // 로컬 화면 검증은 운영 DB와 분리해 기본 콘텐츠를 사용한다.
  const rows = isLocalPreview()
    ? []
    : await prisma.setting
        .findMany({
          where: { key: { in: Object.values(SETTING_KEYS) } },
          select: { key: true, value: true },
        })
        .catch(() => []);
  const values = isLocalPreview()
    ? await readLocalSettings()
    : Object.fromEntries(rows.map((row) => [row.key, row.value]));
  return {
    config: decodeSettings(values),
    versions: Object.fromEntries(
      SECTIONS.map((section) => [
        section,
        values[SETTING_KEYS[section]] ?? null,
      ]),
    ) as Record<Section, string | null>,
  };
});
