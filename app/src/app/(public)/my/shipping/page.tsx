import BackLink from "@/components/shared/BackLink";
import Link from "next/link";
import { Icon } from "@/components/shared/Icon";
import { prisma } from "@/lib/prisma";
import { requireBuyerSession } from "@/lib/buyerGuard";
import { courierLabel, courierTrackUrl } from "@/lib/courier";
import { MALL_NAME } from "@/lib/accountLabels";
import { buyerOrderStep } from "@/lib/buyerOrderStep";

export const dynamic = "force-dynamic";

// 배송 정보 (2026-11-28) — 상품 주문·셀러샵 주문서·K 브랜드몰 주문 중 배송 준비·배송 중·최근 배송 완료(14일)를 한 화면에
type Ship = { key: string; kind: string; title: string; seller: string; step: number; courier: string; tracking: string | null; trackUrl: string | null; date: Date; href: string; address: string | null };
const STEPS = ["결제 완료", "상품 준비", "발송", "배송 중", "배송 완료"];

export default async function MyShippingPage() {
  const session = await requireBuyerSession();
  const uid = session.user!.id;
  const since = new Date(Date.now() - 14 * 86400_000);
  const [orders, forms, mall, def] = await Promise.all([
    prisma.order.findMany({
      where: { userId: uid, paymentStatus: "COMPLETED", status: { in: ["PAID", "CONFIRMED", "SHIPPING", "DELIVERED"] } },
      include: { seller: { select: { shopName: true } }, items: { select: { productName: true }, take: 1 }, _count: { select: { items: true } } },
      orderBy: { createdAt: "desc" },
      take: 200,
    }),
    prisma.socialOrder
      .findMany({
        where: { buyerUserId: uid, paymentStatus: "PAID", AND: [
          { OR: [{ shippingStatus: null }, { shippingStatus: { in: ["PAID", "PENDING", "PREPARING", "SHIPPING"] } }, { shippingStatus: "DELIVERED", shippedAt: { gte: since } }] },
          // 취소 완료만 뺀다(취소 값이 비어 있는 주문서가 빠지지 않게 null 을 따로 넣는다)
          { OR: [{ cancelStatus: null }, { NOT: { cancelStatus: "COMPLETED" } }] },
        ] },
        select: { id: true, title: true, shippingStatus: true, deliveryCourier: true, deliveryTracking: true, shippedAt: true, createdAt: true, address: true, sellerId: true } as any,
        orderBy: { createdAt: "desc" },
        take: 50,
      })
      .catch(() => [] as any[]),
    (prisma as any).mallOrder
      .findMany({ where: { userId: uid, OR: [{ status: { in: ["PAID", "PREPARING", "SHIPPING"] } }, { status: "DELIVERED", deliveredAt: { gte: since } }] }, include: { items: { select: { productName: true }, take: 1 }, _count: { select: { items: true } } }, orderBy: { createdAt: "desc" }, take: 50 })
      .catch(() => [] as any[]),
    prisma.address.findFirst({ where: { userId: uid }, orderBy: [{ isDefault: "desc" }, { createdAt: "desc" }] }).catch(() => null),
  ]);

  const formSellerIds = [...new Set((forms as any[]).map((f) => f.sellerId).filter(Boolean))] as string[];
  const formSellers = formSellerIds.length ? await prisma.sellerProfile.findMany({ where: { id: { in: formSellerIds } }, select: { id: true, shopName: true } }) : [];
  const fsName = new Map(formSellers.map((x) => [x.id, x.shopName]));
  const list: Ship[] = [];
  for (const o of orders) {
    const k = buyerOrderStep(o as any);
    if (k === "cancel" || k === "pending") continue;
    const step = k === "delivered" ? 4 : k === "shipping" ? ((o as any).deliveryStatus === "SHIPPED" ? 2 : 3) : k === "preparing" ? 1 : 0;
    // 배송 완료는 최근 14일 것만
    if (step === 4 && +((o as any).deliveryUpdatedAt ?? o.deliveredAt ?? o.updatedAt) < +since) continue;
    list.push({ key: `o-${o.id}`, kind: "상품 주문", title: `${o.items[0]?.productName ?? "주문 상품"}${o._count.items > 1 ? ` 외 ${o._count.items - 1}건` : ""}`, seller: o.seller.shopName, step, courier: courierLabel((o as any).deliveryCourier), tracking: (o as any).deliveryTracking ?? null, trackUrl: courierTrackUrl((o as any).deliveryCourier, (o as any).deliveryTracking), date: o.createdAt, href: `/my/orders/${o.id}`, address: o.shippingAddress ?? null });
  }
  for (const f of forms as any[]) {
    const st = f.shippingStatus as string | null;
    const step = st === "DELIVERED" ? 4 : st === "SHIPPING" ? 3 : st === "PREPARING" ? 1 : 0;
    list.push({ key: `f-${f.id}`, kind: "주문서", title: f.title ?? "셀러샵 주문서", seller: fsName.get(f.sellerId) ?? "", step, courier: courierLabel(f.deliveryCourier), tracking: f.deliveryTracking ?? null, trackUrl: courierTrackUrl(f.deliveryCourier, f.deliveryTracking), date: f.createdAt, href: `/my/orders?tab=forms&focus=${f.id}`, address: f.address ?? null });
  }
  for (const m of mall as any[]) {
    const step = m.status === "DELIVERED" ? 4 : m.status === "SHIPPING" ? 3 : m.status === "PREPARING" ? 1 : 0;
    list.push({ key: `m-${m.id}`, kind: MALL_NAME, title: `${m.items[0]?.productName ?? "주문 상품"}${m._count.items > 1 ? ` 외 ${m._count.items - 1}건` : ""}`, seller: MALL_NAME, step, courier: courierLabel(m.courier), tracking: m.trackingNo ?? null, trackUrl: courierTrackUrl(m.courier, m.trackingNo), date: m.createdAt, href: `/mall/my/orders/${m.id}`, address: [m.address1, m.address2].filter(Boolean).join(" ") || null });
  }
  list.sort((a, b) => Number(a.step === 4) - Number(b.step === 4) || +b.date - +a.date);
  const moving = list.filter((x) => x.step < 4).length;

  return (
    <div className="animate-fade-in pb-6" data-testid="my-shipping">
      <div className="sticky top-12 z-30 bg-white border-b border-gray-100 px-4 py-3 flex items-center gap-3">
        <BackLink fallback="/my" className="text-gray-500 hover:text-gray-900">
          <Icon name="ArrowRight" size={20} strokeWidth={1.5} className="rotate-180" />
        </BackLink>
        <h1 className="text-base font-bold text-gray-900">배송 정보</h1>
        <span className="ml-auto text-xs text-gray-400">진행 중 {moving}건</span>
      </div>

      <div className="px-4 pt-4">
        <Link href="/my/addresses" className="flex items-center gap-3 bg-white rounded-2xl border border-gray-100 px-4 py-3.5">
          <span className="w-9 h-9 rounded-xl bg-purple-50 flex items-center justify-center shrink-0"><Icon name="Location" size={18} /></span>
          <span className="min-w-0 flex-1">
            <span className="block text-[11px] text-gray-400">기본 배송지</span>
            <span className="block text-[13px] font-semibold text-gray-800 truncate">{def ? `${def.name} · ${def.address1}${def.address2 ? ` ${def.address2}` : ""}` : "아직 배송지가 없어요 — 눌러서 추가"}</span>
          </span>
          <span className="text-xs font-semibold text-brand-600 shrink-0">관리</span>
        </Link>
      </div>

      <div className="px-4 pt-4 space-y-3">
        {list.length === 0 ? (
          <div className="text-center py-16 text-gray-400">
            <Icon name="Shipping" size={44} strokeWidth={1.5} className="mx-auto mb-3 opacity-30" />
            <p className="text-sm">배송 중인 주문이 없어요.</p>
            <p className="text-xs mt-1">최근 14일 안에 배송이 끝난 주문도 여기에 보여요.</p>
          </div>
        ) : (
          list.map((x) => (
            <div key={x.key} className="bg-white rounded-2xl border border-gray-100 overflow-hidden" data-testid="my-shipping-item">
              <Link href={x.href} className="block px-4 pt-3.5">
                <p className="text-[11px] text-gray-400">{x.kind} · {x.seller} · {new Date(x.date).toLocaleDateString("ko-KR")}</p>
                <p className="text-[15px] font-bold text-gray-900 truncate mt-0.5">{x.title}</p>
              </Link>
              <ol className="grid grid-cols-5 gap-1 px-4 pt-3" aria-label="배송 단계">
                {STEPS.map((s, i) => (
                  <li key={s} className="flex flex-col items-center gap-1">
                    <span className={`h-1.5 w-full rounded-full ${i <= x.step ? "bg-brand-500" : "bg-gray-100"}`} />
                    <span className={`text-[10px] whitespace-nowrap ${i === x.step ? "font-bold text-brand-700" : i < x.step ? "text-gray-500" : "text-gray-300"}`}>{s}</span>
                  </li>
                ))}
              </ol>
              <div className="flex items-center gap-2 px-4 py-3 mt-2 border-t border-gray-50">
                <p className="min-w-0 flex-1 text-[12px] text-gray-600 truncate">
                  {x.tracking ? <>{x.courier || "택배"} <b className="font-mono">{x.tracking}</b></> : x.step >= 2 ? "송장 번호 준비 중" : "발송 전이에요"}
                </p>
                {x.trackUrl ? (
                  <a href={x.trackUrl} target="_blank" rel="noreferrer" className="shrink-0 rounded-lg bg-gray-900 px-3 py-1.5 text-[12px] font-bold text-white" data-strong>배송 조회</a>
                ) : (
                  <Link href={x.href} className="shrink-0 rounded-lg bg-gray-100 px-3 py-1.5 text-[12px] font-semibold text-gray-700">주문 보기</Link>
                )}
              </div>
            </div>
          ))
        )}
      </div>
    </div>
  );
}
