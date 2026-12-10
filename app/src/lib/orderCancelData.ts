export function readOrderPaymentData(raw: string | null | undefined): Record<string, unknown> {
  try {
    const data: unknown = JSON.parse(raw ?? "{}");
    return data && typeof data === "object" && !Array.isArray(data) ? data as Record<string, unknown> : {};
  } catch {
    return {};
  }
}

type BuyerCancelRequest = { requestedAt: string; kind: "취소" | "반품"; reason: string; status: "REQUESTED" | "REJECTED" };

export function buyerCancelRequestFrom(data: Record<string, unknown>): BuyerCancelRequest | null {
  const item = data.buyerCancelRequest as Partial<BuyerCancelRequest> | undefined;
  if (!item || typeof item.requestedAt !== "string" || !Number.isFinite(Date.parse(item.requestedAt))) return null;
  return item.status === "REQUESTED" || item.status === "REJECTED" ? item as BuyerCancelRequest : null;
}
