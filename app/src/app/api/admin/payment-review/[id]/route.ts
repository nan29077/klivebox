import { NextResponse } from "next/server";
import { auth } from "@/lib/auth";
import { resolvePaymentReview } from "@/lib/paymentReview";

export const dynamic = "force-dynamic";

// 결제 확인이 필요한 주문 정리(최고관리자 전용)
export async function POST(request: Request, { params }: { params: { id: string } }) {
  const session = await auth();
  if (session?.user?.role !== "SUPER_ADMIN") {
    return NextResponse.json({ error: "최고관리자만 처리할 수 있어요." }, { status: 403 });
  }
  const { action } = await request.json().catch(() => ({ action: null }));
  if (action !== "paid" && action !== "cancel") {
    return NextResponse.json({ error: "처리 방법을 선택해 주세요." }, { status: 400 });
  }
  const result = await resolvePaymentReview(params.id, action, session.user.id);
  if (result === "NOT_FOUND") return NextResponse.json({ error: "주문을 찾을 수 없어요." }, { status: 404 });
  if (result === "CHANGED") {
    return NextResponse.json({ error: "이미 정리됐거나 결제 처리 중인 주문이에요. 새로고침해 주세요." }, { status: 409 });
  }
  return NextResponse.json({ ok: true });
}
