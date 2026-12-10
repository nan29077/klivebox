export function liveCouponExpired(endedAt: Date | null, validDays: number, now = new Date()): boolean {
  if (!endedAt) return false;
  const expiry = new Date(endedAt);
  expiry.setUTCDate(expiry.getUTCDate() + validDays);
  return now >= expiry;
}
