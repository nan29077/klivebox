import { NextRequest, NextResponse } from "next/server";
import * as XLSX from "xlsx";
import { prisma } from "@/lib/prisma";
import { MALL_EXCEL_COLUMNS, parseMallExcel } from "@/lib/mall/excel";
import { getMallRates, mallErrorResponse, requireSuperAdmin } from "@/lib/mall/server";
import { livePriceProblem } from "@/lib/mall/pricing";
import { livePriceMap } from "@/lib/mall/accounts";
import { rateExtremes, saveLivePrice } from "@/lib/mall/livePrice";
import { saveMarket } from "@/lib/mall/marketPrice";

export const dynamic = "force-dynamic";

// GET — 엑셀 양식 내려받기
export async function GET() {
  try {
    await requireSuperAdmin();
    const header = MALL_EXCEL_COLUMNS.map((c) => c.label);
    const sample = ["IZ-1001", "리페어 펩타이드 앰플 50ml", "IZ:BEAU", "스킨케어>앰플", "", 38000, 19000, "", 100, "https://...", "", "", "상세설명", 29000, 33900, 32500];
    const sample2 = ["IZ-1002", "벨벳 립 틴트", "IZ:BEAU", "메이크업>립", "", 16000, 7000, "", "", "", "", "로즈:0|코랄:0|레드:1000", "", "", "", ""];
    const ws = XLSX.utils.aoa_to_sheet([header, sample, sample2]);
    ws["!cols"] = header.map((h) => ({ wch: Math.max(12, h.length * 2 + 4) }));
    const guide = XLSX.utils.aoa_to_sheet([["열", "설명"], ...MALL_EXCEL_COLUMNS.map((c) => [c.label, c.hint])]);
    const wb = XLSX.utils.book_new();
    XLSX.utils.book_append_sheet(wb, ws, "상품");
    XLSX.utils.book_append_sheet(wb, guide, "작성안내");
    const buf = XLSX.write(wb, { type: "buffer", bookType: "xlsx" });
    return new NextResponse(buf, {
      headers: {
        "Content-Type": "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet",
        "Content-Disposition": `attachment; filename*=UTF-8''${encodeURIComponent("폐쇄몰_상품등록_양식.xlsx")}`,
      },
    });
  } catch (e) {
    return mallErrorResponse(e);
  }
}

// POST multipart(file, dryRun) — 검증만(dryRun=1) 또는 실제 등록
export async function POST(req: NextRequest) {
  try {
    await requireSuperAdmin();
    const form = await req.formData();
    const file = form.get("file");
    if (!(file instanceof Blob)) return NextResponse.json({ error: "엑셀 파일을 선택해 주세요." }, { status: 400 });
    if (file.size > 10 * 1024 * 1024) return NextResponse.json({ error: "10MB 이하 파일만 올릴 수 있어요." }, { status: 400 });
    const wb = XLSX.read(Buffer.from(await file.arrayBuffer()), { type: "buffer" });
    const sheet = wb.Sheets[wb.SheetNames[0]];
    const rows = XLSX.utils.sheet_to_json<Record<string, unknown>>(sheet, { defval: "" });
    if (rows.length > 3000) return NextResponse.json({ error: "한 번에 3,000행까지 올릴 수 있어요." }, { status: 400 });
    const { items, errors } = parseMallExcel(rows);

    // 카테고리 연결: 카테고리 이름 → 우선, 없으면 본사분류 → 카테고리 연결표(sourceKeys)
    const cats = await prisma.mallCategory.findMany({ select: { id: true, name: true, sourceKeys: true } });
    const byName = new Map(cats.map((c) => [c.name, c.id]));
    const bySource = new Map<string, string>();
    for (const c of cats) for (const k of JSON.parse(c.sourceKeys || "[]") as string[]) bySource.set(k, c.id);
    const resolve = (it: (typeof items)[number]) =>
      (it.categoryName && byName.get(it.categoryName)) || (it.sourceCategory && bySource.get(it.sourceCategory)) || null;
    const unmapped = [...new Set(items.filter((it) => !resolve(it)).map((it) => it.sourceCategory || it.categoryName || "(분류 없음)"))];
    const existing = new Set(
      (await prisma.mallProduct.findMany({ where: { source: "EXCEL", externalId: { in: items.map((i) => i.externalId).filter(Boolean) as string[] } }, select: { externalId: true } })).map((p) => p.externalId),
    );
    // 라이브 특가 검사: 폐쇄몰 회원가(최대 할인)가 라이브 특가보다 낮으면 등록 막음 — 칸이 비면 기존 라이브 특가로 검사
    {
      const existingLive = new Map<string, number>();
      const existingRows = await prisma.mallProduct.findMany({
        where: { source: "EXCEL", externalId: { in: items.map((i) => i.externalId).filter(Boolean) as string[] } },
        select: { id: true, externalId: true },
      });
      const lm = await livePriceMap(prisma, existingRows.map((r) => r.id));
      for (const r of existingRows) if (r.externalId && lm.has(r.id)) existingLive.set(r.externalId, lm.get(r.id)!);
      const rates = await getMallRates();
      const ext = await rateExtremes(prisma);
      for (const it of items) {
        const live = it.livePrice ?? (it.externalId ? existingLive.get(it.externalId) ?? null : null);
        const problem = livePriceProblem(it.name, it.listPrice, live, rates, ext);
        if (problem) errors.push(`${it.row}행: ${problem}`);
      }
    }
    const summary = { total: items.length, create: items.filter((i) => !i.externalId || !existing.has(i.externalId)).length, update: items.filter((i) => i.externalId && existing.has(i.externalId)).length, errors, unmapped };
    if (form.get("dryRun") === "1" || errors.length) return NextResponse.json({ dryRun: true, ...summary });

    let done = 0;
    for (const it of items) {
      const data = {
        name: it.name, brandName: it.brandName, sourceCategory: it.sourceCategory, categoryId: resolve(it),
        listPrice: it.listPrice, supplyPrice: it.supplyPrice, shippingFee: it.shippingFee, stock: it.stock,
        thumbnail: it.thumbnail ?? it.images[0] ?? null, images: JSON.stringify(it.images),
        options: JSON.stringify(it.options), description: it.description, syncedAt: new Date(),
      };
      const saved = it.externalId
        ? await prisma.mallProduct.upsert({ where: { source_externalId: { source: "EXCEL", externalId: it.externalId } }, create: { ...data, source: "EXCEL", externalId: it.externalId }, update: data })
        : await prisma.mallProduct.create({ data: { ...data, source: "EXCEL" } });
      if (it.livePrice != null) await saveLivePrice(prisma, saved.id, it.livePrice);
      // 쿠팡·네이버 최저가(엑셀 입력 = 직접 입력) — 표가 아직 없으면 건너뜀
      if (it.coupangPrice != null || it.naverPrice != null)
        await saveMarket(
          saved.id,
          {
            ...(it.coupangPrice != null ? { coupang: { price: it.coupangPrice, source: "MANUAL" } } : {}),
            ...(it.naverPrice != null ? { naver: { price: it.naverPrice, source: "MANUAL" } } : {}),
          },
          null,
        ).catch(() => undefined);
      done++;
    }
    return NextResponse.json({ dryRun: false, ...summary, done });
  } catch (e) {
    return mallErrorResponse(e);
  }
}
