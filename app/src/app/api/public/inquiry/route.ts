import { createNotification, notifyAdmins } from "@/lib/notifications";
import { isReadonlyPreview } from "@/lib/hq/readonly";
import { NextRequest, NextResponse } from "next/server";
import { auth } from "@/lib/auth";
import { prisma } from "@/lib/prisma";
import { cleanPagePath, cleanShopSlug } from "@/lib/inquirySource";
import {
  adminInquiry,
  inquiryInbox,
  matchesInquiryReceipt,
  newInquiryReceipt,
  publicInquiry,
  type InboxInquiry,
} from "@/lib/inquiryInbox";
export const runtime = "nodejs";
export const dynamic = "force-dynamic";
async function resolveShop(slug: string | null) {
  if (!slug) return null;
  try {
    return await prisma.sellerProfile.findUnique({
      where: { slug },
      select: { slug: true, shopName: true },
    });
  } catch {
    return null;
  }
}
const privateResponse = { headers: { "Cache-Control": "private, no-store" } };

export async function GET(req: NextRequest) {
  try {
    const id = req.nextUrl.searchParams.get("id");
    if (id) {
      const token = req.headers.get("x-inquiry-receipt") ?? "";
      if (!/^[A-Za-z0-9_-]{1,80}$/.test(id) || !/^[A-Za-z0-9_-]{32,96}$/.test(token)) {
        return NextResponse.json({ error: "접수 코드를 확인해 주세요." }, { ...privateResponse, status: 404 });
      }
      const item = (await inquiryInbox().read()).find((i) => i.id === id && i.via === "MAIN");
      if (!item || !matchesInquiryReceipt(item.receiptHash, token)) {
        return NextResponse.json({ error: "접수 코드를 확인해 주세요." }, { ...privateResponse, status: 404 });
      }
      return NextResponse.json(publicInquiry(item), privateResponse);
    }
    const session = await auth();
    if (session?.user?.role !== "SUPER_ADMIN" || session.user.mfaRequired)
      return NextResponse.json({ error: "권한이 없습니다" }, { status: 403 });
    const list = await inquiryInbox().read();
    list.sort((a, b) => b.createdAt.localeCompare(a.createdAt));
    return NextResponse.json(list.map(adminInquiry), privateResponse);
  } catch {
    return NextResponse.json(
      { error: "문의를 불러올 수 없습니다" },
      { status: 500 },
    );
  }
}
export async function POST(req: NextRequest) {
  try {
    const body = await req.json(),
      name = String(body.name ?? "")
        .trim()
        .slice(0, 100),
      email = String(body.email ?? "")
        .trim()
        .slice(0, 254),
      message = String(body.message ?? "")
        .trim()
        .slice(0, 4000),
      category =
        String(body.category ?? "1:1 채팅")
          .trim()
          .slice(0, 100) || "1:1 채팅";
    if (!name || !email || !message)
      return NextResponse.json(
        { error: "이름, 이메일, 문의 내용을 모두 입력해 주세요" },
        { status: 400 },
      );
    if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email))
      return NextResponse.json(
        { error: "올바른 이메일 형식이 아닙니다" },
        { status: 400 },
      );
    const session = await auth();
    const shop = await resolveShop(cleanShopSlug(body.shopSlug));
    const receipt = shop ? null : newInquiryReceipt();
    const item: InboxInquiry = {
      id: Date.now() + "-" + Math.random().toString(36).slice(2, 8),
      name,
      email,
      category,
      message,
      reply: null,
      status: "pending",
      createdAt: new Date().toISOString(),
      via: shop ? "SHOP" : "MAIN",
      userId: session?.user?.id ?? null,
      shopSlug: shop?.slug ?? null,
      shopName: shop?.shopName ?? null,
      pagePath: cleanPagePath(body.pagePath),
      ...(receipt && { receiptHash: receipt.receiptHash }),
    };
    await inquiryInbox().mutate((list) => {
      list.push(item);
    });
    if (!isReadonlyPreview()) await notifyAdmins({
      title: shop ? "셀러샵 문의 접수" : "일반 문의 접수",
      message: shop ? `${shop.shopName} 셀러샵에 새 문의가 접수됐어요.` : "K 라이브 박스에 새 문의가 접수됐어요.",
      type: "system", linkUrl: "/admin/inquiries", eventKey: `inquiry:${item.id}:received`,
    }).catch(() => console.error("문의 접수 알림 실패"));
    return NextResponse.json({ ok: true, id: item.id, ...(receipt && { receiptToken: receipt.token }) }, privateResponse);
  } catch {
    return NextResponse.json(
      { error: "문의 접수에 실패했습니다" },
      { status: 500 },
    );
  }
}
export async function PATCH(req: NextRequest) {
  try {
    const session = await auth();
    if (session?.user?.role !== "SUPER_ADMIN" || session.user.mfaRequired)
      return NextResponse.json({ error: "권한이 없습니다" }, { status: 403 });
    const body = await req.json(),
      id = String(body.id ?? "").trim(),
      reply = String(body.reply ?? "")
        .trim()
        .slice(0, 6000);
    if (!id || !reply)
      return NextResponse.json(
        { error: "문의 ID와 답변을 확인해 주세요" },
        { status: 400 },
      );
    const item = await inquiryInbox().mutate((list) => {
      const index = list.findIndex((i) => i.id === id);
      if (index < 0) return null;
      const prev = list[index].reply?.trim();
      list[index] = {
        ...list[index],
        reply: prev ? prev + "\n\n" + reply : reply,
        status: "replied",
        repliedAt: new Date().toISOString(),
      };
      return list[index];
    });
    if (!item)
      return NextResponse.json(
        { error: "문의를 찾을 수 없습니다" },
        { status: 404 },
      );
    if (item.userId && !isReadonlyPreview()) await createNotification({
      userId: item.userId, type: "system", title: "문의에 답변이 도착했어요",
      message: reply.slice(0, 300),
      ...(item.via === "MALL" ? { linkUrl: "/mall/my?tab=cs" } : {}),
      eventKey: `inquiry:${item.id}:reply:${item.repliedAt}`,
    });
    return NextResponse.json({ ok: true, inquiry: adminInquiry(item) });
  } catch {
    return NextResponse.json(
      { error: "답변 저장에 실패했습니다" },
      { status: 500 },
    );
  }
}
