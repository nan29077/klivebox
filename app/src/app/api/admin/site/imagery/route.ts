import { NextRequest, NextResponse } from "next/server";
import { revalidatePath } from "next/cache";
import { auth } from "@/lib/auth";
import { prisma } from "@/lib/prisma";
import { isSiteImage, landingKey, landingSections, mallAppearanceKey, validateMallAppearance } from "@/lib/klivebox/siteImagery";

export async function PUT(request: NextRequest) {
  const session = await auth();
  if (session?.user.role !== "SUPER_ADMIN" || session.user.mfaRequired) {
    return NextResponse.json({ error: "관리자 권한이 필요합니다." }, { status: 403 });
  }
  const input = await request.json().catch(() => null);
  const images = input?.value;
  const landing = input?.kind === "landing";
  const value = landing && images && landingSections.every(section => isSiteImage(images[section.id]))
    ? Object.fromEntries(landingSections.map(section => [section.id, images[section.id]]))
    : input?.kind === "mall" ? validateMallAppearance(input.value) : null;
  if (!value) return NextResponse.json({ error: "이미지와 입력값을 확인해 주세요." }, { status: 400 });

  const key = landing ? landingKey : mallAppearanceKey;
  const stored = JSON.stringify(value);
  await prisma.setting.upsert({ where: { key }, create: { key, value: stored }, update: { value: stored } });
  for (const path of landing ? ["/", "/site-preview", "/main-preview", "/admin/banners"] : ["/mall", "/admin/mall"]) revalidatePath(path);
  return NextResponse.json({ ok: true });
}
