import "server-only";
// 몰 숏폼 피드 — 숏폼 테이블이 없거나 오류면 빈 목록.
// 예시 숏폼 5개: 로컬 미리보기이거나, 몰에 실제 진열 상품이 없는 오픈 준비 기간에 실제 숏폼이 없을 때만.
import { shortformPreviewEnv } from "./config";
import { demoShortForms } from "./demo";
import { listMallShortForms, shortformReady, type ShortFormCard } from "./server";

export type ShortFeed = { shorts: ShortFormCard[]; demo: boolean };

async function demoAllowed(): Promise<boolean> {
  if (shortformPreviewEnv()) return true;
  try {
    const { mallCatalogDemo } = await import("@/lib/mall/server");
    return await mallCatalogDemo();
  } catch {
    return false;
  }
}

export async function getMallShortFeed(): Promise<ShortFeed> {
  const ready = await shortformReady();
  if (!ready) {
    const demo = await demoAllowed();
    return { shorts: demo ? demoShortForms() : [], demo };
  }
  try {
    const shorts = await listMallShortForms();
    if (!shorts.length && (await demoAllowed())) return { shorts: demoShortForms(), demo: true };
    return { shorts, demo: false };
  } catch (e) {
    console.error("[shortform] 몰 숏폼 조회 실패", (e as Error).message);
    return { shorts: [], demo: false };
  }
}
