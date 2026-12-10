import { notifyAdmins } from "@/lib/notifications";
import { NextRequest, NextResponse } from "next/server";
import {
  createHash,
  randomBytes,
  randomUUID,
  timingSafeEqual,
} from "node:crypto";
import {
  inquiryInbox,
  publicInquiry,
  type InboxInquiry,
} from "@/lib/inquiryInbox";
import { validateMallInquiry } from "@/lib/mall/inquiries";
import { cleanPagePath } from "@/lib/inquirySource";
import { getSessionUser } from "@/lib/mall/server";
import { isReadonlyPreview } from "@/lib/izbeau/readonly";
export const runtime = "nodejs";
export const dynamic = "force-dynamic";
const hits = new Map<string, number[]>();
const hash = (s: string) => createHash("sha256").update(s).digest("hex");
export async function GET(req: NextRequest) {
  try {
    const id = req.nextUrl.searchParams.get("id");
    const list = await inquiryInbox().read();
    if (id) {
      const token = req.headers.get("x-inquiry-receipt") ?? "";
      if (!/^[A-Za-z0-9_-]{32,96}$/.test(token))
        return NextResponse.json(
          { error: "접수 정보를 확인해 주세요." },
          { status: 401 },
        );
      const item = list.find((i) => i.id === id && i.via === "MALL");
      if (
        !item?.receiptHash ||
        item.receiptHash.length !== 64 ||
        !timingSafeEqual(
          Buffer.from(hash(token), "hex"),
          Buffer.from(item.receiptHash, "hex"),
        )
      )
        return NextResponse.json(
          { error: "접수 정보를 확인해 주세요." },
          { status: 401 },
        );
      return NextResponse.json(
        { inquiries: [publicInquiry(item)] },
        { headers: { "Cache-Control": "private, no-store" } },
      );
    }
    const user = await getSessionUser();
    if (!user)
      return NextResponse.json(
        { error: "로그인이 필요합니다." },
        { status: 401 },
      );
    return NextResponse.json(
      {
        inquiries: list
          .filter((i) => i.via === "MALL" && i.userId === user.id)
          .sort((a, b) => b.createdAt.localeCompare(a.createdAt))
          .slice(0, 50)
          .map(publicInquiry),
      },
      { headers: { "Cache-Control": "private, no-store" } },
    );
  } catch {
    return NextResponse.json(
      { error: "문의 내역을 불러오지 못했어요." },
      { status: 500 },
    );
  }
}
export async function POST(req: NextRequest) {
  try {
    if (Number(req.headers.get("content-length") || 0) > 24000)
      return NextResponse.json(
        { error: "문의 내용이 너무 깁니다." },
        { status: 413 },
      );
    const raw = await req.json().catch(() => null);
    if (!raw || typeof raw !== "object" || Array.isArray(raw))
      return NextResponse.json(
        { error: "입력 내용을 확인해 주세요." },
        { status: 400 },
      );
    if (typeof raw.hp_note === "string" && raw.hp_note.trim())
      return NextResponse.json(
        { error: "입력 내용을 확인해 주세요." },
        { status: 400 },
      );
    const checked = validateMallInquiry(raw);
    if (Object.keys(checked.errors).length)
      return NextResponse.json(
        { error: "입력 내용을 확인해 주세요.", fields: checked.errors },
        { status: 400 },
      );
    const key = hash(
      (req.headers.get("x-forwarded-for")?.split(",")[0]?.trim() ||
        req.headers.get("x-real-ip") ||
        "unknown") + checked.value.email,
    );
    const now = Date.now(),
      recent = (hits.get(key) || []).filter((t) => now - t < 10 * 60 * 1000);
    if (recent.length >= 5)
      return NextResponse.json(
        { error: "짧은 시간에 문의가 많았어요. 잠시 후 다시 시도해 주세요." },
        { status: 429 },
      );
    hits.set(key, [...recent, now]);
    if (hits.size > 3000)
      for (const [k, v] of hits)
        if (!v.some((t) => now - t < 10 * 60 * 1000)) hits.delete(k);
    const user = await getSessionUser(),
      token = randomBytes(24).toString("base64url"),
      id = randomUUID();
    const p = cleanPagePath(raw.pagePath),
      pagePath = p === "/mall" || p?.startsWith("/mall/") ? p : "/mall";
    const item: InboxInquiry = {
      id,
      ...checked.value,
      reply: null,
      status: "pending",
      createdAt: new Date().toISOString(),
      via: "MALL",
      pagePath,
      userId: user?.id ?? null,
      privacyAgreedAt: new Date().toISOString(),
      receiptHash: hash(token),
    };
    await inquiryInbox().mutate((list) => {
      list.push(item);
    });
    if (!isReadonlyPreview()) await notifyAdmins({ title: "몰 문의", message: "몰에서 새 문의가 들어왔어요.", type: "system", linkUrl: "/admin/inquiries?tab=mall" });
    return NextResponse.json(
      {
        ok: true,
        id,
        receiptToken: token,
        createdAt: item.createdAt,
        preview: isReadonlyPreview(),
      },
      { status: 201, headers: { "Cache-Control": "private, no-store" } },
    );
  } catch {
    return NextResponse.json(
      { error: "문의 접수에 실패했어요. 잠시 후 다시 시도해 주세요." },
      { status: 500 },
    );
  }
}
