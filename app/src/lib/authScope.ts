export type AuthScope = "buyer" | "business";

export function parseAuthScope(value: unknown): AuthScope | null {
  return value === "buyer" || value === "business" ? value : null;
}

export const ACCOUNT_SCOPE_ERROR = "account_scope";
