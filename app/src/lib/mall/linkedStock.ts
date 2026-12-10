/**
 * 폐쇄몰에도 올리기 — 재고 같이 쓰기 (2026-12-03)
 * 연결된 폐쇄몰 상품(mall_products.linkedProductId)은 자기 재고 칸을 쓰지 않고 상품 관리 상품(옵션) 재고를 줄이고 되돌린다.
 * 이 파일은 prisma 만 쓴다(폐쇄몰 core·server 와 서로 부르지 않게).
 */
import type { Prisma } from "@/generated/prisma";
import { prisma } from "@/lib/prisma";

type Tx = Prisma.TransactionClient;

// ── 재고 같이 쓰기 ─────────────────────────────────────────

type StockLine = { optionLabel: string | null; quantity: number };

/**
 * 폐쇄몰 주문 때: 연결된 상품(옵션) 재고를 조건부로 줄인다.
 * 문제가 있으면 안내 문구를 돌려준다 — 부르는 쪽(placeOrder)이 MallError 로 던져 주문 전체를 롤백한다.
 */
export async function reserveLinkedStockInTx(tx: Tx, mallProduct: { name: string; linkedProductId: string }, lines: StockLine[]): Promise<string | null> {
  const p = await tx.product.findUnique({
    where: { id: mallProduct.linkedProductId },
    select: { id: true, isActive: true, variants: { where: { isActive: true }, select: { id: true, name: true } } },
  });
  if (!p || !p.isActive) return `판매하지 않는 상품이 포함되어 있습니다: ${mallProduct.name}`;
  if (p.variants.length) {
    const byLabel = new Map<string, number>();
    for (const l of lines) {
      const key = l.optionLabel ?? "";
      byLabel.set(key, (byLabel.get(key) ?? 0) + l.quantity);
    }
    for (const [label, qty] of byLabel) {
      const v = p.variants.find((x) => x.name === label);
      if (!v) return `옵션을 선택해 주세요: ${mallProduct.name}`;
      const r = await tx.productVariant.updateMany({ where: { id: v.id, stock: { gte: qty } }, data: { stock: { decrement: qty } } });
      if (r.count !== 1) return `재고가 부족합니다: ${mallProduct.name} ${label}`;
      await tx.$executeRawUnsafe(`UPDATE products SET totalStock = GREATEST(0, totalStock - ?) WHERE id = ?`, qty, p.id);
    }
    return null;
  }
  const qty = lines.reduce((s, l) => s + l.quantity, 0);
  const r = await tx.product.updateMany({ where: { id: p.id, totalStock: { gte: qty } }, data: { totalStock: { decrement: qty } } });
  if (r.count !== 1) return `재고가 부족합니다: ${mallProduct.name}`;
  return null;
}

/** 폐쇄몰 주문 취소·반품 때: 줄였던 재고를 되돌린다(상품·옵션이 지워졌으면 건너뜀) */
export async function releaseLinkedStockInTx(tx: Tx, linkedProductId: string, lines: StockLine[]): Promise<void> {
  const qtyAll = lines.reduce((s, l) => s + l.quantity, 0);
  if (qtyAll <= 0) return;
  const variants = await tx.productVariant.findMany({ where: { productId: linkedProductId }, select: { id: true, name: true } });
  if (variants.length) {
    for (const l of lines) {
      const v = variants.find((x) => x.name === (l.optionLabel ?? ""));
      if (v) await tx.productVariant.update({ where: { id: v.id }, data: { stock: { increment: l.quantity } } });
    }
  }
  await tx.product.updateMany({ where: { id: linkedProductId }, data: { totalStock: { increment: qtyAll } } });
}

/** 고객 화면용: 연결된 폐쇄몰 상품의 품절 여부를 상품 관리 재고로 맞춘다(실패하면 그대로) */
export async function withLinkedStock<T extends { id: string; soldOut?: boolean; options?: any[] }>(items: T[]): Promise<T[]> {
  if (!items.length) return items;
  try {
    const links = await prisma.mallProduct.findMany({
      where: { id: { in: items.map((i) => i.id) }, linkedProductId: { not: null } } as any,
      select: { id: true, linkedProductId: true } as any,
    }) as unknown as { id: string; linkedProductId: string }[];
    if (!links.length) return items;
    const products = await prisma.product.findMany({
      where: { id: { in: links.map((l) => l.linkedProductId) } },
      select: { id: true, isActive: true, totalStock: true, variants: { where: { isActive: true }, select: { name: true, stock: true } } },
    });
    const pBy = new Map(products.map((p) => [p.id, p]));
    const linkBy = new Map(links.map((l) => [l.id, l.linkedProductId]));
    return items.map((it) => {
      const pid = linkBy.get(it.id);
      if (!pid) return it;
      const p = pBy.get(pid);
      if (!p) return { ...it, soldOut: true };
      const stock = p.variants.length ? p.variants.reduce((s, v) => s + v.stock, 0) : p.totalStock;
      const options = Array.isArray(it.options)
        ? it.options.map((o: any) => {
            const v = p.variants.find((x) => x.name === o?.label);
            return v && v.stock <= 0 ? { ...o, soldOut: true } : o;
          })
        : it.options;
      return { ...it, soldOut: Boolean(it.soldOut) || !p.isActive || stock <= 0, options };
    });
  } catch (e) {
    console.error("[mall-link] 재고 표시 실패", (e as Error)?.message || e);
    return items;
  }
}
