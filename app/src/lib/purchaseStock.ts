export type SaleOption = { id: string; name: string; stock: number; price: number };
export type Inventory = { id: string; stock: number; basePrice: number; variants: SaleOption[] };

export function hasOptionGroups(raw?: string | null) {
  if (!raw) return false;
  try {
    const groups = JSON.parse(raw);
    return Array.isArray(groups) && groups.length > 0;
  } catch {
    return false;
  }
}

export function lineStock(
  product: {
    isActive: boolean;
    totalStock: number;
    optionGroups: string | null;
    variants: { id: string; stock: number }[];
  },
  id?: string | null,
) {
  if (!product.isActive) return 0;
  if (id) return product.variants.find((v) => v.id === id)?.stock ?? 0;
  return product.variants.length || hasOptionGroups(product.optionGroups) ? 0 : product.totalStock;
}

export function availableFor(product: Pick<Inventory, "stock" | "variants">, variantId: string | null) {
  if (variantId) return product.variants.find((v) => v.id === variantId)?.stock ?? 0;
  return product.variants.length ? 0 : product.stock;
}

export function canSelect(variants: SaleOption[], selections: (string | null)[], index: number, value: string) {
  const next = [...selections];
  next[index] = value;
  return variants.some((v) => {
    if (v.stock <= 0) return false;
    if (next.every((s) => s !== null)) return v.name === next.join("/");
    const parts = v.name.split("/");
    return parts.length !== next.length || next.every((s, i) => s === null || s === parts[i]);
  });
}

export function stockMessage(left: number) {
  return left > 0 ? "남은 수량 " + left.toLocaleString("ko-KR") + "개" : "품절";
}

// 셀러샵과 방송에서 같은 옵션을 따로 담아도 원재고는 하나다.
type Line = { productId: string; variantId: string | null; quantity: number };
export function requested(lines: Line[], target: Line) {
  return lines.reduce(
    (n, l) => n + (l.productId === target.productId && l.variantId === target.variantId ? l.quantity : 0),
    0,
  );
}
