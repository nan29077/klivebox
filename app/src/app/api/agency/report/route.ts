// 에이전시 월 매출·수수료(셀러별) (2026-11-28) — GET ?month=YYYY-MM
import { NextRequest, NextResponse } from "next/server";
import { auth } from "@/lib/auth";
import { kstMonth } from "@/lib/agency";
import { agencyMonth, requireApprovedAgency } from "@/lib/agencyAccount";
import { agencyFail } from "../_shared";

export const dynamic = "force-dynamic";

export async function GET(req: NextRequest) {
  try {
    const session = await auth();
    const link = await requireApprovedAgency(session?.user?.id);
    const m = req.nextUrl.searchParams.get("month") ?? "";
    const month = /^\d{4}-\d{2}$/.test(m) && m <= kstMonth() ? m : kstMonth();
    const r = await agencyMonth(link, month);
    if (req.nextUrl.searchParams.get("format") === "csv") {
      const rows = r.row?.sellers ?? [];
      const esc = (v: unknown) => `"${String(v ?? "").replace(/"/g, '""')}"`;
      const lines = [["셀러", "샵", "K 라이브 박스 매출", "K 브랜드몰 매출", "K 라이브 박스 취소 차감", "K 브랜드몰 취소 차감"].map(esc).join(",")];
      for (const x of rows) lines.push([x.name, x.shopName, x.mainSales, x.mallSales, x.mainClawback, x.mallClawback].map(esc).join(","));
      lines.push(["합계", "", r.row?.mainSales ?? 0, r.row?.mallSales ?? 0, r.row?.mainClawback ?? 0, r.row?.mallClawback ?? 0].map(esc).join(","));
      lines.push(["수수료", "", r.row?.mainFee ?? 0, r.row?.mallFee ?? 0, "", ""].map(esc).join(","));
      return new NextResponse("﻿" + lines.join("\r\n"), {
        headers: { "Content-Type": "text/csv; charset=utf-8", "Content-Disposition": `attachment; filename="agency-${month}.csv"` },
      });
    }
    return NextResponse.json(r);
  } catch (e) {
    return agencyFail(e, "report");
  }
}
