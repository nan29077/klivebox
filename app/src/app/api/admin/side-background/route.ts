import { NextRequest, NextResponse } from "next/server";
import { revalidatePath } from "next/cache";
import { auth } from "@/lib/auth";
import { setSettings } from "@/lib/settings";
import { SIDE_BACKGROUNDS, SIDE_BACKGROUND_SETTING_KEY } from "@/lib/sideBackgrounds";

export async function PUT(req: NextRequest) {
  try {
    const session = await auth();
    if (session?.user?.role !== "SUPER_ADMIN") {
      return NextResponse.json({ error: "권한이 없습니다" }, { status: 403 });
    }

    const body = await req.json();
    const imageId = body?.imageId;
    if (typeof imageId !== "string" || !SIDE_BACKGROUNDS.some((option) => option.id === imageId)) {
      return NextResponse.json({ error: "올바른 여백 이미지를 선택해 주세요" }, { status: 400 });
    }

    await setSettings({ [SIDE_BACKGROUND_SETTING_KEY]: imageId });
    revalidatePath("/", "layout");
    revalidatePath("/auth/login", "layout");
    return NextResponse.json({ imageId });
  } catch {
    return NextResponse.json({ error: "여백 이미지 저장에 실패했습니다" }, { status: 500 });
  }
}
