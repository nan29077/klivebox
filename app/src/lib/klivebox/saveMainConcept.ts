"use server";

import { revalidatePath } from "next/cache";
import { auth } from "@/lib/auth";
import { prisma } from "@/lib/prisma";
import { mainConceptKey, parseMainConcept, type MainConcept } from "./mainConcept";

export async function saveMainConcept(input: unknown) {
  const session = await auth();
  if (session?.user.role !== "SUPER_ADMIN" || session.user.mfaRequired) {
    return { status: 403, error: "권한이 없습니다." } as const;
  }
  const selected = input as Partial<MainConcept> | null;
  const value = parseMainConcept(input);
  if (selected?.layout !== value.layout || selected?.building !== value.building || selected?.side !== value.side ||
      ((value.layout === "regular" || selected.regular !== undefined) && selected.regular !== value.regular) ||
      (value.layout === "building-v2" && selected?.v2 !== value.v2) || (selected?.v2 !== undefined && selected.v2 !== value.v2) ||
      (selected?.v2Motion !== undefined && typeof selected.v2Motion !== "boolean")) {
    return { status: 400, error: "메인 콘셉트 선택을 확인해 주세요." } as const;
  }
  if (selected.v2Motion === undefined || selected.regular === undefined) {
    const prior = await prisma.setting.findUnique({ where: { key: mainConceptKey }, select: { value: true } });
    const saved = parseMainConcept(prior?.value);
    value.v2Motion = selected.v2Motion ?? saved.v2Motion;
    value.regular = selected.regular ?? saved.regular;
  }
  const serialized = JSON.stringify(value);
  await prisma.setting.upsert({ where: { key: mainConceptKey }, create: { key: mainConceptKey, value: serialized }, update: { value: serialized } });
  revalidatePath("/");
  revalidatePath("/admin/banners");
  revalidatePath("/building-tour/[floor]", "page");
  return { status: 200, value } as const;
}
