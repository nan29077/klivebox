import { NextResponse } from "next/server";
import { brandText } from "@/lib/brandText";
import { prisma } from "@/lib/prisma";

export const dynamic = "force-dynamic";

export async function GET() {
  const notices = await prisma.notice.findMany({
    where: { isActive: true },
    orderBy: [{ isPinned: "desc" }, { createdAt: "desc" }],
  });
  return NextResponse.json(notices.map((n) => ({ ...n, title: brandText(n.title), content: brandText(n.content) })));
}
