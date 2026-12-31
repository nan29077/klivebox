import { transactionWithRetry } from "@/lib/txRetry";
import { NextResponse } from "next/server";
import { z } from "zod";
import { prisma } from "@/lib/prisma";
import { liveProductProblemMessage } from "@/lib/productAccess";
import { livePriceInputProblem } from "./priceServer";
import { notifyLiveProducts } from "./productEvents";
import { rememberFeatured } from "./productHistory";
import { lockLiveProducts } from "./productLock";

const id = z.string().min(1).max(191);
const price = z.number().int().positive().max(9999999999).nullable();
const change = z.object({
  productId: id,
  number: z.number().int().nonnegative(), // 0은 아직 방송에 없는 보유 상품
  previousPrice: price,
  current: z.string().max(191),
  intent: z.enum(["feature", "stop", "price", "priceAndFeature"]),
  price: price.optional(),
});

const error = (message: string, status = 400) => NextResponse.json({ error: message }, { status });

// 웹·앱에서 같은 회차의 한 상품만 변경한다. 저장 전인 목록 편집 내용은 전달받지 않는다.
export async function manageProduct(sellerId: string, liveId: string, body: unknown) {
  const input = change.safeParse(body);
  if (!input.success) return error("상품과 방송 특가를 확인해 주세요.");
  const { productId, number, previousPrice, current, intent, price } = input.data;
  const pricing = intent === "price" || intent === "priceAndFeature";
  const feature = intent === "feature" || intent === "priceAndFeature";
  if (pricing !== (price !== undefined)) return error("변경할 특가를 확인해 주세요.");
  const result = await transactionWithRetry(prisma, async tx => {
    if (await lockLiveProducts(tx, liveId, sellerId) !== "LIVE") {
      return error("진행 중인 내 방송에서만 변경할 수 있어요.", 409);
    }
    const rows = await tx.liveStreamProduct.findMany({
      where: { liveStreamId: liveId }, orderBy: { sortOrder: "asc" },
      select: { id: true, productId: true, isActive: true, isVisible: true, livePrice: true, sortOrder: true },
    });
    const row = rows.find(p => p.productId === productId);
    const active = rows.find(p => p.isActive)?.productId ?? "";
    const savedPrice = row?.livePrice == null ? null : Number(row.livePrice);
    const nextNumber = row ? row.sortOrder + 1 : (rows.at(-1)?.sortOrder ?? -1) + 2;
    if ((row ? nextNumber : 0) !== number || savedPrice !== previousPrice || active !== current ||
        (intent === "stop" && active !== productId)) {
      return error("다른 화면에서 상품이 변경됐어요. 상품 관리를 다시 열어 주세요.", 409);
    }
    if (feature && row && !row.isVisible) return error("노출을 먼저 켜고 저장해 주세요.");
    if (!row) {
      if (!feature || rows.length >= 500) return error("방송 상품 목록과 개수를 확인해 주세요.");
      const shop = await tx.sellerShopProduct.findFirst({
        where: { sellerId, productId, isActive: true }, select: { id: true },
      });
      if (!shop) return error("내 샵에 있는 상품만 추가할 수 있어요.", 403);
      const problem = await liveProductProblemMessage(sellerId, [productId]);
      if (problem) return error(problem);
    }
    if (pricing && price != null) {
      const problem = await livePriceInputProblem(sellerId, [productId], { [productId]: price });
      if (problem) return error(problem);
    }
    const next = feature ? productId : intent === "stop" ? "" : active;
    if (next !== active) {
      await rememberFeatured(tx, liveId);
      await tx.liveStreamProduct.updateMany({
        where: { liveStreamId: liveId, isActive: true }, data: { isActive: false },
      });
    }
    const livePrice = pricing ? price : savedPrice;
    const data = { livePrice, isActive: next === productId };
    if (row) await tx.liveStreamProduct.update({ where: { id: row.id }, data });
    else await tx.liveStreamProduct.create({
      data: { liveStreamId: liveId, productId, sortOrder: nextNumber - 1, isVisible: true, ...data },
    });
    return NextResponse.json({ number: nextNumber, current: next, price: livePrice });
  });
  if (result.ok) notifyLiveProducts(liveId);
  return result;
}
