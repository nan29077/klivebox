// 숏폼 좋아요(누르기/취소) — 로그인 회원은 회원 기준, 비로그인은 쿠키 기준으로 한 번만
import { NextRequest, NextResponse } from "next/server";
import { randomBytes } from "crypto";
import { prisma } from "@/lib/prisma";
import { recordShortFormEvent, sessionUser, shortformReady } from "@/lib/shortform/server";

export const dynamic = "force-dynamic";
const COOKIE = "sf_vk";

export async function POST(req: NextRequest) {
  const b = await req.json().catch(() => ({}));
  const id = String(b?.id ?? "").slice(0, 40);
  if (!id || id.startsWith("demo-")) return NextResponse.json({ liked: !!b?.like, count: null });
  if (!(await shortformReady())) return NextResponse.json({ error: "준비 중이에요." }, { status: 503 });
  const sf = await prisma.shortForm.findUnique({ where: { id }, select: { id: true, isPublished: true } });
  if (!sf?.isPublished) return NextResponse.json({ error: "숏폼을 찾을 수 없어요." }, { status: 404 });
  const u = await sessionUser();
  let anon = req.cookies.get(COOKIE)?.value ?? "";
  const res = NextResponse.json({});
  if (!u && !/^[a-z0-9]{16,40}$/.test(anon)) {
    anon = randomBytes(12).toString("hex");
    res.cookies.set(COOKIE, anon, { httpOnly: true, sameSite: "lax", maxAge: 365 * 86400, path: "/" });
  }
  const viewerKey = u ? "u:" + u.id : "a:" + anon;
  const want = b?.like !== false;
  const existing = await prisma.shortFormLike.findUnique({ where: { shortFormId_viewerKey: { shortFormId: id, viewerKey } } });
  if (want && !existing) {
    try {
      await prisma.shortFormLike.create({ data: { shortFormId: id, viewerKey } });
      await recordShortFormEvent(id, { type: "like" });
    } catch {
      /* 동시에 두 번 눌러도 한 번만 */
    }
  } else if (!want && existing) {
    const del = await prisma.shortFormLike.deleteMany({ where: { id: existing.id } });
    if (del.count) await recordShortFormEvent(id, { type: "unlike" });
  }
  const count = (await prisma.shortForm.findUnique({ where: { id }, select: { likeCount: true } }))?.likeCount ?? 0;
  const out = NextResponse.json({ liked: want, count });
  res.cookies.getAll().forEach((c) => out.cookies.set(c));
  return out;
}
