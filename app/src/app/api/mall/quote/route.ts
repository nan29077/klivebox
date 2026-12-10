import { NextRequest, NextResponse } from "next/server";
import { computeOrder } from "@/lib/mall/pricing";
import { getMallRates, getProductsByIds, getViewer, mallErrorResponse } from "@/lib/mall/server";

export const dynamic = "force-dynamic";

// POST /api/mall/quote { items:[{productId, quantity, optionLabel}], pointRequested }
// 주문 전 금액 미리 계산(저장하지 않음). 실제 주문 때 서버에서 같은 방식으로 다시 계산한다.
export async function POST(req: NextRequest) {
  try {
    const body = await req.json().catch(() => ({}));
    const items: { productId: string; quantity: number; optionLabel?: string | null }[] = Array.isArray(body.items) ? body.items.slice(0, 50) : [];
    const [{ member, discountRate }, rates, products] = await Promise.all([
      getViewer(),
      getMallRates(),
      getProductsByIds(items.map((i) => String(i.productId))),
    ]);
    const map = new Map(products.map((p) => [p.id, p]));
    const problems: string[] = [];
    const lines = items.flatMap((i) => {
      const p = map.get(String(i.productId));
      if (!p) { problems.push("판매가 끝난 상품이 있어요."); return []; }
      if (p.soldOut) { problems.push(`품절: ${p.name}`); return []; }
      const opt = p.options.length ? p.options.find((o) => o.label === i.optionLabel) : null;
      if (p.options.length && !opt) { problems.push(`옵션 확인 필요: ${p.name}`); return []; }
      if (opt?.soldOut) { problems.push(`품절 옵션: ${p.name} ${opt.label}`); return []; }
      return [{
        productId: p.id, name: p.name, optionLabel: opt?.label ?? null,
        quantity: Math.max(1, Math.min(999, Math.floor(Number(i.quantity) || 1))),
        unitListPrice: p.listPrice + (opt?.extraPrice ?? 0), unitSupply: 0, shippingFee: p.shippingFee,
      }];
    });
    const calc = computeOrder({ lines, discountRate, pointBalance: member?.pointBalance ?? 0, pointRequested: Number(body.pointRequested) || 0, rates });
    return NextResponse.json({
      member: member ? { entryType: member.entryType, pointBalance: member.pointBalance, discountRate } : null,
      problems,
      ...calc,
      lines: calc.lines.map(({ unitSupply: _u, ...l }) => l),
      freeShippingThreshold: rates.freeShippingThreshold,
    });
  } catch (e) {
    return mallErrorResponse(e);
  }
}
