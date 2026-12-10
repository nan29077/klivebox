import "server-only";
import {
  readFile,
  writeFile,
  rename,
  mkdir,
  open,
  unlink,
} from "node:fs/promises";
import path from "node:path";
import { SETTING_KEYS } from "./config";
import { isReadonlyPreview } from "./readonly";

const directory = () => path.join(process.cwd(), ".izbeau-preview");
const filename = () => path.join(directory(), "settings.json");
export async function readLocalSettings(): Promise<Record<string, string>> {
  if (!isReadonlyPreview()) throw new Error("개발 전용 설정입니다.");
  try {
    const value = JSON.parse(await readFile(filename(), "utf8"));
    return Object.fromEntries(
      Object.values(SETTING_KEYS)
        .filter((key) => typeof value[key] === "string")
        .map((key) => [key, value[key]]),
    );
  } catch (error) {
    if ((error as NodeJS.ErrnoException).code === "ENOENT") return {};
    throw error;
  }
}
// 여러 탭/프로세스가 같은 버전을 덮어쓰지 않도록 파일 잠금과 원문 비교를 함께 사용한다.
export async function writeLocalSetting(
  key: string,
  value: string,
  version: string | null,
) {
  if (!isReadonlyPreview() || !Object.values(SETTING_KEYS).includes(key))
    throw new Error("허용되지 않은 설정입니다.");
  await mkdir(directory(), { recursive: true });
  const lockPath = path.join(directory(), "settings.lock");
  let lock;
  try {
    lock = await open(lockPath, "wx");
  } catch (error) {
    if ((error as NodeJS.ErrnoException).code === "EEXIST") return false;
    throw error;
  }
  try {
    const values = await readLocalSettings();
    if ((values[key] ?? null) !== version) return false;
    values[key] = value;
    const temporary = filename() + ".tmp";
    await writeFile(temporary, JSON.stringify(values, null, 2), {
      encoding: "utf8",
      mode: 0o600,
    });
    await rename(temporary, filename());
    return true;
  } finally {
    await lock.close();
    await unlink(lockPath);
  }
}
