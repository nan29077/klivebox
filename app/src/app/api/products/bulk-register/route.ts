import { CampaignInputError, readCampaign } from "@/lib/klivebox/campaign";
import { syncHeadOfficeProduct } from "@/lib/mall/linkedProduct";
import { NextRequest, NextResponse } from "next/server";
import * as XLSX from "xlsx";
import { auth } from "@/lib/auth";
import { prisma } from "@/lib/prisma";
import {
  BulkMode,
  HEADER_TO_KEY,
  HEADER_MARKER,
  EXAMPLE_PREFIX,
  BADGE_CODES,
  BADGE_LABEL_TO_CODE,
  normalizeHeader,
} from "@/lib/bulkProductColumns";
import { partnerPendingResponse } from "@/lib/partnerSignup";
import { ProductInputError, checkProductName, parseCommissionRate, parsePositivePrice, parseStock, parseVariants } from "@/lib/productInput";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

// 한 번에 처리 가능한 최대 행 수 (과도한 요청 방지)
const MAX_ROWS = 1000;
const ROW_SAVE_ERROR = "저장하지 못했어요. 이 줄의 값(사진 주소 길이·금액 등)을 확인해 주세요.";

// 금액 파싱 (콤마 허용, 음수/NaN은 기본값)
function toMoney(value: any, fallback = 0): number {
  const n = parseFloat(String(value ?? "").replace(/,/g, ""));
  return isNaN(n) || n < 0 ? fallback : n;
}
function toMoneyOrNull(value: any): number | null {
  const s = String(value ?? "").trim();
  if (s === "") return null;
  const n = parseFloat(s.replace(/,/g, ""));
  return isNaN(n) || n < 0 ? null : n;
}

function roleToMode(role: string): BulkMode | null {
  switch (role) {
    case "SUPER_ADMIN":
      return "admin";
    case "BRAND_ADMIN":
      return "brand";
    case "MIDDLE_ADMIN":
      return "middle";
    case "SELLER":
      return "seller";
    default:
      return null;
  }
}

// 배지 입력값(라벨 또는 코드)을 코드로 정규화
function normalizeBadges(raw: string): string[] {
  if (!raw) return [];
  const out: string[] = [];
  for (const part of raw.split(",")) {
    const t = part.trim();
    if (!t) continue;
    if (BADGE_LABEL_TO_CODE[t]) {
      if (!out.includes(BADGE_LABEL_TO_CODE[t])) out.push(BADGE_LABEL_TO_CODE[t]);
    } else if (BADGE_CODES.includes(t) && !out.includes(t)) {
      out.push(t);
    }
    // 알 수 없는 배지는 무시 (오류로 취급하지 않음)
  }
  return out;
}

// 옵션 문자열 → 옵션 목록 ("옵션명:판매가:재고" 세미콜론 구분). 값 확인은 단일 등록과 같은 parseVariants 가 한다
function splitOptions(raw: string): { name: string; price: string; stock: string }[] {
  if (!raw) return [];
  const list: { name: string; price: string; stock: string }[] = [];
  for (const part of raw.split(";")) {
    const seg = part.split(":");
    const name = (seg[0] || "").trim();
    if (!name) continue;
    list.push({
      name,
      price: (seg[1] || "").trim(),
      stock: (seg[2] || "").trim(),
    });
  }
  return list;
}

export async function POST(req: NextRequest) {
  try {
    const session = await auth();
    if (!session) {
      return NextResponse.json({ error: "로그인이 필요합니다" }, { status: 401 });
    }

    const role = session.user.role;
    { const __pend = await partnerPendingResponse(session); if (__pend) return __pend; } // 승인 전 파트너 막기(K 라이브 박스)
    const mode = roleToMode(role);
    if (!mode) {
      return NextResponse.json({ error: "권한이 없습니다" }, { status: 403 });
    }

    // 파일 수신 + 제공 방식(priceType)
    let campaign: ReturnType<typeof readCampaign> | undefined;
    let file: File | null = null;
    let priceType: "SUPPLY_PRICE" | "COMMISSION" = "SUPPLY_PRICE";
    try {
      const fd = await req.formData();
      const f = fd.get("file");
      if (mode === "admin") {
        campaign = readCampaign(fd.get("saleChannel"), fd.get("groupLimit"), fd.get("groupEndsAt"), fd.get("groupStartsAt"));
        if (campaign.groupEndsAt && campaign.groupEndsAt <= new Date()) throw new CampaignInputError("미래의 마감 일시를 선택해 주세요.");
      }
      if (f instanceof File) file = f;
      // 셀러 직접 등록은 항상 공급가(판매가) 방식 → 수수료 방식은 카탈로그(브랜드/관리자/파트너)만
      if (fd.get("priceType") === "COMMISSION" && mode !== "seller") priceType = "COMMISSION";
    } catch (err) {
      if (err instanceof CampaignInputError) return NextResponse.json({ error: err.message }, { status: 400 });
      return NextResponse.json({ error: "파일 업로드 형식이 올바르지 않습니다" }, { status: 400 });
    }
    if (!file) {
      return NextResponse.json({ error: "엑셀 파일을 첨부해주세요" }, { status: 400 });
    }

    // 엑셀 파싱
    let rows: any[][];
    try {
      const buf = Buffer.from(await file.arrayBuffer());
      const wb = XLSX.read(buf, { type: "buffer" });
      const firstSheet = wb.SheetNames[0];
      if (!firstSheet) {
        return NextResponse.json({ error: "엑셀에 시트가 없습니다" }, { status: 400 });
      }
      const ws = wb.Sheets[firstSheet];
      rows = XLSX.utils.sheet_to_json<any[]>(ws, { header: 1, defval: "", blankrows: true });
    } catch {
      return NextResponse.json({ error: "엑셀 파일을 읽을 수 없습니다. 양식을 확인해주세요" }, { status: 400 });
    }

    // 제목(헤더) 행 찾기 — "상품명" 셀이 있는 행
    const markerNorm = normalizeHeader(HEADER_MARKER);
    let headerIdx = -1;
    for (let i = 0; i < rows.length; i++) {
      if ((rows[i] || []).some((c) => normalizeHeader(String(c)) === markerNorm)) {
        headerIdx = i;
        break;
      }
    }
    if (headerIdx === -1) {
      return NextResponse.json(
        { error: "제목 행을 찾을 수 없습니다. 템플릿의 '상품명' 제목 행을 삭제하지 마세요" },
        { status: 400 }
      );
    }

    const headerRow = rows[headerIdx] || [];
    const colKeyByIndex: (string | undefined)[] = headerRow.map(
      (h) => HEADER_TO_KEY[normalizeHeader(String(h))]
    );

    const dataRows = rows.slice(headerIdx + 1);
    if (dataRows.length > MAX_ROWS) {
      return NextResponse.json(
        { error: `한 번에 최대 ${MAX_ROWS}개까지 등록할 수 있습니다` },
        { status: 400 }
      );
    }

    // 역할별 사전 데이터 로드
    const categories = await prisma.category.findMany({
      where: { isActive: true },
      select: { id: true, name: true },
    });
    const categoryByName = new Map<string, string>();
    for (const c of categories) categoryByName.set(c.name.trim(), c.id);

    // 브랜드 매핑 (관리자 전용) / 프로필 (브랜드·셀러·파트너)
    const brandByName = new Map<string, { id: string; middleAdminId: string | null }>();
    let brandProfileId: string | null = null;
    let brandProfileMiddleId: string | null = null;
    let sellerProfileId: string | null = null;
    let middleAdminId: string | null = null;

    if (mode === "admin") {
      const brands = await prisma.brandProfile.findMany({
        select: { id: true, brandName: true, middleAdminId: true },
      });
      for (const b of brands)
        brandByName.set(b.brandName.trim(), { id: b.id, middleAdminId: b.middleAdminId ?? null });
    } else if (mode === "brand") {
      const bp = await prisma.brandProfile.findUnique({ where: { userId: session.user!.id } });
      if (!bp) return NextResponse.json({ error: "브랜드 프로필이 없습니다" }, { status: 400 });
      brandProfileId = bp.id;
      brandProfileMiddleId = bp.middleAdminId ?? null;
    } else if (mode === "seller") {
      const sp = await prisma.sellerProfile.findUnique({ where: { userId: session.user!.id } });
      if (!sp) return NextResponse.json({ error: "라이브 셀러 프로필이 없습니다" }, { status: 400 });
      sellerProfileId = sp.id;
    } else if (mode === "middle") {
      const midId = session.user.middleAdminId as string | undefined;
      if (!midId) return NextResponse.json({ error: "파트너 프로필이 없습니다" }, { status: 400 });
      middleAdminId = midId;
    }

    // 공개 정책 (단일 등록과 동일): 브랜드·파트너는 비공개, 관리자·셀러는 자동 공개
    const isApproved = mode !== "brand" && mode !== "middle";

    type RowResult = { row: number; name: string; ok: boolean; error?: string };
    const results: RowResult[] = [];
    let success = 0;

    for (let i = 0; i < dataRows.length; i++) {
      const excelRow = headerIdx + 1 + i + 1; // 1-based 스프레드시트 행 번호
      const raw = dataRows[i] || [];

      // 레코드 구성
      const rec: Record<string, string> = {};
      for (let j = 0; j < colKeyByIndex.length; j++) {
        const key = colKeyByIndex[j];
        if (!key) continue;
        rec[key] = raw[j] !== undefined && raw[j] !== null ? String(raw[j]).trim() : "";
      }

      // 완전히 빈 행은 건너뜀
      const hasAny = Object.values(rec).some((v) => v !== "");
      if (!hasAny) continue;

      const name = rec.name || "";

      // 예시 행은 등록에서 제외 (오류 아님)
      if (name.startsWith(EXAMPLE_PREFIX)) continue;

      try {
        if (!name) throw new ProductInputError("상품명은 필수입니다");

        // 가격 결정 (단일 등록 폼과 동일한 의미)
        let parsedBasePrice: number;
        let supplyPrice: number | null = null;
        let commissionRate: number | null = null;
        let sellerCommissionAmount: number | null = null;
        if (mode === "seller") {
          parsedBasePrice = parsePositivePrice(rec.basePrice, "판매가");
        } else if (priceType === "COMMISSION") {
          // 수수료 제공: 판매가(소비자가) + 셀러수수료율(%) → 수수료 금액 계산
          parsedBasePrice = parsePositivePrice(rec.basePrice, "판매가(소비자가)");
          commissionRate = parseCommissionRate(rec.sellerCommissionRate);
          sellerCommissionAmount = Math.round((parsedBasePrice * commissionRate) / 100);
        } else {
          const sp = toMoneyOrNull(rec.supplyPrice);
          if (sp === null) throw new ProductInputError("공급가는 필수이며 0 이상 숫자여야 합니다");
          supplyPrice = sp;
          if (mode === "brand") {
            parsedBasePrice = sp; // 브랜드: 판매가는 파트너가 설정 → 공급가로 임시 저장
          } else {
            // 관리자/파트너: 판매가를 직접 확정 (셀러는 이 판매가로만 판매)
            const bp = parsePositivePrice(rec.basePrice, "판매가");
            if (bp < sp) throw new ProductInputError(`공급가(${sp.toLocaleString()}원)가 판매가(${bp.toLocaleString()}원)보다 클 수 없어요`);
            parsedBasePrice = bp;
          }
        }

        // 0원 상품은 등록하지 않는다(2026-12-03 — 단일 등록과 같은 규칙)
        parsedBasePrice = parsePositivePrice(parsedBasePrice, "판매가");
        checkProductName(name);
        const comparePrice = toMoneyOrNull(rec.comparePrice);
        if (comparePrice !== null && comparePrice < parsedBasePrice) throw new ProductInputError("정가는 판매가보다 낮을 수 없습니다");

        // 파트너 마진 (수수료 방식에서는 미사용)
        let resolvedMiddleAdminMargin: number | null = null;
        if (priceType !== "COMMISSION" && (mode === "admin" || mode === "middle")) {
          resolvedMiddleAdminMargin = toMoneyOrNull(rec.middleAdminMargin);
        }

        // 브랜드 / 파트너 귀속
        let actualBrandId: string | null = null;
        let productMiddleAdminId: string | null = null;
        if (mode === "brand") {
          actualBrandId = brandProfileId;
          productMiddleAdminId = brandProfileMiddleId;
        } else if (mode === "admin") {
          const bn = rec.brandName;
          if (bn) {
            const found = brandByName.get(bn);
            if (!found) throw new ProductInputError(`브랜드 '${bn}'를 찾을 수 없습니다`);
            actualBrandId = found.id;
            productMiddleAdminId = found.middleAdminId;
          }
        } else if (mode === "middle") {
          productMiddleAdminId = middleAdminId;
        }

        if (campaign?.saleChannel === "GROUP" && productMiddleAdminId) throw new ProductInputError("공동구매 채널은 본사 상품으로 등록해 주세요.");
        // 카테고리
        let categoryId: string | null = null;
        if (rec.categoryName) {
          const cid = categoryByName.get(rec.categoryName);
          if (!cid) throw new ProductInputError(`카테고리 '${rec.categoryName}'를 찾을 수 없습니다`);
          categoryId = cid;
        }

        // 이미지
        const images = (rec.images || "")
          .split(",")
          .map((s) => s.trim())
          .filter(Boolean);
        const thumbnail = rec.thumbnail || images[0] || null;

        // 옵션 → variants
        const variants = parseVariants(splitOptions(rec.options), parsedBasePrice);
        const totalStock =
          variants.length > 0
            ? variants.reduce((acc, v) => acc + v.stock, 0)
            : parseStock(rec.stock, "재고", campaign?.groupLimit || 0);

        // 배지
        const badges = normalizeBadges(rec.badges);

        // 배송
        const freeShipping = /^(y|yes|true|1|무료|o|예)$/i.test((rec.freeShipping || "").trim());

        // slug (행 인덱스 포함으로 동일명 충돌 방지)
        const slug =
          name.toLowerCase().replace(/[^a-z0-9가-힣]/g, "-").replace(/-+/g, "-") +
          "-" +
          Date.now().toString(36) +
          "-" +
          i;

        const product = await prisma.$transaction(async tx => {
          const created = await tx.product.create({
            data: {
              ...campaign,
              name,
              slug,
              description: rec.description || null,
              detailContent: rec.detailContent || null,
              basePrice: parsedBasePrice,
              comparePrice,
              supplyPrice: mode === "seller" || priceType === "COMMISSION" ? null : supplyPrice,
              middleAdminMargin: resolvedMiddleAdminMargin,
              priceModel: priceType === "COMMISSION" ? "COMMISSION" : "SUPPLY",
              commissionRate,
              sellerCommissionAmount,
              totalStock,
              categoryId,
              brandId: actualBrandId,
              middleAdminId: productMiddleAdminId,
              sellerId: mode === "seller" ? sellerProfileId : null,
              thumbnail,
              isActive: true,
              isApproved,
              badges: badges.length > 0 ? JSON.stringify(badges) : null,
              shippingFee: freeShipping ? 0 : toMoney(rec.shippingFee, 0),
              freeShipping,
              freeShippingThreshold: !freeShipping ? toMoneyOrNull(rec.freeShippingThreshold) : null,
              remoteAreaFee: toMoney(rec.remoteAreaFee, 0),
              ...(variants.length > 0
                ? {
                    variants: {
                      create: variants.map((v, idx) => ({
                        name: v.name,
                        price: v.price,
                        stock: v.stock,
                        sortOrder: idx,
                      })),
                    },
                  }
                : {}),
              ...(images.length > 0
                ? {
                    images: {
                      create: images.map((url, idx) => ({
                        url,
                        alt: `${name} 이미지 ${idx + 1}`,
                        sortOrder: idx,
                      })),
                    },
                  }
                : {}),
            },
          });
          if (mode === "admin") await syncHeadOfficeProduct(tx, created.id);
          return created;
        });

        // 셀러 직접 등록: 본인 샵에 즉시 판매 상태로 추가
        if (mode === "seller" && sellerProfileId) {
          await prisma.sellerShopProduct.upsert({
            where: { sellerId_productId: { sellerId: sellerProfileId, productId: product.id } },
            update: {},
            create: {
              sellerId: sellerProfileId,
              productId: product.id,
              isActive: true,
              isApproved: true,
            },
          });
        }

        success++;
        results.push({ row: excelRow, name, ok: true });
      } catch (e: any) {
        if (!(e instanceof ProductInputError)) console.error("[products/bulk-register] 줄 저장 실패:", excelRow, e?.code, e?.message);
        results.push({ row: excelRow, name: name || "(이름없음)", ok: false, error: e instanceof ProductInputError ? e.message : ROW_SAVE_ERROR });
      }
    }

    const failed = results.filter((r) => !r.ok).length;
    if (results.length === 0) {
      return NextResponse.json(
        { error: "등록할 상품 데이터가 없습니다. 제목 행 아래에 상품을 입력했는지 확인해주세요" },
        { status: 400 }
      );
    }

    return NextResponse.json({
      success: true,
      total: results.length,
      successCount: success,
      failedCount: failed,
      results,
    });
  } catch (e: any) {
    console.error("[products/bulk-register] 대량 등록 실패:", {
      code: e?.code,
      message: e?.message,
      meta: e?.meta,
    });
    return NextResponse.json(
      { error: "대량 등록 처리에 실패했어요. 파일 내용을 확인하고 잠시 뒤 다시 시도해 주세요." },
      { status: 500 }
    );
  }
}
