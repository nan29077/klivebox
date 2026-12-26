// 1개에서 줄이기는 비활성화한다. 삭제 버튼이 보낸 null만 삭제로 처리한다.
export const cartChangedKey = "klb:live-cart-changed";

export function notifyCartChange() {
  try { localStorage.setItem(cartChangedKey, String(Date.now())); } catch {}
}

export async function saveCartItem(itemId: string, quantity: number | null) {
  const remove = quantity === null;
  const fallback = remove ? "상품을 삭제하지 못했어요." : "수량을 변경하지 못했어요.";
  const response = await fetch("/api/cart", {
    method: remove ? "DELETE" : "PATCH",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify(remove ? { itemId } : { itemId, quantity }),
  }).catch(() => null);
  if (!response) throw new Error(fallback);
  if (!response.ok) {
    const data = await response.json().catch(() => null);
    throw new Error(data?.error || fallback);
  }
  notifyCartChange();
}
