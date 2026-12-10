import { testLoginEnabled } from "@/lib/testLogin";
import { NextResponse } from "next/server";
import { demoAccounts, demoId, localTestMode, prepareLocalAccounts } from "@/lib/klivebox/accounts";

export const dynamic = "force-dynamic";
export async function GET() {
  if (!localTestMode() || !(await testLoginEnabled())) return NextResponse.json({ accounts: [] });
  await prepareLocalAccounts();
  return NextResponse.json({ accounts: demoAccounts.map(a => ({ userId: demoId(a.key), label: a.label, role: a.role, href: a.href })) }, { headers: { "Cache-Control": "no-store" } });
}
