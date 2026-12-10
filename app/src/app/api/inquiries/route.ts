import { notifyAdmins } from "@/lib/notifications";
import { NextResponse } from "next/server";
import { auth } from "@/lib/auth";
import { prisma } from "@/lib/prisma";
import { fmtPhone } from "@/lib/format";
import {
  CONSULT_NAME_MAX,
  channelTypeFromUrl,
  cleanChannelUrl,
  cleanConsultInterest,
  cleanIntroMessage,
  cleanIntroSource,
  cleanPagePath,
  cleanShopSlug,
  phoneDigits,
} from "@/lib/inquirySource";

export const dynamic = "force-dynamic";

// 도배 방지
//  - 같은 번호: 10분 안에 다시 오면 저장하지 않고 "접수 완료"로 응답(사용자에게는 실패가 아님)
//  - 같은 접속(IP): 10분에 3건까지 (서버가 1개 프로세스라 메모리로 센다. 재시작 시 초기화)
const SAME_CONTACT_WINDOW_MS = 10 * 60 * 1000;
const IP_WINDOW_MS = 10 * 60 * 1000;
const IP_MAX = 3;
const ipHits = new Map<string, number[]>();

function clientIp(request: Request): string {
  return (
    (request.headers.get("x-forwarded-for") || "").split(",")[0].trim() ||
    request.headers.get("x-real-ip") ||
    "unknown"
  );
}

// 이번 요청을 세고, 한도를 넘었으면 true
function ipLimited(ip: string, now: number): boolean {
  const recent = (ipHits.get(ip) ?? []).filter((t) => now - t < IP_WINDOW_MS);
  if (recent.length >= IP_MAX) {
    ipHits.set(ip, recent);
    return true;
  }
  recent.push(now);
  ipHits.set(ip, recent);
  // 오래된 IP 기록 정리 (메모리 누수 방지)
  if (ipHits.size > 5000) {
    for (const [k, v] of Array.from(ipHits.entries())) {
      if (!v.some((t) => now - t < IP_WINDOW_MS)) ipHits.delete(k);
    }
  }
  return false;
}

// 가입 상담 접수 (비로그인 공개). 헤더 [상담 신청] · 메인 배너 · 하단 · 셀러샵 하단 공용.
export async function POST(request: Request) {
  try {
    const body = await request.json().catch(() => null);
    if (!body || typeof body !== "object") {
      return NextResponse.json({ error: "잘못된 요청입니다." }, { status: 400 });
    }

    // 봇이 채우는 숨은 칸 — 값이 있으면 저장하지 않고 성공처럼 응답
    if (typeof body.hp_note === "string" && body.hp_note.trim()) {
      return NextResponse.json({ ok: true });
    }

    const name = typeof body.name === "string" ? body.name.trim().slice(0, CONSULT_NAME_MAX) : "";
    const contactRaw = typeof body.contact === "string" ? body.contact.trim() : "";
    const digits = phoneDigits(contactRaw);
    const channelUrl = cleanChannelUrl(body.channelUrl);
    const interest = cleanConsultInterest(body.interest) ?? "UNDECIDED";
    const message = cleanIntroMessage(body.message);
    const source = cleanIntroSource(body.source);
    const pagePath = cleanPagePath(body.pagePath);

    if (!name) return NextResponse.json({ error: "셀러명/상호를 입력해주세요." }, { status: 400 });
    if (!contactRaw || !/^[0-9-]+$/.test(contactRaw) || digits.length < 9 || digits.length > 11) {
      return NextResponse.json({ error: "연락처를 확인해주세요. (예: 010-1234-5678)" }, { status: 400 });
    }
    if (!channelUrl) {
      return NextResponse.json({ error: "방송 채널 주소를 확인해주세요. (예: youtube.com/@채널명)" }, { status: 400 });
    }
    if (body.privacyAgreed !== true) {
      return NextResponse.json({ error: "개인정보 수집·이용에 동의해주세요." }, { status: 400 });
    }

    const contact = fmtPhone(digits) || contactRaw;
    const now = Date.now();
    const sameContact = await prisma.inquiry.count({
      where: {
        contact: { in: Array.from(new Set([contact, contactRaw, digits])) },
        createdAt: { gte: new Date(now - SAME_CONTACT_WINDOW_MS) },
      },
    });
    // 방금 같은 번호로 접수됨 → 다시 저장하지 않고 접수 완료로 안내
    if (sameContact > 0) return NextResponse.json({ ok: true, duplicate: true });

    if (ipLimited(clientIp(request), now)) {
      return NextResponse.json({ error: "짧은 시간에 접수가 많았어요. 잠시 후 다시 시도해주세요." }, { status: 429 });
    }

    const shop = await resolveShop(cleanShopSlug(body.shopSlug));

    const inquiry = await prisma.inquiry.create({
      data: {
        type: "CONSULT",
        name,
        channelType: channelTypeFromUrl(channelUrl),
        channelName: channelUrl.slice(0, 191),
        channelUrl,
        contact,
        interest,
        privacyAgreedAt: new Date(),
        status: "NEW",
        message,
        source,
        pagePath,
        shopSlug: shop?.slug ?? null,
        shopName: shop?.shopName ?? null,
      },
    });

    await notifyAdmins({ title: "새 가입 상담", message: `${name}님이 가입 상담을 남겼어요.`, type: "system", linkUrl: "/admin/inquiries?tab=consult" });
    return NextResponse.json({ ok: true, id: inquiry.id });
  } catch {
    return NextResponse.json({ error: "서버 오류가 발생했습니다." }, { status: 500 });
  }
}

// 셀러샵 주소가 실제 셀러인지 DB로 확인하고 이름을 가져온다. 확인이 안 되면 null.
async function resolveShop(slug: string | null): Promise<{ slug: string; shopName: string } | null> {
  if (!slug) return null;
  try {
    const s = await prisma.sellerProfile.findUnique({ where: { slug }, select: { slug: true, shopName: true } });
    return s ? { slug: s.slug, shopName: s.shopName } : null;
  } catch {
    return null;
  }
}

// 최고관리자: 가입 상담 목록 (메모 이력 + 같은 번호로 가입한 셀러 표시)
export async function GET() {
  const session = await auth();
  if (!session || (session.user as any).role !== "SUPER_ADMIN") {
    return NextResponse.json({ error: "권한이 없습니다." }, { status: 403 });
  }

  const inquiries = await prisma.inquiry.findMany({
    orderBy: { createdAt: "desc" },
    include: { notes: { orderBy: { createdAt: "asc" } } },
  });

  // 같은 번호로 가입한 셀러 찾기 (번호 형식이 달라도 숫자만 비교)
  const wanted = new Set(inquiries.map((i) => phoneDigits(i.contact)).filter((d) => d.length >= 9));
  const sellerByPhone = new Map<string, { name: string; shopName: string | null; slug: string | null; joinedAt: string }>();
  if (wanted.size > 0) {
    const sellers = await prisma.user.findMany({
      where: { role: "SELLER", phone: { not: null } },
      select: { name: true, phone: true, createdAt: true, sellerProfile: { select: { slug: true, shopName: true } } },
    });
    for (const s of sellers) {
      const d = phoneDigits(s.phone);
      if (!wanted.has(d) || sellerByPhone.has(d)) continue;
      sellerByPhone.set(d, {
        name: s.name,
        shopName: s.sellerProfile?.shopName ?? null,
        slug: s.sellerProfile?.slug ?? null,
        joinedAt: s.createdAt.toISOString(),
      });
    }
  }

  return NextResponse.json(
    inquiries.map((i) => ({ ...i, joinedSeller: sellerByPhone.get(phoneDigits(i.contact)) ?? null })),
  );
}
