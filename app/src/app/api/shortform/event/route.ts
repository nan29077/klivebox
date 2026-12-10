// 숏폼 시청 성과 기록 — 조회(같은 사람 30분에 1번)·끝까지 봄·시청 시간·상품 클릭
import { NextRequest, NextResponse } from "next/server";
import { prisma } from "@/lib/prisma";
import { recordShortFormEvent, shortformReady } from "@/lib/shortform/server";

export const dynamic = "force-dynamic";
const COOKIE = "sf_seen";

export async function POST(req: NextRequest) {
  try {
    const b = await req.json().catch(() => ({}));
    const id = String(b?.id ?? "").slice(0, 40);
    const type = String(b?.type ?? "");
    if (!id || id.startsWith("demo-") || !["view", "complete", "click", "watch"].includes(type)) return NextResponse.json({ ok: true });
    if (!(await shortformReady())) return NextResponse.json({ ok: true });
    const sf = await prisma.shortForm.findUnique({ where: { id }, select: { id: true, isPublished: true } });
    if (!sf?.isPublished) return NextResponse.json({ ok: true });
    const res = NextResponse.json({ ok: true });
    if (type === "view" || type === "complete") {
      // 30분 안에 같은 숏폼을 다시 보면 조회수를 세지 않는다
      const now = Math.floor(Date.now() / 60000);
      const seen = (req.cookies.get(COOKIE)?.value ?? "").split(".").filter(Boolean).map((s) => s.split(":"));
      const key = `${type[0]}${id}`;
      const recent = seen.find(([k, t]) => k === key && now - Number(t) < 30);
      if (recent) return res;
      const keep = seen.filter(([, t]) => now - Number(t) < 30).slice(-40);
      keep.push([key, String(now)]);
      res.cookies.set(COOKIE, keep.map((p) => p.join(":")).join("."), { httpOnly: true, sameSite: "lax", maxAge: 1800, path: "/" });
      await recordShortFormEvent(id, { type: type as "view" | "complete" });
      return res;
    }
    if (type === "watch") await recordShortFormEvent(id, { type: "watch", watchSeconds: Number(b?.seconds) || 0 }).catch(() => {});
    if (type === "click") await recordShortFormEvent(id, { type: "click", itemId: b?.itemId ? String(b.itemId).slice(0, 40) : undefined });
    return res;
  } catch {
    return NextResponse.json({ ok: true });
  }
}
