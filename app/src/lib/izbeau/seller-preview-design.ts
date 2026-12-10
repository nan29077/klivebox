import "server-only";
import { createHash, randomUUID } from "node:crypto";
import { mkdir, readFile, rename, rm, writeFile } from "node:fs/promises";
import path from "node:path";
import { isReadonlyPreview } from "./readonly";

type DesignSetting = "live-site" | "purchase-sticker" | "shop-margin";

function filename(setting: DesignSetting, sellerId: string) {
  const key = createHash("sha256").update(sellerId).digest("hex");
  return path.join(process.cwd(), ".izbeau-preview", "seller-designs", key, setting);
}

export async function readPreviewSellerDesign(setting: DesignSetting, sellerId: string): Promise<string | null> {
  if (!isReadonlyPreview()) return null;
  try {
    return await readFile(filename(setting, sellerId), "utf8");
  } catch (error) {
    if ((error as NodeJS.ErrnoException).code === "ENOENT") return null;
    throw error;
  }
}

/** 설정 하나를 교체한다. 독립된 임시 파일을 사용해 중간 상태를 읽지 않게 한다. */
export async function writePreviewSellerDesign(setting: DesignSetting, sellerId: string, value: string): Promise<void> {
  if (!isReadonlyPreview()) throw new Error("개발 미리보기 전용 설정입니다.");
  const target = filename(setting, sellerId);
  const temporary = target + "." + randomUUID() + ".tmp";
  await mkdir(path.dirname(target), { recursive: true });
  try {
    await writeFile(temporary, value, { encoding: "utf8", mode: 0o600, flag: "wx" });
    await rename(temporary, target);
  } finally {
    await rm(temporary, { force: true });
  }
}
