/**
 * 문자 의도 읽기 — 시청자가 평생번호로 보낸 문자에서 "몇 번 상품을 몇 개 사겠다는 건지" 뽑아낸다.
 *
 *   1) 관리자가 등록한 GPT 키가 있으면 AI 에게 상품 목록과 문자를 주고 JSON 으로 받는다.
 *      "3번이요", "세 번째 거 두 개", "블랙 티셔츠 살게요" 처럼 번호가 없어도 이름으로 맞춘다.
 *      "3번 사이즈 있나요?" 같은 질문은 구매가 아니라고 답하게 한다.
 *   2) 키가 없거나, 시간 초과·오류·이상한 답이면 규칙(정규식)으로 되돌아간다.
 *
 * 서버 전용 — openaiSettings 가 prisma 를 쓴다.
 */

import { getOpenAiConfig } from "@/lib/openaiSettings";
import {
  MO_LINK_MAX_QTY,
  normalizeMoLinkItems,
  parseLinkIntentByRegex,
  type MoLinkItem,
} from "@/lib/moLink";

export interface LinkableProduct {
  no: number;
  name: string;
  price: number;
}

export interface MoIntentResult {
  items: MoLinkItem[];
  /** 어떤 방법으로 읽었는지 — 문자 내역 화면과 로그에 남긴다 */
  method: "ai" | "regex" | "none";
  /** AI 를 시도했다가 실패한 경우 그 이유 (규칙으로 대체됐다는 뜻) */
  aiError?: string;
}

const AI_TIMEOUT_MS = 8_000;

const SYSTEM_PROMPT = `당신은 라이브 방송 판매의 "문자 주문 도우미"입니다.
시청자가 판매자의 문자 번호로 보낸 짧은 문자와, 판매자가 등록한 상품 목록(번호·이름·가격)을 받습니다.
시청자가 "구매하려는" 상품이 무엇인지, 몇 개인지 판단해 JSON 으로만 답하세요.

규칙:
- 번호("3번", "3", "세 번째")나 상품 이름("블랙 티셔츠")으로 상품을 찾습니다. 목록에 있는 상품만 고릅니다.
- 수량이 없으면 1 입니다. "2개", "두 개", "둘" 처럼 수량이 있으면 그 수를 씁니다.
- 질문(재고·사이즈·배송·가격 문의), 인사, 응원, 잡담, 취소·환불 요청은 구매가 아닙니다. items 를 비웁니다.
- 애매하면 구매로 보지 않습니다. 틀린 상품을 보내는 것보다 안 보내는 편이 낫습니다.
- 반드시 아래 형식의 JSON 객체 하나만 출력합니다.
{"purchase": true 또는 false, "items": [{"no": 상품번호(정수), "qty": 수량(정수)}]}`;

/**
 * 문자에서 구매 의도를 읽는다. 절대 예외를 던지지 않는다 — 실패하면 규칙으로 대체한다.
 */
export async function detectPurchaseIntent(
  body: string,
  products: LinkableProduct[],
): Promise<MoIntentResult> {
  const text = String(body ?? "").trim();
  const available = new Set(products.map((p) => p.no));
  if (!text || available.size === 0) return { items: [], method: "none" };

  let aiError: string | undefined;
  try {
    const cfg = await getOpenAiConfig();
    if (cfg.apiKey) {
      const ai = await askAi(cfg.apiKey, cfg.model, text, products);
      if (ai.ok) {
        // AI 가 고른 번호도 실제 상품 목록으로 한 번 더 거른다
        const items = normalizeMoLinkItems(ai.items).filter((it) => available.has(it.no));
        return { items: ai.purchase ? items : [], method: "ai" };
      }
      aiError = ai.error;
    } else {
      aiError = "AI 키 미등록";
    }
  } catch (e: any) {
    aiError = e?.message ?? "AI 호출 오류";
  }

  const items = parseLinkIntentByRegex(text, available);
  return { items, method: items.length > 0 ? "regex" : "none", aiError };
}

async function askAi(
  apiKey: string,
  model: string,
  text: string,
  products: LinkableProduct[],
): Promise<
  | { ok: true; purchase: boolean; items: MoLinkItem[] }
  | { ok: false; error: string }
> {
  const list = products
    .map((p) => `${p.no}번: ${p.name} (${p.price.toLocaleString("ko-KR")}원)`)
    .join("\n");
  const userPrompt = `[상품 목록]\n${list}\n\n[시청자 문자]\n${text.slice(0, 500)}`;

  const ctrl = new AbortController();
  const timer = setTimeout(() => ctrl.abort(), AI_TIMEOUT_MS);
  try {
    const res = await fetch("https://api.openai.com/v1/chat/completions", {
      method: "POST",
      headers: {
        "Content-Type": "application/json",
        Authorization: `Bearer ${apiKey}`,
      },
      body: JSON.stringify({
        model,
        temperature: 0,
        max_tokens: 200,
        response_format: { type: "json_object" },
        messages: [
          { role: "system", content: SYSTEM_PROMPT },
          { role: "user", content: userPrompt },
        ],
      }),
      signal: ctrl.signal,
      cache: "no-store",
    });
    if (!res.ok) {
      const errText = await res.text().catch(() => "");
      return { ok: false, error: `OpenAI ${res.status} ${errText.slice(0, 120)}` };
    }
    const data: any = await res.json();
    const content = String(data?.choices?.[0]?.message?.content ?? "").trim();
    if (!content) return { ok: false, error: "AI 응답 비어 있음" };

    let parsed: any;
    try {
      parsed = JSON.parse(content);
    } catch {
      return { ok: false, error: "AI 응답 JSON 파싱 실패" };
    }
    const items: MoLinkItem[] = Array.isArray(parsed?.items)
      ? parsed.items
          .map((it: any) => ({
            no: Math.trunc(Number(it?.no)),
            qty: Math.min(Math.max(Math.trunc(Number(it?.qty)) || 1, 1), MO_LINK_MAX_QTY),
          }))
          .filter((it: MoLinkItem) => Number.isFinite(it.no) && it.no > 0)
      : [];
    const purchase = parsed?.purchase === true || (parsed?.purchase == null && items.length > 0);
    return { ok: true, purchase, items };
  } catch (e: any) {
    if (e?.name === "AbortError") return { ok: false, error: "AI 응답 시간 초과" };
    return { ok: false, error: e?.message ?? "AI 호출 오류" };
  } finally {
    clearTimeout(timer);
  }
}
