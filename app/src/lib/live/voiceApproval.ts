import "server-only";
import { createHmac, randomUUID, timingSafeEqual } from "node:crypto";
import { checkProductName, parsePositivePrice, parseStock } from "@/lib/productInput";
import { parseLiveShipping, type LiveShipping } from "@/lib/live/liveShipping";

import { checkVoiceLabel, validateVoiceOptions, type VoiceOptions } from "./voiceOptions";

type Draft = Partial<VoiceOptions> & { liveId: string; name: string; price: number; stock: number } & LiveShipping;

// 확인 뒤 방송 장면 캡처·업로드 시간까지 허용한다. 승인 내용은 별도 저장하지 않는다.
const VALID_MS = 90_000;

function signature(sellerId: string, draft: Draft, expires: string, id: string) {
  const secret = process.env.AUTH_SECRET || process.env.NEXTAUTH_SECRET;
  if (!secret) throw new Error("음성 등록 확인 설정이 없습니다.");
  const { liveId, name, price, stock, shippingFee, freeShippingThreshold } = draft;
  const payload = JSON.stringify(["voice-registration-v4", sellerId, liveId, name, price, stock, shippingFee, freeShippingThreshold, validateVoiceOptions(draft, stock), expires, id]);
  return createHmac("sha256", secret).update(payload).digest();
}

/** 음성 최종 확인 또는 화면의 명시적 등록 버튼에서만 호출한다. */
export function issueVoiceApproval(sellerId: string, raw: unknown, now = Date.now(), wakeWord = ""): string | null {
  if (typeof raw !== "string" || !raw || raw.length > 48_000) return null;
  let draft: Draft;
  let id: string = randomUUID();
  try {
    const input = JSON.parse(raw);
    const { liveId, name, price, stock } = input;
    if (typeof liveId !== "string" || !/^[a-zA-Z0-9_-]{1,64}$/.test(liveId)) return null;
    if (!Number.isSafeInteger(price) || !Number.isSafeInteger(stock) || stock < 1) return null;
    if (input.unallocated != null || input.editing || input.optionGroups === null) return null;
    if (input.requestId !== undefined) {
      if (typeof input.requestId !== "string" || !/^[a-f0-9]{8}-(?:[a-f0-9]{4}-){3}[a-f0-9]{12}$/.test(input.requestId)) return null;
      id = input.requestId;
    }
    draft = {
      ...validateVoiceOptions(input, stock, wakeWord, price),
      liveId, name: checkVoiceLabel(checkProductName(name), wakeWord), price: parsePositivePrice(price, "판매가"),
      stock: parseStock(stock), ...parseLiveShipping(input),
    };
  } catch { return null; }
  const expires = String(now + VALID_MS);

  return `${expires}.${id}.${signature(sellerId, draft, expires, id).toString("hex")}`;
}

/** 승인된 상품과 일치할 때만 slug에 사용할 일회성 등록 번호를 반환한다. */
export function voiceApprovalId(sellerId: string, draft: Draft, token: unknown, now = Date.now()): string | null {
  if (typeof token !== "string") return null;
  const match = /^(\d{13})\.([0-9a-f-]{36})\.([0-9a-f]{64})$/.exec(token);
  if (!match) return null;
  const [, expires, id, mac] = match;
  if (Number(expires) <= now) return null;
  const expected = signature(sellerId, draft, expires, id);
  return timingSafeEqual(expected, Buffer.from(mac, "hex")) ? id : null;
}
