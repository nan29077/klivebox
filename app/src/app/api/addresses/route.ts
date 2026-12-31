import { transactionWithRetry } from "@/lib/txRetry";
import { NextRequest, NextResponse } from "next/server";
import type { Prisma } from "@/generated/prisma";
import { auth } from "@/lib/auth";
import { prisma } from "@/lib/prisma";

export const dynamic = "force-dynamic";

export async function GET() {
  const userId = (await auth())?.user?.id;
  const addresses = userId ? await prisma.address.findMany({
    where: { userId }, orderBy: [{ isDefault: "desc" }, { createdAt: "desc" }],
  }) : [];
  return NextResponse.json({ addresses });
}

type Fields = Record<string, unknown>;
const text = (value: unknown) => typeof value === "string" ? value.trim() : "";
const missing = () => NextResponse.json({ error: "배송지를 찾을 수 없습니다." }, { status: 404 });

async function changeAddress(req: NextRequest, change: (tx: Prisma.TransactionClient, userId: string, body: Fields) => Promise<NextResponse>) {
  const userId = (await auth())?.user?.id;
  if (!userId) return NextResponse.json({ error: "로그인 필요" }, { status: 401 });
  const body = await req.json().catch(() => null);
  if (!body || typeof body !== "object" || Array.isArray(body)) return NextResponse.json({ error: "배송지 정보를 확인해 주세요." }, { status: 400 });
  return transactionWithRetry(prisma, async (tx) => {
    // 첫 배송지 등록도 직렬화할 수 있도록 주소 대신 회원 행을 잠근다.
    await tx.$queryRaw`SELECT id FROM users WHERE id = ${userId} FOR UPDATE`;
    return change(tx, userId, body);
  });
}

function fields(body: Fields) {
  return { name: text(body.name), phone: text(body.phone), address1: text(body.address1), address2: text(body.address2) || null, zipCode: text(body.zipCode) || null };
}

async function clearDefault(tx: Prisma.TransactionClient, userId: string) {
  await tx.address.updateMany({ where: { userId, isDefault: true }, data: { isDefault: false } });
}

export async function POST(req: NextRequest) {
  return changeAddress(req, async (tx, userId, body) => {
    const data = fields(body);
    if (!data.name || !data.phone || !data.address1) return NextResponse.json({ error: "필수 정보 누락" }, { status: 400 });
    const existing = await tx.address.findFirst({ where: { userId, ...data } });
    const isDefault = body.isDefault === true || !await tx.address.count({ where: { userId } });
    if (existing && (!isDefault || existing.isDefault)) return NextResponse.json({ address: existing });
    if (isDefault) await clearDefault(tx, userId);
    const address = existing
      ? await tx.address.update({ where: { id: existing.id }, data: { isDefault: true } })
      : await tx.address.create({ data: { userId, ...data, isDefault } });
    return NextResponse.json({ address });
  });
}

export async function PUT(req: NextRequest) {
  return changeAddress(req, async (tx, userId, body) => {
    const id = text(body.id);
    const data = fields(body);
    if (!id || !data.name || !data.phone || !data.address1) return NextResponse.json({ error: "필수 정보 누락" }, { status: 400 });
    if (!await tx.address.findFirst({ where: { id, userId }, select: { id: true } })) return missing();
    if (body.isDefault === true) await clearDefault(tx, userId);
    await tx.address.update({ where: { id }, data: { ...data, ...(typeof body.isDefault === "boolean" ? { isDefault: body.isDefault } : {}) } });
    return NextResponse.json({ success: true });
  });
}

export async function PATCH(req: NextRequest) {
  return changeAddress(req, async (tx, userId, body) => {
    const id = text(body.id);
    if (!await tx.address.findFirst({ where: { id, userId }, select: { id: true } })) return missing();
    await clearDefault(tx, userId);
    await tx.address.update({ where: { id }, data: { isDefault: true } });
    return NextResponse.json({ success: true });
  });
}

export async function DELETE(req: NextRequest) {
  return changeAddress(req, async (tx, userId, body) => {
    const id = text(body.id);
    const addr = await tx.address.findFirst({ where: { id, userId }, select: { isDefault: true } });
    if (!addr) return missing();
    await tx.address.delete({ where: { id } });
    let defaultId: string | null = null;
    if (addr.isDefault) {
      const next = await tx.address.findFirst({ where: { userId }, orderBy: [{ createdAt: "desc" }, { id: "asc" }], select: { id: true } });
      if (next) {
        await tx.address.update({ where: { id: next.id }, data: { isDefault: true } });
        defaultId = next.id;
      }
    }
    return NextResponse.json({ success: true, defaultId });
  });
}
