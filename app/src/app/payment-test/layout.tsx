// 결제창 시험용 디버그 화면 — 운영(실서버)에서는 열리지 않는다 (2026-11-24 점검 C8)
import { notFound } from "next/navigation";

export default function PaymentTestLayout({ children }: { children: React.ReactNode }) {
  if (process.env.NODE_ENV === "production") notFound();
  return <>{children}</>;
}
