import { createNotification, notifyAdmins } from "@/lib/notifications";
import { isReadonlyPreview } from "@/lib/hq/readonly";
import { NextRequest, NextResponse } from "next/server";
import { auth } from "@/lib/auth";
import { prisma } from "@/lib/prisma";
import { lookupBlocked } from "@/lib/simpleRateLimit";
import { cleanPagePath, cleanShopSlug } from "@/lib/inquirySource";
import { randomUUID } from "node:crypto";
import {
  adminInquiry,
  inquiryConversation,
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
const inquiryIdPattern = /^[A-Za-z0-9_-]{1,80}$/;
const receiptPattern = /^[A-Za-z0-9_-]{32,96}$/;
const invalidReceipt = () => NextResponse.json(
  { error: "접수 코드를 확인해 주세요." }, { ...privateResponse, status: 404 },
);

export async function GET(req: NextRequest) {
  try {
    const id = req.nextUrl.searchParams.get("id");
    if (id) {
      const token = req.headers.get("x-inquiry-receipt") ?? "";
      if (!inquiryIdPattern.test(id) || !receiptPattern.test(token)) return invalidReceipt();
      const item = (await inquiryInbox().read()).find((i) => i.id === id && i.via === "MAIN");
      if (!item || !matchesInquiryReceipt(item.receiptHash, token)) return invalidReceipt();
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
    const blocked = lookupBlocked(req, "public-inquiry", 5);
    if (blocked) return NextResponse.json({ error: blocked }, { status: 429 });
    const session = await auth();
    const shop = await resolveShop(cleanShopSlug(body.shopSlug));
    const receipt = shop ? null : newInquiryReceipt();
    const item: InboxInquiry = {
      id: randomUUID(),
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
      type: "system", linkUrl: `/admin/inquiries?id=${item.id}`, eventKey: `inquiry:${item.id}:received`,
    }).catch(() => console.error("문의 접수 알림 실패"));
    return NextResponse.json({ ok: true, id: item.id, ...(receipt && { receiptToken: receipt.token }) }, privateResponse);
  } catch {
    return NextResponse.json(
      { error: "문의 접수에 실패했습니다" },
      { status: 500 },
    );
  }
}

async function followUp(req: NextRequest, id: string, message: unknown) {
  const token = req.headers.get("x-inquiry-receipt") ?? "";
  if (!inquiryIdPattern.test(id) || !receiptPattern.test(token)) return invalidReceipt();
  const text = typeof message === "string" ? message.trim() : "";
  if (!text || text.length > 3800) {
    return NextResponse.json({ error: "추가 문의는 1자 이상 3,800자 이하로 입력해 주세요." }, { ...privateResponse, status: 400 });
  }
  const inbox = inquiryInbox();
  const saved = (await inbox.read()).find((i) => i.id === id && i.via === "MAIN");
  if (!saved || !matchesInquiryReceipt(saved.receiptHash, token)) return invalidReceipt();
  const entry = { id: randomUUID(), sender: "visitor" as const, text, createdAt: new Date().toISOString() };
  const result = await inbox.mutate((list) => {
    const item = list.find((i) => i.id === id && i.via === "MAIN");
    if (!item || !matchesInquiryReceipt(item.receiptHash, token)) return { kind: "missing" } as const;
    const conversation = inquiryConversation(item);
    if (conversation.filter((entry) => entry.sender === "visitor").length >= 50) return { kind: "full" } as const;
    item.conversation = [...conversation, entry];
    item.status = "pending";
    return { kind: "saved", item } as const;
  });
  if (result.kind === "missing") return invalidReceipt();
  if (result.kind === "full") return NextResponse.json(
    { error: "이 문의에 추가로 남길 수 있는 메시지가 모두 찼습니다. 새 문의를 접수해 주세요." }, { ...privateResponse, status: 409 },
  );
  if (!isReadonlyPreview()) await notifyAdmins({
    title: "고객센터 추가 문의", message: "기존 문의에 새 메시지가 도착했어요.",
    type: "system", linkUrl: `/admin/inquiries?id=${id}`, eventKey: `inquiry:${id}:follow-up:${entry.id}`,
  });
  return NextResponse.json(publicInquiry(result.item), privateResponse);
}

export async function PATCH(req: NextRequest) {
  try {
    const body = await req.json(), id = String(body?.id ?? "").trim();
    if (body?.action === "follow-up") return await followUp(req, id, body.message);
    const session = await auth();
    if (session?.user?.role !== "SUPER_ADMIN" || session.user.mfaRequired)
      return NextResponse.json({ error: "권한이 없습니다" }, { status: 403 });
    const reply = String(body?.reply ?? "")
        .trim()
        .slice(0, 6000);
    if (!id || !reply)
      return NextResponse.json(
        { error: "문의 ID와 답변을 확인해 주세요" },
        { status: 400 },
      );
    const result = await inquiryInbox().mutate((list) => {
      const index = list.findIndex((i) => i.id === id);
      if (index < 0) return { kind: "missing" } as const;
      const current = list[index];
      const history = inquiryConversation(current);
      const latest = history[history.length - 1]?.id ?? null;
      if (body.lastMessageId !== undefined && body.lastMessageId !== latest) {
        return { kind: "changed", item: current } as const;
      }
      const prev = current.reply?.trim();
      const repliedAt = new Date().toISOString();
      const conversation = current.via === "MAIN" && current.receiptHash ? [
        ...history,
        { id: randomUUID(), sender: "support" as const, text: reply, createdAt: repliedAt },
      ] : undefined;
      list[index] = {
        ...current,
        reply: prev ? prev + "\n\n" + reply : reply,
        status: "replied",
        repliedAt,
        ...(conversation && { conversation }),
      };
      return { kind: "saved", item: list[index] } as const;
    });
    if (result.kind === "missing")
      return NextResponse.json(
        { error: "문의를 찾을 수 없습니다" },
        { status: 404 },
      );
    if (result.kind === "changed") return NextResponse.json({
      error: "새 메시지가 도착했습니다. 대화를 확인한 뒤 답변을 전송해 주세요.",
      inquiry: adminInquiry(result.item),
    }, { ...privateResponse, status: 409 });
    const item = result.item;
    if (item.userId && !isReadonlyPreview()) await createNotification({
      userId: item.userId, type: "system", title: "문의에 답변이 도착했어요",
      message: reply.slice(0, 300),
      ...(item.via === "MALL" ? { linkUrl: "/mall/my?tab=cs" } : item.via === "MAIN" ? { linkUrl: "/support/contact" } : {}),
      eventKey: `inquiry:${item.id}:reply:${item.repliedAt}`,
    });
    return NextResponse.json({ ok: true, inquiry: adminInquiry(item) }, privateResponse);
  } catch {
    return NextResponse.json(
      { error: "답변 저장에 실패했습니다" },
      { status: 500 },
    );
  }
}
