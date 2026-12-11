import "server-only";
import {
  mkdir,
  open,
  readFile,
  rename,
  stat,
  unlink,
  writeFile,
} from "node:fs/promises";
import path from "node:path";
import { createHash, randomBytes, randomUUID, timingSafeEqual } from "node:crypto";
import { isReadonlyPreview } from "@/lib/hq/readonly";
import type { InquiryVia } from "@/lib/inquirySource";

export type InquiryMessage = {
  id: string;
  sender: "visitor" | "support";
  text: string;
  createdAt: string;
};

export type InboxInquiry = {
  id: string;
  name: string;
  email: string;
  category: string;
  message: string;
  reply: string | null;
  status: "pending" | "replied";
  createdAt: string;
  repliedAt?: string | null;
  via?: InquiryVia;
  shopSlug?: string | null;
  shopName?: string | null;
  pagePath?: string | null;
  userId?: string | null;
  orderNumber?: string | null;
  privacyAgreedAt?: string | null;
  receiptHash?: string;
  conversation?: InquiryMessage[];
};

export function inquiryConversation(item: InboxInquiry): InquiryMessage[] {
  if (item.conversation) return item.conversation;
  return item.reply ? [{
    id: `legacy-${item.repliedAt ?? item.id}`,
    sender: "support",
    text: item.reply,
    createdAt: item.repliedAt ?? item.createdAt,
  }] : [];
}
/** 기존 JSON 문의함을 유지하며, 모든 접수·답변을 파일 잠금과 원자적 교체로 직렬화한다. */
const sharingViolation = (error: unknown) => process.platform === "win32" &&
  ["EPERM", "EBUSY", "EACCES"].includes((error as NodeJS.ErrnoException).code ?? "");
const pause = () => new Promise<void>(resolve => setTimeout(resolve, 25 + Math.random() * 50));
async function retryFileOperation<T>(operation: () => Promise<T>): Promise<T> {
  const deadline = Date.now() + 2000;
  while (true) {
    try { return await operation(); }
    catch (error) {
      if (!sharingViolation(error) || Date.now() >= deadline) throw error;
      await pause();
    }
  }
}
const writes = new Map<string, Promise<void>>();
export function createInquiryInbox(filename: string) {
  async function read(): Promise<InboxInquiry[]> {
    try {
      const v = JSON.parse(await readFile(filename, "utf8"));
      if (!Array.isArray(v)) throw Error("문의함 형식을 확인해 주세요.");
      return v;
    } catch (e) {
      if ((e as NodeJS.ErrnoException).code === "ENOENT") return [];
      throw e;
    }
  }
  async function lockedMutation<T>(
    fn: (items: InboxInquiry[]) => T | Promise<T>,
  ): Promise<T> {
    await mkdir(path.dirname(filename), { recursive: true });
    const lockPath = filename + ".lock";
    let lock: Awaited<ReturnType<typeof open>> | undefined;
    const deadline = Date.now() + 8000;
    do {
      try {
        lock = await open(lockPath, "wx", 0o600);
        break;
      } catch (e) {
        if (sharingViolation(e)) {
          // Windows는 삭제 중인 파일명에 대한 배타적 열기를 EPERM으로 돌려줄 수 있다.
          if (Date.now() >= deadline) throw e;
          await pause();
          continue;
        }
        if ((e as NodeJS.ErrnoException).code !== "EEXIST") throw e;
        // 다른 프로세스의 활성 잠금을 시간만 보고 지우지 않는다.
        const info = await stat(lockPath).catch(() => null);
        if (info && Date.now() - info.mtimeMs > 30000) {
          const recovery = await open(lockPath + ".recover", "wx", 0o600).catch(() => null);
          if (recovery) {
            try {
              const current = await stat(lockPath).catch(() => null);
              if (current && Date.now() - current.mtimeMs > 30000) {
                const owner = (await readFile(lockPath, "utf8")).trim();
                let abandoned = owner === "";
                if (/^[1-9]\d*$/.test(owner)) {
                  try { process.kill(Number(owner), 0); }
                  catch (err) { abandoned = (err as NodeJS.ErrnoException).code === "ESRCH"; }
                }
                if (abandoned) await unlink(lockPath).catch(() => {});
              }
            } catch (err) {
              if ((err as NodeJS.ErrnoException).code !== "ENOENT") throw err;
            } finally {
              await recovery.close();
              await unlink(lockPath + ".recover").catch(() => {});
            }
          }
        }
        await pause();
      }
    } while (Date.now() < deadline);
    if (!lock) throw Error("문의 처리가 많습니다. 잠시 후 다시 시도해 주세요.");
    const temporary = filename + "." + randomUUID() + ".tmp";
    try {
      await lock.writeFile(String(process.pid));
      const items = await read(),
        result = await fn(items);
      await writeFile(temporary, JSON.stringify(items, null, 2), {
        encoding: "utf8",
        mode: 0o600,
      });
      await retryFileOperation(() => rename(temporary, filename));
      return result;
    } finally {
      await lock.close();
      await retryFileOperation(() => unlink(lockPath));
      await unlink(temporary).catch(() => {});
    }
  }
  function mutate<T>(fn: (items: InboxInquiry[]) => T | Promise<T>): Promise<T> {
    const key = path.resolve(filename);
    const result = (writes.get(key) ?? Promise.resolve()).then(() => lockedMutation(fn));
    const done = result.then(() => {}, () => {});
    writes.set(key, done);
    void done.then(() => { if (writes.get(key) === done) writes.delete(key); });
    return result;
  }
  return { read, mutate };
}
export function inquiryInbox() {
  return createInquiryInbox(
    path.join(
      process.cwd(),
      isReadonlyPreview() ? ".hq-preview" : "data",
      "inquiries.json",
    ),
  );
}
const hashReceipt = (token: string) => createHash("sha256").update(token).digest("hex");

export function newInquiryReceipt() {
  const token = randomBytes(24).toString("base64url");
  return { token, receiptHash: hashReceipt(token) };
}

export function matchesInquiryReceipt(receiptHash: string | undefined, token: string) {
  if (!receiptHash || !/^[a-f0-9]{64}$/.test(receiptHash) || !/^[A-Za-z0-9_-]{32,96}$/.test(token)) return false;
  return timingSafeEqual(Buffer.from(hashReceipt(token), "hex"), Buffer.from(receiptHash, "hex"));
}

export function publicInquiry(i: InboxInquiry) {
  return {
    id: i.id,
    category: i.category,
    message: i.message,
    reply: i.reply,
    status: i.status,
    createdAt: i.createdAt,
    repliedAt: i.repliedAt ?? null,
    orderNumber: i.orderNumber ?? null,
    conversation: inquiryConversation(i),
  };
}
export function adminInquiry(i: InboxInquiry) {
  const { receiptHash: _receiptHash, ...safe } = i;
  return { ...safe, conversation: inquiryConversation(i) };
}
