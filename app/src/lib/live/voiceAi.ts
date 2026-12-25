import "server-only";
import { isVoiceQuestionOrNegation, mentionsShipping, normalizeAiCommand, ruleParse, type VoiceCommand } from "./voiceCommand";

// AI 비서(음성으로 상품 등록, 2026-12-24) — 소리를 글로, 글을 명령으로 바꾼다.
// 최고관리자가 등록한 OpenAI 키(lib/openaiSettings)를 쓴다. 녹음은 저장하지 않는다.

const STT_TIMEOUT_MS = 20_000;
const AI_TIMEOUT_MS = 12_000;
/** 앞에서부터 써 보고, 계정에서 쓸 수 없는 모델이면 다음 것으로 넘어간다 */
const STT_MODELS = [process.env.VOICE_STT_MODEL || "gpt-4o-mini-transcribe", "whisper-1"];

export type HearResult = { ok: true; text: string } | { ok: false; error: string };

/** WAV 소리 → 글. hint 는 자주 나올 말(부르는 말 등)을 알려 줘 알아듣기를 돕는다 */
export async function transcribeVoice(apiKey: string, wav: Uint8Array, hint: string, signal?: AbortSignal): Promise<HearResult> {
  let lastError = "음성 인식에 실패했어요.";
  for (const model of Array.from(new Set(STT_MODELS))) {
    const form = new FormData();
    form.append("file", new Blob([wav as unknown as BlobPart], { type: "audio/wav" }), "voice.wav");
    form.append("model", model);
    form.append("language", "ko");
    if (hint) form.append("prompt", hint.slice(0, 200));
    try {
      const res = await fetch("https://api.openai.com/v1/audio/transcriptions", {
        method: "POST",
        headers: { Authorization: `Bearer ${apiKey}` },
        body: form,
        signal: signal ? AbortSignal.any([signal, AbortSignal.timeout(STT_TIMEOUT_MS)]) : AbortSignal.timeout(STT_TIMEOUT_MS),
        cache: "no-store",
      });
      if (res.ok) {
        const data: any = await res.json();
        return { ok: true, text: String(data?.text ?? "").trim() };
      }
      lastError = `OpenAI ${res.status} ${(await res.text().catch(() => "")).slice(0, 120)}`;
      // 모델을 쓸 수 없는 경우(400·403·404)에만 다음 모델을 써 본다
      if (![400, 403, 404].includes(res.status)) break;
    } catch (e) {
      lastError = (e as Error)?.name === "TimeoutError" ? "음성 인식이 늦어지고 있어요." : `음성 인식 연결 실패: ${(e as Error)?.message ?? ""}`.slice(0, 120);
      break;
    }
  }
  return { ok: false, error: lastError };
}

const SYSTEM_PROMPT = `너는 라이브 커머스 셀러가 방송 중에 말로 내린 지시를 JSON 으로 바꾸는 도우미다.
입력은 음성 인식 결과라 띄어쓰기·맞춤법이 틀릴 수 있다. 반드시 아래 형식의 JSON 하나만 답한다.
{"intent": "...", "name": string|null, "price": number|null, "stock": number|null, "no": number|null, "amount": number|null}
intent 종류
- register: 새 상품 등록. name=상품명(말한 그대로, 꾸미지 말 것), price=판매가(원, 숫자), stock=재고 수량. 말하지 않은 값은 null. 지어내지 않는다.
  배송 조건은 별도로 처리한다. 배송비와 무료배송 기준을 판매가로 쓰거나 판매가에 더하지 않는다. 배송비 변경 요청은 unknown으로 답한다.
- set_price: "3번 가격 3만 원으로" → no=3, price=30000
- set_stock: "3번 재고 5개로" → no=3, stock=5
- add_stock: "3번 재고 5개 추가" → no=3, amount=5
- sold_out: "3번 품절" → no=3
- rename: "3번 이름 플라워 원피스로" → no=3, name="플라워 원피스"
- feature: "2번 소개", "2번 보여 줘" → no=2
- recapture: "3번 다시 찍어", "다시 찍어" → no=3 또는 null
- cancel_last: "방금 거 취소"
- retry: "다시", "아니야", "틀렸어"
- unknown: 위 어느 것도 아니거나 방송 중 시청자에게 하는 말
등록 승인 여부를 추측하지 않는다. 승인 또는 확인처럼 들리지만 상품 내용이 없는 말은 unknown으로 답한다.
숫자는 "2만 9천 원"=29000, "열 개"=10 처럼 아라비아 숫자로 바꾼다.`;

/** 글 → 명령. AI 가 실패하면 규칙으로 뽑은 결과를 돌려준다 */
export async function understandVoice(text: string, ai: { apiKey: string | null; model: string }, signal?: AbortSignal): Promise<{ command: VoiceCommand; by: "rule" | "ai" }> {
  const byRule = ruleParse(text);
  // 규칙으로 분명하게 뽑힌 간단한 명령은 AI 를 부르지 않는다(빠르고 비용이 들지 않는다)
  const complete = byRule.kind !== "unknown" && !(byRule.kind === "register" && (!byRule.name || !byRule.price || byRule.stock === null));
  // 배송 조건은 규칙으로만 처리한다. 모호한 배송비 발화를 AI가 가격 변경으로 바꾸지 못하게 한다.
  if (complete || !ai.apiKey || isVoiceQuestionOrNegation(text) || mentionsShipping(text)) return { command: byRule, by: "rule" };
  try {
    const res = await fetch("https://api.openai.com/v1/chat/completions", {
      method: "POST",
      headers: { "Content-Type": "application/json", Authorization: `Bearer ${ai.apiKey}` },
      body: JSON.stringify({
        model: ai.model,
        // gpt-5·o 계열은 max_tokens·temperature 를 받지 않고, 생각하는 데 쓰는 글자까지 한도에 들어간다
        ...(/^(gpt-5|o\d)/i.test(ai.model)
          ? { max_completion_tokens: 2000, reasoning_effort: "low" }
          : { temperature: 0, max_tokens: 200 }),
        response_format: { type: "json_object" },
        messages: [{ role: "system", content: SYSTEM_PROMPT }, { role: "user", content: text.slice(0, 400) }],
      }),
      signal: signal ? AbortSignal.any([signal, AbortSignal.timeout(AI_TIMEOUT_MS)]) : AbortSignal.timeout(AI_TIMEOUT_MS),
      cache: "no-store",
    });
    if (!res.ok) return { command: byRule, by: "rule" };
    const data: any = await res.json();
    const command = normalizeAiCommand(JSON.parse(String(data?.choices?.[0]?.message?.content ?? "{}")), text);
    // AI 가 모르겠다고 했는데 규칙이 일부라도 뽑았으면 그쪽을 쓴다(되묻기로 이어 간다)
    return command.kind === "unknown" && byRule.kind !== "unknown" ? { command: byRule, by: "rule" } : { command, by: "ai" };
  } catch {
    return { command: byRule, by: "rule" };
  }
}
